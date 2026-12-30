import { afterEach, describe, expect, it, vi } from "vitest";
import { clearGeminiModelCache } from "@/lib/ai/provider";
import { buildProposalUserPrompt, parseValidatedProposal } from "@/lib/ai/types";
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

  it("normalizes extra LLM keys, citation sectionTitle, null optionals, and date-only dueAt", () => {
    const raw = JSON.stringify({
      type: "CREATE_TASK",
      title: "Finalize cutover runbook",
      description: null,
      summary: "",
      taskId: "",
      projectId: null,
      ownerId: "",
      dueAt: "2026-12-31",
      citations: [
        {
          documentId: "doc-1",
          chunkId: "chunk-1",
          quote: "x".repeat(620),
          sectionTitle: "Launch Timing",
        },
      ],
      rationale: "Grounded in the launch brief.",
      idempotencyKey: "norm-test-001",
    });

    const parsed = parseValidatedProposal(raw, "norm-test-001");
    expect(parsed.type).toBe("CREATE_TASK");
    if (parsed.type === "CREATE_TASK") {
      expect(parsed.description).toBe("");
      expect(parsed.projectId).toBeUndefined();
      expect(parsed.ownerId).toBeUndefined();
      expect(parsed.dueAt).toBe("2026-12-31T00:00:00.000Z");
      expect(parsed.citations).toEqual([
        {
          documentId: "doc-1",
          chunkId: "chunk-1",
          quote: "x".repeat(500),
        },
      ]);
    }
  });

  it("normalizes MULTI_STEP_PLAN step statusValue and strips sectionTitle from prompt JSON", () => {
    const prompt = buildProposalUserPrompt({
      workspaceId: "ws-1",
      prompt: "Plan launch",
      idempotencyKey: "prompt-test-001",
      context: [
        {
          documentId: "doc-1",
          chunkId: "chunk-1",
          quote: "Thursday buffer added.",
          sectionTitle: "Timeline",
        },
      ],
    });
    expect(prompt).not.toContain('"sectionTitle"');

    const raw = JSON.stringify({
      type: "MULTI_STEP_PLAN",
      title: "Launch plan",
      summary: "Two-step follow-up.",
      steps: [
        {
          id: "step-1",
          type: "UPDATE_TASK_STATUS",
          taskId: "task-1",
          status: "DONE",
          expectedVersion: 2,
          title: "unused extra",
        },
      ],
      citations: [],
      rationale: "Based on launch update.",
      idempotencyKey: "prompt-test-001",
    });

    const parsed = parseValidatedProposal(raw, "prompt-test-001");
    expect(parsed.type).toBe("MULTI_STEP_PLAN");
    if (parsed.type === "MULTI_STEP_PLAN") {
      expect(parsed.steps[0]).toEqual({
        id: "step-1",
        status: "PENDING",
        type: "UPDATE_TASK_STATUS",
        taskId: "task-1",
        statusValue: "DONE",
        expectedVersion: 2,
      });
    }
  });
});
