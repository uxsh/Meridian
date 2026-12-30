import { GoogleGenAI } from "@google/genai";
import { AiProviderType, EngineUsed, RiskState, TaskStatus } from "@prisma/client";
import {
  SYSTEM_PROPOSAL_INSTRUCTION,
  SYSTEM_SUMMARY_INSTRUCTION,
  buildFallbackDraft,
  buildFallbackSummary,
  buildProposalUserPrompt,
  formatAiErrorReason,
  formatThreadTranscript,
  isRecord,
  parseValidatedProposal,
  safeErrorMessage,
  type AiProvider,
  type AiTokenUsage,
  type ConnectionTestResult,
  type GenerateProposalInput,
  type ProposalDraft,
  type StreamChunk,
  type SummarizeThreadResult,
  type ThreadMessageInput,
} from "@/lib/ai/types";

const MODEL_CACHE_TTL_MS = 30 * 60 * 1_000;
const PROHIBITED_GEMINI_MODEL_RE = /^(?:gemini-1\.5-|gemini-2\.0-|gemini-pro$)/i;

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
  type: "object",
  properties: {
    type: {
      type: "string",
      enum: [
        "CREATE_TASK",
        "UPDATE_TASK_STATUS",
        "ADD_DEPENDENCY",
        "REASSIGN_OWNER",
        "FLAG_RISK",
        "MULTI_STEP_PLAN",
      ],
    },
    citations: {
      type: "array",
      items: {
        type: "object",
        properties: {
          documentId: { type: "string" },
          chunkId: { type: "string" },
          quote: { type: "string" },
        },
        required: ["documentId", "chunkId", "quote"],
      },
    },
    rationale: { type: "string" },
    idempotencyKey: { type: "string" },
    title: { type: "string" },
    description: { type: "string" },
    summary: { type: "string" },
    projectId: { type: "string" },
    ownerId: { type: "string" },
    dueAt: { type: "string" },
    taskId: { type: "string" },
    status: { type: "string", enum: Object.values(TaskStatus) },
    expectedVersion: { type: "integer" },
    blockerTaskId: { type: "string" },
    blockedTaskId: { type: "string" },
    riskState: { type: "string", enum: Object.values(RiskState) },
    steps: {
      type: "array",
      items: {
        type: "object",
        properties: {
          id: { type: "string" },
          status: { type: "string", enum: ["PENDING", "APPROVED", "REJECTED"] },
          type: {
            type: "string",
            enum: [
              "CREATE_TASK",
              "UPDATE_TASK_STATUS",
              "ADD_DEPENDENCY",
              "REASSIGN_OWNER",
              "FLAG_RISK",
              "DRAFT_DOCUMENT_SECTION",
            ],
          },
          title: { type: "string" },
          description: { type: "string" },
          projectId: { type: "string" },
          ownerId: { type: "string" },
          dueAt: { type: "string" },
          taskId: { type: "string" },
          statusValue: { type: "string", enum: Object.values(TaskStatus) },
          expectedVersion: { type: "integer" },
          blockerTaskId: { type: "string" },
          blockedTaskId: { type: "string" },
          riskState: { type: "string", enum: Object.values(RiskState) },
          documentId: { type: "string" },
          sectionTitle: { type: "string" },
          content: { type: "string" },
        },
        required: ["id", "type"],
      },
    },
  },
  required: ["type", "citations", "rationale", "idempotencyKey"],
};

function normalizeModelName(value: string): string | null {
  const name = value.startsWith("models/") ? value.slice("models/".length) : value;
  if (!/^[A-Za-z0-9._-]+$/.test(name)) return null;
  if (PROHIBITED_GEMINI_MODEL_RE.test(name)) return null;
  return name;
}

function rankModels(models: string[]): string[] {
  const stable = models.filter(
    (name) =>
      !/(?:preview|experimental|(?:^|[-.])exp(?:$|[-.])|embedding|tts|transcribe|image|lyria|omni|genie|decision)/i.test(
        name,
      ),
  );
  const candidates = stable.length > 0 ? stable : models;
  return [...new Set(candidates)].sort((left, right) => {
    const leftRank = /flash|helium/i.test(left) ? 0 : 1;
    const rightRank = /flash|helium/i.test(right) ? 0 : 1;
    return leftRank - rightRank || modelCollator.compare(right, left);
  });
}

function createClient(apiKey: string): GoogleGenAI {
  return new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { "User-Agent": "aistudio-build" } },
  });
}

function extractInteractionUsage(interaction: unknown): AiTokenUsage | undefined {
  if (!isRecord(interaction) || !isRecord(interaction.usage)) return undefined;
  const usage = interaction.usage;
  const promptTokens =
    typeof usage.total_input_tokens === "number"
      ? usage.total_input_tokens
      : typeof usage.input_tokens === "number"
        ? usage.input_tokens
        : undefined;
  const completionTokens =
    typeof usage.total_output_tokens === "number"
      ? usage.total_output_tokens
      : typeof usage.output_tokens === "number"
        ? usage.output_tokens
        : undefined;
  const totalTokens =
    typeof usage.total_tokens === "number"
      ? usage.total_tokens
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

  try {
    const ai = createClient(apiKey);
    const pager = await ai.models.list({ config: { pageSize: 100 } });
    const discovered: string[] = [];
    for await (const entry of pager) {
      if (!entry || typeof entry.name !== "string") continue;
      const methods = entry.supportedActions;
      if (
        Array.isArray(methods) &&
        methods.length > 0 &&
        !methods.includes("generateContent") &&
        !methods.includes("createInteraction")
      ) {
        continue;
      }
      const name = normalizeModelName(entry.name);
      if (name) discovered.push(name);
    }
    const ranked = rankModels(discovered);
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
  }
}

export class GeminiProvider implements AiProvider {
  readonly providerType = AiProviderType.GEMINI;
  readonly modelName: string;
  private readonly apiKey: string;
  private readonly preferredModel: string | null;

  constructor(options: { apiKey: string; model?: string | null }) {
    this.apiKey = options.apiKey;
    const configured =
      options.model?.trim() || process.env.GEMINI_MODEL?.trim() || "";
    const normalized = configured ? normalizeModelName(configured) : null;
    this.preferredModel = normalized;
    this.modelName = normalized ?? "";
  }

  private async resolveCandidates(requestId?: string): Promise<string[]> {
    if (this.preferredModel) {
      const discovered = await discoverGeminiModels(this.apiKey, requestId);
      return [
        this.preferredModel,
        ...discovered.filter((m) => m !== this.preferredModel),
      ];
    }
    const discovered = await discoverGeminiModels(this.apiKey, requestId);
    return discovered;
  }

  async generateProposal(input: GenerateProposalInput): Promise<ProposalDraft> {
    const startedAt = Date.now();
    const candidates = await this.resolveCandidates(input.requestId);
    if (candidates.length === 0) {
      return buildFallbackDraft(input, startedAt);
    }

    const ai = createClient(this.apiKey);
    const attempted = new Set<string>();

    while (candidates.length > 0 && attempted.size < 3) {
      const model = candidates.shift();
      if (!model || attempted.has(model)) continue;
      attempted.add(model);

      try {
        const interaction = await ai.interactions.create({
          model,
          input: buildProposalUserPrompt(input),
          system_instruction: SYSTEM_PROPOSAL_INSTRUCTION,
          store: false,
          response_format: {
            type: "text",
            mime_type: "application/json",
            schema: geminiResponseSchema,
          },
        });
        const text = interaction.output_text?.trim();
        if (!text) throw new Error("Gemini interaction did not return output_text");
        const payload = parseValidatedProposal(text, input.idempotencyKey);
        return {
          payload,
          engineUsed: EngineUsed.GEMINI,
          model,
          latencyMs: Date.now() - startedAt,
          usage: extractInteractionUsage(interaction),
        };
      } catch (error) {
        const msg = error instanceof Error ? error.message : "";
        if (/not found|unsupported|404/i.test(msg)) {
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
          continue;
        }
        console.warn("Gemini proposal generation fell back to deterministic mode", {
          model,
          reason: formatAiErrorReason(error),
          requestId: input.requestId,
        });
        return buildFallbackDraft(input, startedAt);
      }
    }
    return buildFallbackDraft(input, startedAt);
  }

  async summarizeThreadWithUsage(
    messages: ThreadMessageInput[],
  ): Promise<SummarizeThreadResult> {
    if (messages.length === 0) return { text: buildFallbackSummary(messages) };
    const candidates = await this.resolveCandidates();
    const model = candidates[0];
    if (!model) return { text: buildFallbackSummary(messages) };

    try {
      const ai = createClient(this.apiKey);
      const interaction = await ai.interactions.create({
        model,
        input: formatThreadTranscript(messages),
        system_instruction: SYSTEM_SUMMARY_INSTRUCTION,
        store: false,
      });
      const text = interaction.output_text?.trim();
      if (!text) return { text: buildFallbackSummary(messages) };
      return { text, usage: extractInteractionUsage(interaction) };
    } catch {
      return { text: buildFallbackSummary(messages) };
    }
  }

  async summarizeThread(messages: ThreadMessageInput[]): Promise<string> {
    const result = await this.summarizeThreadWithUsage(messages);
    return result.text;
  }

  async *summarizeThreadStream(
    messages: ThreadMessageInput[],
  ): AsyncGenerator<StreamChunk> {
    if (messages.length === 0) {
      yield { delta: buildFallbackSummary(messages), done: true };
      return;
    }
    const candidates = await this.resolveCandidates();
    const model = candidates[0];
    if (!model) {
      yield { delta: buildFallbackSummary(messages), done: true, model: "deterministic-v1" };
      return;
    }

    try {
      const ai = createClient(this.apiKey);
      const stream = await ai.interactions.create({
        model,
        input: formatThreadTranscript(messages),
        system_instruction: SYSTEM_SUMMARY_INSTRUCTION,
        store: false,
        stream: true,
      });

      let emitted = false;
      let usage: AiTokenUsage | undefined;
      for await (const event of stream) {
        if (
          event.event_type === "step.delta" &&
          event.delta?.type === "text" &&
          typeof event.delta.text === "string" &&
          event.delta.text.length > 0
        ) {
          emitted = true;
          yield { delta: event.delta.text, model };
        } else if (event.event_type === "interaction.completed") {
          usage = extractInteractionUsage(event.interaction);
        }
      }
      if (!emitted) {
        yield { delta: buildFallbackSummary(messages), done: true, model };
      } else {
        yield { delta: "", done: true, usage, model };
      }
    } catch {
      yield { delta: buildFallbackSummary(messages), done: true, model };
    }
  }

  async testConnection(): Promise<ConnectionTestResult> {
    const startedAt = Date.now();
    try {
      const models = await discoverGeminiModels(this.apiKey, undefined, true);
      const latencyMs = Date.now() - startedAt;
      if (models.length === 0 && !this.preferredModel) {
        return {
          ok: false,
          latencyMs,
          error: "No supported Gemini models returned for this API key",
        };
      }
      return { ok: true, latencyMs };
    } catch (error) {
      return {
        ok: false,
        latencyMs: Date.now() - startedAt,
        error: safeErrorMessage(error, this.apiKey),
      };
    }
  }
}
