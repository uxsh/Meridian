import { afterEach, describe, expect, it, vi } from "vitest";
import { generateProposal } from "@/lib/proposals";

function modelListResponse(...names: string[]): Response {
  return Response.json({
    models: names.map((name) => ({
      name: `models/${name}`,
      supportedGenerationMethods: ["generateContent"],
    })),
  });
}

function proposalResponse(idempotencyKey: string): Response {
  return Response.json({
    candidates: [
      {
        content: {
          parts: [
            {
              text: JSON.stringify({
                type: "CREATE_TASK",
                title: "Review launch",
                description: "",
                citations: [],
                rationale: "The launch brief calls for a review.",
                idempotencyKey,
              }),
            },
          ],
        },
      },
    ],
  });
}

describe("Gemini fallback contract", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  it("uses a deterministic proposal when no Gemini key is configured", async () => {
    vi.stubEnv("GEMINI_API_KEY", "");
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    const result = await generateProposal({
      workspaceId: "workspace-1",
      prompt: "Review launch readiness",
      idempotencyKey: "launch-review-001",
    });
    expect(result.engineUsed).toBe("FALLBACK");
    expect(result.payload.type).toBe("CREATE_TASK");
    expect(result.payload.idempotencyKey).toBe("launch-review-001");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("falls back on a forced Gemini rate limit", async () => {
    vi.stubEnv("GEMINI_API_KEY", "rate-limit-test-key");
    vi.stubGlobal(
      "fetch",
      vi
        .fn()
        .mockResolvedValueOnce(modelListResponse("gemini-2.5-flash"))
        .mockResolvedValueOnce(new Response(null, { status: 429 })),
    );
    const result = await generateProposal({
      workspaceId: "workspace-1",
      prompt: "Review launch readiness",
      idempotencyKey: "launch-review-002",
    });
    expect(result.engineUsed).toBe("FALLBACK");
  });

  it("falls back on malformed Gemini JSON", async () => {
    vi.stubEnv("GEMINI_API_KEY", "invalid-json-test-key");
    vi.stubGlobal(
      "fetch",
      vi
        .fn()
        .mockResolvedValueOnce(modelListResponse("gemini-2.5-flash"))
        .mockResolvedValueOnce(
          Response.json({
            candidates: [{ content: { parts: [{ text: "{not json}" }] } }],
          }),
        ),
    );
    const result = await generateProposal({
      workspaceId: "workspace-1",
      prompt: "Review launch readiness",
      idempotencyKey: "launch-review-invalid",
    });
    expect(result.engineUsed).toBe("FALLBACK");
  });

  it("falls back when the Gemini request times out", async () => {
    vi.stubEnv("GEMINI_API_KEY", "timeout-test-key");
    vi.stubGlobal(
      "fetch",
      vi
        .fn()
        .mockResolvedValueOnce(modelListResponse("gemini-2.5-flash"))
        .mockRejectedValueOnce(
          new DOMException("Request timed out", "AbortError"),
        ),
    );
    const result = await generateProposal({
      workspaceId: "workspace-1",
      prompt: "Review launch readiness",
      idempotencyKey: "launch-review-003",
    });
    expect(result.engineUsed).toBe("FALLBACK");
  });

  it("reselects a supported model if the selected model has retired", async () => {
    vi.stubEnv("GEMINI_API_KEY", "retired-model-test-key");
    vi.stubEnv("GEMINI_MODEL", "gemini-3.1-flash");
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        modelListResponse("gemini-3.1-flash", "gemini-2.5-flash"),
      )
      .mockResolvedValueOnce(
        new Response("model not found", { status: 404 }),
      )
      .mockResolvedValueOnce(modelListResponse("gemini-2.5-flash"))
      .mockResolvedValueOnce(proposalResponse("launch-review-retired"));
    vi.stubGlobal("fetch", fetchMock);

    const result = await generateProposal({
      workspaceId: "workspace-1",
      prompt: "Review launch readiness",
      idempotencyKey: "launch-review-retired",
    });

    expect(result.engineUsed).toBe("GEMINI");
    expect(result.model).toBe("gemini-2.5-flash");
    expect(String(fetchMock.mock.calls[1]?.[0])).toContain(
      "gemini-3.1-flash:generateContent",
    );
    expect(String(fetchMock.mock.calls[3]?.[0])).toContain(
      "gemini-2.5-flash:generateContent",
    );
    expect(String(fetchMock.mock.calls[3]?.[0])).not.toContain(
      "retired-model-test-key",
    );
    expect(fetchMock.mock.calls[3]?.[1]?.headers).toMatchObject({
      "x-goog-api-key": "retired-model-test-key",
    });
  });
});
