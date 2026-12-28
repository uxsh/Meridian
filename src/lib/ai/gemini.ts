import { AiProviderType, EngineUsed, RiskState, TaskStatus } from "@prisma/client";
import {
  DEFAULT_PROVIDER_MODELS,
  SYSTEM_PROPOSAL_INSTRUCTION,
  SYSTEM_SUMMARY_INSTRUCTION,
  buildFallbackDraft,
  buildFallbackSummary,
  buildProposalUserPrompt,
  formatThreadTranscript,
  isRecord,
  parseValidatedProposal,
  safeErrorMessage,
  type AiProvider,
  type AiTokenUsage,
  type ConnectionTestResult,
  type GenerateProposalInput,
  type ProposalDraft,
  type SummarizeThreadResult,
  type ThreadMessageInput,
} from "@/lib/ai/types";

const GEMINI_API_BASE =
  "https://generativelanguage.googleapis.com/v1beta/models";
const MODEL_LIST_TIMEOUT_MS = 2_500;
const GENERATION_TIMEOUT_MS = 8_000;
const TEST_TIMEOUT_MS = 5_000;
const MODEL_CACHE_TTL_MS = 30 * 60 * 1_000;

const modelCollator = new Intl.Collator("en", {
  numeric: true,
  sensitivity: "base",
});

let modelCache: {
  apiKey: string;
  models: string[];
  expiresAt: number;
} | null = null;

export function clearGeminiModelCache(): void {
  modelCache = null;
}

const geminiResponseSchema = {
  type: "OBJECT",
  properties: {
    type: {
      type: "STRING",
      enum: [
        "CREATE_TASK",
        "UPDATE_TASK_STATUS",
        "ADD_DEPENDENCY",
        "REASSIGN_OWNER",
        "FLAG_RISK",
      ],
    },
    citations: {
      type: "ARRAY",
      items: {
        type: "OBJECT",
        properties: {
          documentId: { type: "STRING" },
          chunkId: { type: "STRING" },
          quote: { type: "STRING" },
        },
        required: ["documentId", "chunkId", "quote"],
      },
    },
    rationale: { type: "STRING" },
    idempotencyKey: { type: "STRING" },
    title: { type: "STRING" },
    description: { type: "STRING" },
    projectId: { type: "STRING" },
    ownerId: { type: "STRING" },
    dueAt: { type: "STRING" },
    taskId: { type: "STRING" },
    status: { type: "STRING", enum: Object.values(TaskStatus) },
    expectedVersion: { type: "INTEGER" },
    blockerTaskId: { type: "STRING" },
    blockedTaskId: { type: "STRING" },
    riskState: { type: "STRING", enum: Object.values(RiskState) },
  },
  required: ["type", "citations", "rationale", "idempotencyKey"],
};

function normalizeModelName(value: string): string | null {
  const name = value.startsWith("models/") ? value.slice("models/".length) : value;
  return /^[A-Za-z0-9._-]+$/.test(name) ? name : null;
}

function rankModels(models: string[]): string[] {
  const stable = models.filter(
    (name) => !/(?:preview|experimental|(?:^|[-.])exp(?:$|[-.]))/i.test(name),
  );
  const candidates = stable.length > 0 ? stable : models;
  return [...new Set(candidates)].sort((left, right) => {
    const leftRank = left.toLowerCase().includes("flash") ? 0 : 1;
    const rightRank = right.toLowerCase().includes("flash") ? 0 : 1;
    return leftRank - rightRank || modelCollator.compare(right, left);
  });
}

function modelIsUnavailable(status: number, responseBody: string): boolean {
  if (status === 404 || status === 410) return true;
  return (
    status === 400 &&
    /model.{0,40}(not found|not available|unsupported|retired)|(?:not found|not available|unsupported|retired).{0,40}model/i.test(
      responseBody,
    )
  );
}

function extractGeminiText(value: unknown): string | null {
  if (!isRecord(value) || !Array.isArray(value.candidates) || value.candidates.length === 0) {
    return null;
  }
  const first: unknown = value.candidates[0];
  if (!isRecord(first) || !isRecord(first.content) || !Array.isArray(first.content.parts)) {
    return null;
  }
  const part = first.content.parts.find(
    (candidate): candidate is { text: string } =>
      isRecord(candidate) && typeof candidate.text === "string",
  );
  return part?.text ?? null;
}

function extractGeminiUsage(value: unknown): AiTokenUsage | undefined {
  if (!isRecord(value) || !isRecord(value.usageMetadata)) return undefined;
  const meta = value.usageMetadata;
  const promptTokens =
    typeof meta.promptTokenCount === "number" ? meta.promptTokenCount : undefined;
  const completionTokens =
    typeof meta.candidatesTokenCount === "number"
      ? meta.candidatesTokenCount
      : undefined;
  const totalTokens =
    typeof meta.totalTokenCount === "number"
      ? meta.totalTokenCount
      : promptTokens !== undefined || completionTokens !== undefined
        ? (promptTokens ?? 0) + (completionTokens ?? 0)
        : undefined;
  if (
    promptTokens === undefined &&
    completionTokens === undefined &&
    totalTokens === undefined
  ) {
    return undefined;
  }
  return { promptTokens, completionTokens, totalTokens };
}

async function discoverGeminiModels(
  apiKey: string,
  requestId?: string,
  forceRefresh = false,
): Promise<string[]> {
  if (
    !forceRefresh &&
    modelCache?.apiKey === apiKey &&
    modelCache.expiresAt > Date.now()
  ) {
    return modelCache.models;
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), MODEL_LIST_TIMEOUT_MS);
  try {
    const response = await fetch(`${GEMINI_API_BASE}?pageSize=100`, {
      headers: { "x-goog-api-key": apiKey },
      signal: controller.signal,
    });
    if (!response.ok) return [];

    const body: unknown = await response.json();
    if (!isRecord(body) || !Array.isArray(body.models)) return [];
    const models = body.models.flatMap((entry): string[] => {
      if (!isRecord(entry) || typeof entry.name !== "string") return [];
      if (
        !Array.isArray(entry.supportedGenerationMethods) ||
        !entry.supportedGenerationMethods.includes("generateContent")
      ) {
        return [];
      }
      const name = normalizeModelName(entry.name);
      return name ? [name] : [];
    });
    const ranked = rankModels(models);
    if (ranked.length > 0) {
      modelCache = {
        apiKey,
        models: ranked,
        expiresAt: Date.now() + MODEL_CACHE_TTL_MS,
      };
    }
    return ranked;
  } catch (error) {
    console.warn("Gemini model discovery unavailable", {
      reason: error instanceof Error ? error.name : "unknown error",
      requestId,
    });
    return [];
  } finally {
    clearTimeout(timeout);
  }
}

export class GeminiProvider implements AiProvider {
  readonly providerType = AiProviderType.GEMINI;
  readonly modelName: string;
  private readonly apiKey: string;
  private readonly preferredModel: string | null;

  constructor(options: { apiKey: string; model?: string | null }) {
    this.apiKey = options.apiKey;
    const normalized = options.model ? normalizeModelName(options.model.trim()) : null;
    this.preferredModel = normalized;
    this.modelName = normalized ?? DEFAULT_PROVIDER_MODELS[AiProviderType.GEMINI];
  }

  private async resolveCandidates(requestId?: string): Promise<string[]> {
    const discovered = await discoverGeminiModels(this.apiKey, requestId);
    let candidates =
      discovered.length > 0
        ? [...discovered]
        : [this.preferredModel, DEFAULT_PROVIDER_MODELS[AiProviderType.GEMINI]].filter(
            (model): model is string => model !== null,
          );
    if (this.preferredModel && candidates.includes(this.preferredModel)) {
      candidates = [
        this.preferredModel,
        ...candidates.filter((model) => model !== this.preferredModel),
      ];
    }
    return candidates;
  }

  async generateProposal(input: GenerateProposalInput): Promise<ProposalDraft> {
    const startedAt = Date.now();
    const candidates = await this.resolveCandidates(input.requestId);
    const attempted = new Set<string>();

    while (candidates.length > 0 && attempted.size < 3) {
      const model = candidates.shift();
      if (!model || attempted.has(model)) continue;
      attempted.add(model);

      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), GENERATION_TIMEOUT_MS);
      try {
        const response = await fetch(
          `${GEMINI_API_BASE}/${encodeURIComponent(model)}:generateContent`,
          {
            method: "POST",
            headers: {
              "content-type": "application/json",
              "x-goog-api-key": this.apiKey,
            },
            signal: controller.signal,
            body: JSON.stringify({
              systemInstruction: {
                parts: [{ text: SYSTEM_PROPOSAL_INSTRUCTION }],
              },
              contents: [
                {
                  role: "user",
                  parts: [{ text: buildProposalUserPrompt(input) }],
                },
              ],
              generationConfig: {
                responseMimeType: "application/json",
                responseSchema: geminiResponseSchema,
              },
            }),
          },
        );
        if (!response.ok) {
          const responseBody = await response.text();
          if (modelIsUnavailable(response.status, responseBody)) {
            modelCache = null;
            const refreshed = await discoverGeminiModels(
              this.apiKey,
              input.requestId,
              true,
            );
            candidates.push(
              ...refreshed.filter(
                (available) =>
                  !attempted.has(available) && !candidates.includes(available),
              ),
            );
            console.warn("Gemini model unavailable; trying another supported model", {
              model,
              status: response.status,
              requestId: input.requestId,
            });
            continue;
          }
          if (response.status !== 429) {
            console.warn("Gemini proposal generation returned a non-success status", {
              model,
              status: response.status,
              requestId: input.requestId,
            });
          }
          return buildFallbackDraft(input, startedAt);
        }
        const body: unknown = await response.json();
        const text = extractGeminiText(body);
        if (!text) throw new Error("Gemini response did not contain proposal JSON");
        const payload = parseValidatedProposal(text, input.idempotencyKey);
        return {
          payload,
          engineUsed: EngineUsed.GEMINI,
          model,
          latencyMs: Date.now() - startedAt,
          usage: extractGeminiUsage(body),
        };
      } catch (error) {
        if (!(error instanceof Error && error.name === "AbortError")) {
          console.warn("Gemini proposal generation fell back to deterministic mode", {
            model,
            reason: error instanceof Error ? error.name : "unknown error",
            requestId: input.requestId,
          });
        }
        return buildFallbackDraft(input, startedAt);
      } finally {
        clearTimeout(timeout);
      }
    }
    return buildFallbackDraft(input, startedAt);
  }

  async summarizeThreadWithUsage(
    messages: ThreadMessageInput[],
  ): Promise<SummarizeThreadResult> {
    if (messages.length === 0) return { text: buildFallbackSummary(messages) };
    const candidates = await this.resolveCandidates();
    const model = candidates[0] ?? this.modelName;

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), GENERATION_TIMEOUT_MS);
    try {
      const response = await fetch(
        `${GEMINI_API_BASE}/${encodeURIComponent(model)}:generateContent`,
        {
          method: "POST",
          headers: {
            "content-type": "application/json",
            "x-goog-api-key": this.apiKey,
          },
          signal: controller.signal,
          body: JSON.stringify({
            systemInstruction: {
              parts: [{ text: SYSTEM_SUMMARY_INSTRUCTION }],
            },
            contents: [
              {
                role: "user",
                parts: [{ text: formatThreadTranscript(messages) }],
              },
            ],
          }),
        },
      );
      if (!response.ok) return { text: buildFallbackSummary(messages) };
      const body: unknown = await response.json();
      const text = extractGeminiText(body)?.trim();
      if (!text) return { text: buildFallbackSummary(messages) };
      return { text, usage: extractGeminiUsage(body) };
    } catch {
      return { text: buildFallbackSummary(messages) };
    } finally {
      clearTimeout(timeout);
    }
  }

  async summarizeThread(messages: ThreadMessageInput[]): Promise<string> {
    const result = await this.summarizeThreadWithUsage(messages);
    return result.text;
  }

  async testConnection(): Promise<ConnectionTestResult> {
    const startedAt = Date.now();
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), TEST_TIMEOUT_MS);
    try {
      const response = await fetch(`${GEMINI_API_BASE}?pageSize=10`, {
        headers: { "x-goog-api-key": this.apiKey },
        signal: controller.signal,
      });
      const latencyMs = Date.now() - startedAt;
      if (!response.ok) {
        return {
          ok: false,
          latencyMs,
          error: `Gemini returned HTTP ${response.status}`,
        };
      }
      return { ok: true, latencyMs };
    } catch (error) {
      return {
        ok: false,
        latencyMs: Date.now() - startedAt,
        error: safeErrorMessage(error, this.apiKey),
      };
    } finally {
      clearTimeout(timeout);
    }
  }
}
