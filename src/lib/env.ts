import { z } from "zod";

const HEX_KEY_REGEX = /^[0-9a-fA-F]{64}$/;
const BASE64_KEY_REGEX = /^[A-Za-z0-9+/]+={0,2}$/;

/**
 * Decodes a 32-byte encryption key encoded as either 64-character hex or standard base64.
 * Returns null when invalid so Zod validation can emit a clear error message.
 */
export function parseEncryptionKey(raw: string): Buffer | null {
  const value = raw.trim();
  if (!value) return null;

  if (HEX_KEY_REGEX.test(value)) {
    const key = Buffer.from(value, "hex");
    return key.length === 32 ? key : null;
  }

  if (BASE64_KEY_REGEX.test(value) && value.length % 4 === 0) {
    const key = Buffer.from(value, "base64");
    return key.length === 32 ? key : null;
  }

  return null;
}

export type KeyringEntry = {
  version: number;
  key: Buffer;
};

/**
 * Parses `ENCRYPTION_KEYS_PREVIOUS` encoded either as JSON (`{"1":"<hex|b64>"}`)
 * or comma-separated `version:key` entries (`1:<hex|b64>,2:<hex|b64>`).
 */
export function parsePreviousEncryptionKeys(raw: string | undefined): KeyringEntry[] {
  const trimmed = raw?.trim();
  if (!trimmed) return [];

  if (trimmed.startsWith("{")) {
    let parsed: unknown;
    try {
      parsed = JSON.parse(trimmed);
    } catch {
      throw new Error("ENCRYPTION_KEYS_PREVIOUS must be valid JSON or version:key pairs");
    }
    if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
      throw new Error("ENCRYPTION_KEYS_PREVIOUS JSON must map version numbers to keys");
    }
    const entries: KeyringEntry[] = [];
    for (const [verStr, keyVal] of Object.entries(parsed)) {
      const version = Number(verStr);
      if (!Number.isInteger(version) || version < 1 || typeof keyVal !== "string") {
        throw new Error(`Invalid version entry in ENCRYPTION_KEYS_PREVIOUS: ${verStr}`);
      }
      const key = parseEncryptionKey(keyVal);
      if (!key) {
        throw new Error(`Invalid 32-byte key for version ${version} in ENCRYPTION_KEYS_PREVIOUS`);
      }
      entries.push({ version, key });
    }
    return entries;
  }

  const entries: KeyringEntry[] = [];
  for (const part of trimmed.split(",")) {
    const item = part.trim();
    if (!item) continue;
    const colon = item.indexOf(":");
    if (colon <= 0) {
      throw new Error("ENCRYPTION_KEYS_PREVIOUS entries must use <version>:<key> format");
    }
    const version = Number(item.slice(0, colon).trim());
    const keyStr = item.slice(colon + 1).trim();
    if (!Number.isInteger(version) || version < 1) {
      throw new Error(`Invalid key version in ENCRYPTION_KEYS_PREVIOUS: ${item.slice(0, colon)}`);
    }
    const key = parseEncryptionKey(keyStr);
    if (!key) {
      throw new Error(`Invalid 32-byte key for version ${version} in ENCRYPTION_KEYS_PREVIOUS`);
    }
    entries.push({ version, key });
  }
  return entries;
}

export const envSchema = z.object({
  DATABASE_URL: z.string().min(1).optional(),
  DIRECT_URL: z.string().min(1).optional(),
  REDIS_URL: z.string().min(1).optional(),
  SESSION_SECRET: z
    .string()
    .min(32, "SESSION_SECRET must contain at least 32 characters")
    .optional(),
  ENCRYPTION_KEY: z
    .string()
    .optional()
    .transform((value) => (value?.trim() ? value.trim() : undefined))
    .refine(
      (value) => value === undefined || parseEncryptionKey(value) !== null,
      "ENCRYPTION_KEY must be a 32-byte key encoded as 64 hex characters or base64",
    ),
  ENCRYPTION_KEY_VERSION: z
    .string()
    .optional()
    .transform((value) => {
      const trimmed = value?.trim();
      if (!trimmed) return 1;
      const n = Number(trimmed);
      return Number.isInteger(n) && n >= 1 ? n : Number.NaN;
    })
    .refine(
      (value) => Number.isInteger(value) && value >= 1,
      "ENCRYPTION_KEY_VERSION must be a positive integer",
    ),
  ENCRYPTION_KEYS_PREVIOUS: z
    .string()
    .optional()
    .transform((value) => (value?.trim() ? value.trim() : undefined)),
  GEMINI_API_KEY: z
    .string()
    .optional()
    .transform((value) => (value?.trim() ? value.trim() : undefined)),
  GEMINI_MODEL: z
    .string()
    .optional()
    .transform((value) => (value?.trim() ? value.trim() : undefined)),
  EMBEDDING_PROVIDER: z
    .string()
    .optional()
    .transform((value) => (value?.trim() ? value.trim() : undefined)),
  EMBEDDING_MODEL: z
    .string()
    .optional()
    .transform((value) => (value?.trim() ? value.trim() : undefined)),
  COOKIE_SECURE: z
    .enum(["true", "false", ""])
    .optional()
    .transform((value) => (value === "" ? undefined : value)),
  DEMO_MODE: z
    .string()
    .optional()
    .transform((value) => value?.trim().toLowerCase() === "true"),
  ALLOW_PRIVATE_OLLAMA_URLS: z
    .string()
    .optional()
    .transform((value) => value?.trim().toLowerCase() === "true"),
  REALTIME_WS_ENABLED: z
    .string()
    .optional()
    .transform((value) => value?.trim().toLowerCase() === "true"),
  S3_BUCKET: z
    .string()
    .optional()
    .transform((value) => (value?.trim() ? value.trim() : undefined)),
  S3_REGION: z
    .string()
    .optional()
    .transform((value) => (value?.trim() ? value.trim() : undefined)),
  S3_ENDPOINT: z
    .string()
    .optional()
    .transform((value) => (value?.trim() ? value.trim() : undefined)),
  S3_ACCESS_KEY_ID: z
    .string()
    .optional()
    .transform((value) => (value?.trim() ? value.trim() : undefined)),
  S3_SECRET_ACCESS_KEY: z
    .string()
    .optional()
    .transform((value) => (value?.trim() ? value.trim() : undefined)),
  S3_FORCE_PATH_STYLE: z
    .string()
    .optional()
    .transform((value) => value?.trim().toLowerCase() === "true"),
});

export type AppEnv = z.infer<typeof envSchema>;

export function validateEnv(
  source: Record<string, string | undefined> = process.env,
): AppEnv {
  return envSchema.parse(source);
}

export function getEncryptionKey(
  source: Record<string, string | undefined> = process.env,
): Buffer {
  const parsed = validateEnv(source);
  if (!parsed.ENCRYPTION_KEY) {
    throw new Error(
      "ENCRYPTION_KEY is required (32-byte key as 64 hex characters or base64)",
    );
  }
  const key = parseEncryptionKey(parsed.ENCRYPTION_KEY);
  if (!key) {
    throw new Error(
      "ENCRYPTION_KEY must be a 32-byte key encoded as 64 hex characters or base64",
    );
  }
  return key;
}

export function getActiveEncryptionKeyVersion(
  source: Record<string, string | undefined> = process.env,
): number {
  return validateEnv(source).ENCRYPTION_KEY_VERSION;
}

export function getEncryptionKeyring(
  source: Record<string, string | undefined> = process.env,
): KeyringEntry[] {
  const activeKey = getEncryptionKey(source);
  const activeVersion = getActiveEncryptionKeyVersion(source);
  const previous = parsePreviousEncryptionKeys(source.ENCRYPTION_KEYS_PREVIOUS);
  const seen = new Set<number>([activeVersion]);
  const ring: KeyringEntry[] = [{ version: activeVersion, key: activeKey }];
  for (const entry of previous) {
    if (!seen.has(entry.version)) {
      seen.add(entry.version);
      ring.push(entry);
    }
  }
  return ring;
}
