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

export const envSchema = z.object({
  DATABASE_URL: z.string().min(1).optional(),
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
  GEMINI_API_KEY: z
    .string()
    .optional()
    .transform((value) => (value?.trim() ? value.trim() : undefined)),
  GEMINI_MODEL: z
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
