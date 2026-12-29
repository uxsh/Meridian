// Server-only AES-256-GCM encryption helper for workspace BYOK secrets, TOTP seeds, and webhooks.
// Supports zero-downtime key rotation via ENCRYPTION_KEY_VERSION + ENCRYPTION_KEYS_PREVIOUS.
// Never import this module from Client Components or log decrypted outputs.
import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import { isDemoMode } from "@/lib/demo-mode";
import {
  getActiveEncryptionKeyVersion,
  getEncryptionKeyring,
  type KeyringEntry,
} from "@/lib/env";

const ALGORITHM = "aes-256-gcm";
const IV_LENGTH_BYTES = 12;
const AUTH_TAG_LENGTH_BYTES = 16;

const globalForCrypto = globalThis as typeof globalThis & {
  meridianDemoEncryptionKey?: Buffer;
};

function resolveActiveKey(): KeyringEntry {
  if (process.env.ENCRYPTION_KEY?.trim()) {
    const ring = getEncryptionKeyring();
    return ring[0];
  }
  if (isDemoMode() && process.env.NODE_ENV !== "test" && !process.env.VITEST) {
    if (!globalForCrypto.meridianDemoEncryptionKey) {
      globalForCrypto.meridianDemoEncryptionKey = randomBytes(32);
    }
    return {
      version: 1,
      key: globalForCrypto.meridianDemoEncryptionKey,
    };
  }
  const ring = getEncryptionKeyring();
  return ring[0];
}

function resolveKeyring(): KeyringEntry[] {
  if (process.env.ENCRYPTION_KEY?.trim()) {
    return getEncryptionKeyring();
  }
  if (isDemoMode() && process.env.NODE_ENV !== "test" && !process.env.VITEST) {
    return [resolveActiveKey()];
  }
  return getEncryptionKeyring();
}

export function getActiveKeyVersion(): number {
  if (process.env.ENCRYPTION_KEY?.trim()) {
    return getActiveEncryptionKeyVersion();
  }
  return 1;
}

export function getPreviousKeyCount(): number {
  if (!process.env.ENCRYPTION_KEY?.trim()) return 0;
  try {
    return Math.max(0, getEncryptionKeyring().length - 1);
  } catch {
    return 0;
  }
}

export type EncryptedSecretPayload = {
  encryptedApiKey: string;
  iv: string;
  authTag: string;
  keyVersion?: number;
};

export type VersionedEncryptedSecretPayload = {
  encryptedApiKey: string;
  iv: string;
  authTag: string;
  keyVersion: number;
};

export function encryptSecret(plaintext: string): VersionedEncryptedSecretPayload {
  if (!plaintext) {
    throw new Error("Cannot encrypt an empty secret");
  }
  const { key, version } = resolveActiveKey();
  const iv = randomBytes(IV_LENGTH_BYTES);
  const cipher = createCipheriv(ALGORITHM, key, iv, {
    authTagLength: AUTH_TAG_LENGTH_BYTES,
  });
  const ciphertext = Buffer.concat([
    cipher.update(plaintext, "utf8"),
    cipher.final(),
  ]);
  const authTag = cipher.getAuthTag();

  return {
    encryptedApiKey: ciphertext.toString("base64"),
    iv: iv.toString("base64"),
    authTag: authTag.toString("base64"),
    keyVersion: version,
  };
}

function tryDecryptWithKey(
  ciphertext: Buffer,
  iv: Buffer,
  authTag: Buffer,
  key: Buffer,
): string {
  const decipher = createDecipheriv(ALGORITHM, key, iv, {
    authTagLength: AUTH_TAG_LENGTH_BYTES,
  });
  decipher.setAuthTag(authTag);

  const plaintext = Buffer.concat([
    decipher.update(ciphertext),
    decipher.final(),
  ]);
  return plaintext.toString("utf8");
}

export function decryptSecret(payload: EncryptedSecretPayload): string {
  if (!payload.encryptedApiKey || !payload.iv || !payload.authTag) {
    throw new Error("Encrypted secret payload is incomplete");
  }
  const ring = resolveKeyring();
  const iv = Buffer.from(payload.iv, "base64");
  const authTag = Buffer.from(payload.authTag, "base64");
  const ciphertext = Buffer.from(payload.encryptedApiKey, "base64");

  if (iv.length !== IV_LENGTH_BYTES) {
    throw new Error("Invalid initialization vector length");
  }
  if (authTag.length !== AUTH_TAG_LENGTH_BYTES) {
    throw new Error("Invalid authentication tag length");
  }

  const ordered =
    typeof payload.keyVersion === "number"
      ? [
          ...ring.filter((entry) => entry.version === payload.keyVersion),
          ...ring.filter((entry) => entry.version !== payload.keyVersion),
        ]
      : ring;

  if (
    typeof payload.keyVersion === "number" &&
    !ring.some((entry) => entry.version === payload.keyVersion)
  ) {
    // Allow fallback check across keyring only if an unversioned legacy key matched; otherwise fail clearly.
    for (const entry of ring) {
      try {
        return tryDecryptWithKey(ciphertext, iv, authTag, entry.key);
      } catch {
        // Continue scanning keyring.
      }
    }
    throw new Error(
      `Encryption key version ${payload.keyVersion} is unavailable in keyring`,
    );
  }

  let lastError: unknown;
  for (const entry of ordered) {
    try {
      return tryDecryptWithKey(ciphertext, iv, authTag, entry.key);
    } catch (error) {
      lastError = error;
    }
  }

  throw lastError instanceof Error
    ? lastError
    : new Error("Failed to decrypt secret with any key in keyring");
}

export function needsKeyRotation(keyVersion: number | null | undefined): boolean {
  const activeVersion = getActiveKeyVersion();
  return (keyVersion ?? 1) !== activeVersion;
}

export function reEncryptSecret(
  payload: EncryptedSecretPayload,
): VersionedEncryptedSecretPayload {
  const plaintext = decryptSecret(payload);
  return encryptSecret(plaintext);
}

export function hasConfiguredSecret(
  payload: Partial<EncryptedSecretPayload> | null | undefined,
): boolean {
  return Boolean(
    payload && payload.encryptedApiKey && payload.iv && payload.authTag,
  );
}
