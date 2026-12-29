import { afterEach, describe, expect, it, vi } from "vitest";
import { aiConfigUpdateSchema, aiTestConnectionSchema } from "@/lib/validation";

describe("AI settings validation schemas", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("accepts valid BYOK config payloads, embedding models, token budgets, and Ollama URLs", () => {
    const gemini = aiConfigUpdateSchema.safeParse({
      provider: "GEMINI",
      model: process.env.TEST_GEMINI_MODEL ?? "configured-model-override",
      apiKey: "AIza-test-key",
      isActive: true,
      embeddingProvider: "OPENAI",
      embeddingModel: "text-embedding-3-small",
      dailyTokenBudget: 250000,
      monthlyTokenBudget: 5000000,
      enforceBudget: true,
    });
    expect(gemini.success).toBe(true);

    const ollama = aiConfigUpdateSchema.safeParse({
      provider: "OLLAMA",
      model: "llama3.2",
      baseUrl: "http://localhost:11434",
    });
    expect(ollama.success).toBe(true);

    const ollamaLoopback = aiConfigUpdateSchema.safeParse({
      provider: "OLLAMA",
      model: "llama3.2",
      baseUrl: "http://127.0.0.1:11434",
    });
    expect(ollamaLoopback.success).toBe(true);

    const testPayload = aiTestConnectionSchema.safeParse({
      provider: "OPENAI",
      model: "gpt-4o-mini",
      embeddingProvider: "OPENAI",
      embeddingModel: "text-embedding-3-small",
    });
    expect(testPayload.success).toBe(true);
  });

  it("blocks cloud metadata and RFC1918 Ollama URLs in production unless explicitly allowed", () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("ALLOW_PRIVATE_OLLAMA_URLS", "false");

    expect(
      aiConfigUpdateSchema.safeParse({
        provider: "OLLAMA",
        model: "llama3.2",
        baseUrl: "http://169.254.169.254/latest/meta-data",
      }).success,
    ).toBe(false);

    expect(
      aiConfigUpdateSchema.safeParse({
        provider: "OLLAMA",
        model: "llama3.2",
        baseUrl: "http://metadata.google.internal/computeMetadata/v1",
      }).success,
    ).toBe(false);

    expect(
      aiConfigUpdateSchema.safeParse({
        provider: "OLLAMA",
        model: "llama3.2",
        baseUrl: "http://10.0.0.5:11434",
      }).success,
    ).toBe(false);

    expect(
      aiConfigUpdateSchema.safeParse({
        provider: "OLLAMA",
        model: "llama3.2",
        baseUrl: "http://192.168.1.20:11434",
      }).success,
    ).toBe(false);

    expect(
      aiConfigUpdateSchema.safeParse({
        provider: "OLLAMA",
        model: "llama3.2",
        baseUrl: "http://localhost:11434",
      }).success,
    ).toBe(true);
    expect(
      aiConfigUpdateSchema.safeParse({
        provider: "OLLAMA",
        model: "llama3.2",
        baseUrl: "http://127.0.0.1:11434",
      }).success,
    ).toBe(true);

    vi.stubEnv("ALLOW_PRIVATE_OLLAMA_URLS", "true");
    expect(
      aiConfigUpdateSchema.safeParse({
        provider: "OLLAMA",
        model: "llama3.2",
        baseUrl: "http://10.0.0.5:11434",
      }).success,
    ).toBe(true);
    expect(
      aiConfigUpdateSchema.safeParse({
        provider: "OLLAMA",
        model: "llama3.2",
        baseUrl: "http://169.254.169.254/latest/meta-data",
      }).success,
    ).toBe(false);
  });

  it("rejects unsafe base URLs with non-http protocols or embedded credentials", () => {
    expect(
      aiConfigUpdateSchema.safeParse({
        provider: "OLLAMA",
        model: "llama3.2",
        baseUrl: "ftp://example.com",
      }).success,
    ).toBe(false);

    expect(
      aiConfigUpdateSchema.safeParse({
        provider: "OLLAMA",
        model: "llama3.2",
        baseUrl: "http://admin:secret@localhost:11434",
      }).success,
    ).toBe(false);

    expect(
      aiConfigUpdateSchema.safeParse({
        provider: "UNKNOWN",
        model: "foo",
      }).success,
    ).toBe(false);
  });
});
