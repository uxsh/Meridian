import { randomBytes } from "node:crypto";
import { afterEach, describe, expect, it, vi } from "vitest";
import { decryptSecret, encryptSecret, hasConfiguredSecret } from "@/lib/crypto";
import { parseEncryptionKey, validateEnv } from "@/lib/env";

describe("env validation", () => {
  it("accepts a 32-byte hex or base64 ENCRYPTION_KEY and optional GEMINI_API_KEY", () => {
    const hexKey = randomBytes(32).toString("hex");
    const base64Key = randomBytes(32).toString("base64");

    expect(parseEncryptionKey(hexKey)?.length).toBe(32);
    expect(parseEncryptionKey(base64Key)?.length).toBe(32);
    expect(validateEnv({ ENCRYPTION_KEY: hexKey }).ENCRYPTION_KEY).toBe(hexKey);
    expect(validateEnv({ ENCRYPTION_KEY: base64Key }).ENCRYPTION_KEY).toBe(base64Key);
    expect(validateEnv({ ENCRYPTION_KEY: "", GEMINI_API_KEY: "" }).GEMINI_API_KEY).toBeUndefined();
  });

  it("rejects invalid ENCRYPTION_KEY lengths and formats", () => {
    expect(parseEncryptionKey("too-short")).toBeNull();
    expect(parseEncryptionKey("a".repeat(62))).toBeNull();
    expect(parseEncryptionKey(randomBytes(16).toString("base64"))).toBeNull();
    expect(() => validateEnv({ ENCRYPTION_KEY: "not-a-valid-key" })).toThrow(/ENCRYPTION_KEY/);
  });
});

describe("AES-256-GCM secret vault", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("round-trips secrets with unique random IVs", () => {
    vi.stubEnv("ENCRYPTION_KEY", randomBytes(32).toString("hex"));
    const plaintext = "sk-test-super-secret-value-12345";

    const first = encryptSecret(plaintext);
    const second = encryptSecret(plaintext);

    expect(first.encryptedApiKey).not.toBe(plaintext);
    expect(first.encryptedApiKey).not.toContain("sk-test");
    expect(first.iv).not.toBe(second.iv);
    expect(first.encryptedApiKey).not.toBe(second.encryptedApiKey);
    expect(decryptSecret(first)).toBe(plaintext);
    expect(decryptSecret(second)).toBe(plaintext);
    expect(hasConfiguredSecret(first)).toBe(true);
    expect(hasConfiguredSecret({ encryptedApiKey: "", iv: "", authTag: "" })).toBe(false);
  });

  it("rejects tampered ciphertext or authTag", () => {
    vi.stubEnv("ENCRYPTION_KEY", randomBytes(32).toString("base64"));
    const encrypted = encryptSecret("sk-tamper-check");
    const tamperedTag = Buffer.from(encrypted.authTag, "base64");
    tamperedTag[0] ^= 0xff;

    expect(() =>
      decryptSecret({
        ...encrypted,
        authTag: tamperedTag.toString("base64"),
      }),
    ).toThrow();
  });

  it("rejects decryption with a different ENCRYPTION_KEY", () => {
    vi.stubEnv("ENCRYPTION_KEY", randomBytes(32).toString("hex"));
    const encrypted = encryptSecret("sk-rotation-check");

    vi.stubEnv("ENCRYPTION_KEY", randomBytes(32).toString("hex"));
    expect(() => decryptSecret(encrypted)).toThrow();
  });

  it("throws when ENCRYPTION_KEY is missing", () => {
    vi.stubEnv("ENCRYPTION_KEY", "");
    expect(() => encryptSecret("sk-missing-key")).toThrow(/ENCRYPTION_KEY/);
  });

  it("throws when encrypting an empty secret", () => {
    vi.stubEnv("ENCRYPTION_KEY", randomBytes(32).toString("hex"));
    expect(() => encryptSecret("")).toThrow(/empty secret/);
  });
});
