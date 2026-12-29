import { afterEach, describe, expect, it, vi } from "vitest";
import { clearGeminiModelCache } from "@/lib/ai/provider";
import { generateProposal } from "@/lib/proposals";

const createInteractionMock = vi.fn();
const listModelsMock = vi.fn();

vi.mock("@google/genai", () => ({
  GoogleGenAI: class MockGoogleGenAI {
    interactions = {
      create: createInteractionMock,
    };
    models = {
      list: listModelsMock,
    };
  },
}));

function makeAsyncPager(names: string[]) {
  return {
    async *[Symbol.asyncIterator]() {
      for (const name of names) {
        yield {
          name: `models/${name}`,
          supportedActions: ["createInteraction", "generateContent"],
        };
      }
    },
  };
}

describe("Gemini Interactions API fallback contract", () => {
  afterEach(() => {
    clearGeminiModelCache();
    createInteractionMock.mockReset();
    listModelsMock.mockReset();
    vi.unstubAllEnvs();
  });

  it("uses a deterministic proposal when no Gemini key is configured", async () => {
    vi.stubEnv("GEMINI_API_KEY", "");
    const result = await generateProposal({
      workspaceId: "workspace-1",
      prompt: "Review launch readiness",
      idempotencyKey: "launch-review-001",
    });
    expect(result.engineUsed).toBe("FALLBACK");
    expect(result.payload.type).toBe("CREATE_TASK");
    expect(result.payload.idempotencyKey).toBe("launch-review-001");
    expect(createInteractionMock).not.toHaveBeenCalled();
  });

  it("falls back cleanly when Gemini interactions throw a rate limit error", async () => {
    const primaryModel = process.env.TEST_GEMINI_MODEL ?? "gemini-configured-primary";
    vi.stubEnv("GEMINI_API_KEY", "rate-limit-test-key");
    vi.stubEnv("GEMINI_MODEL", primaryModel);
    listModelsMock.mockResolvedValue(makeAsyncPager([primaryModel]));
    createInteractionMock.mockRejectedValueOnce(new Error("429 Too Many Requests"));

    const result = await generateProposal({
      workspaceId: "workspace-1",
      prompt: "Review launch readiness",
      idempotencyKey: "launch-review-002",
    });
    expect(result.engineUsed).toBe("FALLBACK");
  });

  it("falls back on malformed JSON from Gemini interactions", async () => {
    const primaryModel = process.env.TEST_GEMINI_MODEL ?? "gemini-configured-primary";
    vi.stubEnv("GEMINI_API_KEY", "invalid-json-test-key");
    vi.stubEnv("GEMINI_MODEL", primaryModel);
    listModelsMock.mockResolvedValue(makeAsyncPager([primaryModel]));
    createInteractionMock.mockResolvedValueOnce({ output_text: "{not json}" });

    const result = await generateProposal({
      workspaceId: "workspace-1",
      prompt: "Review launch readiness",
      idempotencyKey: "launch-review-invalid",
    });
    expect(result.engineUsed).toBe("FALLBACK");
  });

  it("reselects another discovered model if the configured model returns not found", async () => {
    const retiredModel = "gemini-configured-retired";
    const backupModel = process.env.TEST_GEMINI_MODEL ?? "gemini-configured-active";
    vi.stubEnv("GEMINI_API_KEY", "retired-model-test-key");
    vi.stubEnv("GEMINI_MODEL", retiredModel);

    listModelsMock
      .mockResolvedValueOnce(makeAsyncPager([retiredModel, backupModel]))
      .mockResolvedValueOnce(makeAsyncPager([backupModel]));

    createInteractionMock
      .mockRejectedValueOnce(new Error("404 model not found"))
      .mockResolvedValueOnce({
        output_text: JSON.stringify({
          type: "CREATE_TASK",
          title: "Review launch",
          description: "",
          citations: [],
          rationale: "The launch brief calls for a review.",
          idempotencyKey: "launch-review-retired",
        }),
        usage: { total_input_tokens: 40, total_output_tokens: 20, total_tokens: 60 },
      });

    const result = await generateProposal({
      workspaceId: "workspace-1",
      prompt: "Review launch readiness",
      idempotencyKey: "launch-review-retired",
    });

    expect(result.engineUsed).toBe("GEMINI");
    expect(result.model).toBe(backupModel);
    expect(result.usage?.totalTokens).toBe(60);
    expect(createInteractionMock).toHaveBeenCalledWith(
      expect.objectContaining({
        model: backupModel,
        store: false,
      }),
    );
  });
});
