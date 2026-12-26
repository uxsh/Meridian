import { describe, expect, it } from "vitest";
import { aiConfigUpdateSchema, aiTestConnectionSchema } from "@/lib/validation";

describe("AI settings validation schemas", () => {
  it("accepts valid BYOK config payloads and Ollama URLs", () => {
    const gemini = aiConfigUpdateSchema.safeParse({
      provider: "GEMINI",
      model: "gemini-2.5-flash",
      apiKey: "AIza-test-key",
      isActive: true,
    });
    expect(gemini.success).toBe(true);

    const ollama = aiConfigUpdateSchema.safeParse({
      provider: "OLLAMA",
      model: "llama3.2",
      baseUrl: "http://localhost:11434",
    });
    expect(ollama.success).toBe(true);

    const testPayload = aiTestConnectionSchema.safeParse({
      provider: "OPENAI",
      model: "gpt-4o-mini",
    });
    expect(testPayload.success).toBe(true);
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
