// Server-only AES-256-GCM encryption helper for workspace BYOK secrets.
// Never import this module from Client Components or log decrypted outputs.
import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import { isDemoMode } from "@/lib/demo-mode";
import { getEncryptionKey } from "@/lib/env";

const ALGORITHM = "aes-256-gcm";
const IV_LENGTH_BYTES = 12;
const AUTH_TAG_LENGTH_BYTES = 16;

const globalForCrypto = globalThis as typeof globalThis & {
  meridianDemoEncryptionKey?: Buffer;
};

function resolveEncryptionKey(): Buffer {
  if (process.env.ENCRYPTION_KEY?.trim()) {
    return getEncryptionKey();
  }
  if (isDemoMode() && process.env.NODE_ENV !== "test" && !process.env.VITEST) {
    if (!globalForCrypto.meridianDemoEncryptionKey) {
      globalForCrypto.meridianDemoEncryptionKey = randomBytes(32);
    }
    return globalForCrypto.meridianDemoEncryptionKey;
  }
  return getEncryptionKey();
}

export type EncryptedSecretPayload = {
  encryptedApiKey: string;
  iv: string;
  authTag: string;
};

export function encryptSecret(plaintext: string): EncryptedSecretPayload {
  if (!plaintext) {
    throw new Error("Cannot encrypt an empty secret");
  }
  const key = resolveEncryptionKey();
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
  };
}

export function decryptSecret(payload: EncryptedSecretPayload): string {
  if (!payload.encryptedApiKey || !payload.iv || !payload.authTag) {
    throw new Error("Encrypted secret payload is incomplete");
  }
  const key = resolveEncryptionKey();
  const iv = Buffer.from(payload.iv, "base64");
  const authTag = Buffer.from(payload.authTag, "base64");
  const ciphertext = Buffer.from(payload.encryptedApiKey, "base64");

  if (iv.length !== IV_LENGTH_BYTES) {
    throw new Error("Invalid initialization vector length");
  }
  if (authTag.length !== AUTH_TAG_LENGTH_BYTES) {
    throw new Error("Invalid authentication tag length");
  }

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

export function hasConfiguredSecret(
  payload: Partial<EncryptedSecretPayload> | null | undefined,
): boolean {
  return Boolean(
    payload && payload.encryptedApiKey && payload.iv && payload.authTag,
  );
}
