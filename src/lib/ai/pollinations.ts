import { AiProviderType, EngineUsed } from "@prisma/client";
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
  type StreamChunk,
  type SummarizeThreadResult,
  type ThreadMessageInput,
} from "@/lib/ai/types";

export const DEFAULT_POLLINATIONS_BASE_URL = "https://text.pollinations.ai";
const GENERATION_TIMEOUT_MS = 18_000;
const TEST_TIMEOUT_MS = 6_000;

function extractOpenAiContent(value: unknown): string | null {
  if (!isRecord(value) || !Array.isArray(value.choices) || value.choices.length === 0) {
    return null;
  }
  const first: unknown = value.choices[0];
  if (!isRecord(first) || !isRecord(first.message)) return null;
  return typeof first.message.content === "string" ? first.message.content : null;
}

function extractOpenAiUsage(value: unknown): AiTokenUsage | undefined {
  if (!isRecord(value) || !isRecord(value.usage)) return undefined;
  const promptTokens =
    typeof value.usage.prompt_tokens === "number"
      ? value.usage.prompt_tokens
      : undefined;
  const completionTokens =
    typeof value.usage.completion_tokens === "number"
      ? value.usage.completion_tokens
      : undefined;
  const totalTokens =
    typeof value.usage.total_tokens === "number"
      ? value.usage.total_tokens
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

function extractJsonObject(raw: string): string {
  const trimmed = raw.trim();
  const start = trimmed.indexOf("{");
  const end = trimmed.lastIndexOf("}");
  if (start !== -1 && end > start) {
    return trimmed.slice(start, end + 1);
  }
  return trimmed;
}

function buildPollinationsProposalSystem(multiStep?: boolean): string {
  if (multiStep) {
    return `${SYSTEM_PROPOSAL_INSTRUCTION}
Output strictly ONE JSON object with no surrounding markdown or commentary. Use this exact shape for multi-step plans:
{"type":"MULTI_STEP_PLAN","title":"short plan title","summary":"1-2 sentence overview","steps":[{"id":"step-1","status":"PENDING","type":"CREATE_TASK","title":"short task title","description":"brief context"},{"id":"step-2","status":"PENDING","type":"DRAFT_DOCUMENT_SECTION","title":"Document title","sectionTitle":"Section heading","content":"Markdown body grounded in context"}],"citations":[],"rationale":"why this plan helps (or explain clearly if context is insufficient)","idempotencyKey":"<exact key from prompt>"}
Allowed step types: CREATE_TASK, DRAFT_DOCUMENT_SECTION, UPDATE_TASK_STATUS (uses statusValue, taskId, expectedVersion), ADD_DEPENDENCY (blockerTaskId, blockedTaskId), REASSIGN_OWNER (taskId, ownerId, expectedVersion), FLAG_RISK (taskId, riskState, expectedVersion).
For citations, ONLY copy exact {"documentId","chunkId","quote"} objects supplied in the prompt (omit extra keys like sectionTitle). If context does not support the request, leave citations as [] and explicitly say what is missing in rationale.`;
  }

  return `${SYSTEM_PROPOSAL_INSTRUCTION}
Output strictly ONE JSON object with no surrounding markdown or commentary. Use this exact shape for new tasks:
{"type":"CREATE_TASK","title":"short clear task title","description":"brief context","citations":[],"rationale":"why this matters (or explain clearly if context is insufficient)","idempotencyKey":"<exact key from prompt>"}
For citations, ONLY copy exact {"documentId","chunkId","quote"} objects supplied in the prompt (omit extra keys like sectionTitle), or use []. If context is insufficient or unsupported, refuse to invent details and explain why in rationale.`;
}

export class PollinationsProvider implements AiProvider {
  readonly providerType = AiProviderType.POLLINATIONS;
  readonly modelName: string;
  private readonly baseUrl: string;

  constructor(options: { model?: string | null; baseUrl?: string | null } = {}) {
    this.modelName =
      options.model?.trim() || DEFAULT_PROVIDER_MODELS[AiProviderType.POLLINATIONS];
    const candidate = options.baseUrl?.trim() || DEFAULT_POLLINATIONS_BASE_URL;
    const parsed = new URL(candidate);
    if (parsed.protocol !== "https:" || parsed.hostname !== "text.pollinations.ai") {
      throw new Error("Pollinations base URL must be https://text.pollinations.ai");
    }
    this.baseUrl = parsed.toString().replace(/\/+$/, "");
  }

  async generateProposal(input: GenerateProposalInput): Promise<ProposalDraft> {
    const startedAt = Date.now();
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), GENERATION_TIMEOUT_MS);
    try {
      const response = await fetch(`${this.baseUrl}/v1/chat/completions`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
        },
        signal: controller.signal,
        body: JSON.stringify({
          model: this.modelName,
          temperature: 0.1,
          response_format: { type: "json_object" },
          messages: [
            { role: "system", content: buildPollinationsProposalSystem(input.multiStep) },
            { role: "user", content: buildProposalUserPrompt(input) },
          ],
        }),
      });
      if (!response.ok) {
        if (response.status !== 429) {
          console.warn("Pollinations proposal generation returned a non-success status", {
            model: this.modelName,
            status: response.status,
            requestId: input.requestId,
          });
        }
        return buildFallbackDraft(input, startedAt);
      }
      const body: unknown = await response.json();
      const text = extractOpenAiContent(body);
      if (!text) throw new Error("Pollinations response did not contain proposal JSON");
      const rawJson = extractJsonObject(text);
      const payload = parseValidatedProposal(rawJson, input.idempotencyKey);

      const allowedByKey = new Map(
        (input.context ?? []).map((c) => [`${c.documentId}:${c.chunkId}`, c]),
      );
      const verifiedCitations = payload.citations
        .map((c) => allowedByKey.get(`${c.documentId}:${c.chunkId}`))
        .filter((c): c is NonNullable<typeof c> => Boolean(c))
        .map((c) => ({
          documentId: c.documentId,
          chunkId: c.chunkId,
          quote: c.quote.slice(0, 500),
        }));

      const responseModel =
        isRecord(body) && typeof body.model === "string" && body.model.trim()
          ? body.model.trim().slice(0, 120)
          : this.modelName;

      return {
        payload: {
          ...payload,
          citations: verifiedCitations,
        },
        engineUsed: EngineUsed.POLLINATIONS,
        model: responseModel,
        latencyMs: Date.now() - startedAt,
        usage: extractOpenAiUsage(body),
      };
    } catch (error) {
      if (!(error instanceof Error && error.name === "AbortError")) {
        console.warn("Pollinations proposal generation fell back to local backup", {
          model: this.modelName,
          reason: error instanceof Error ? error.name : "unknown error",
          requestId: input.requestId,
        });
      }
      return buildFallbackDraft(input, startedAt);
    } finally {
      clearTimeout(timeout);
    }
  }

  async summarizeThreadWithUsage(
    messages: ThreadMessageInput[],
  ): Promise<SummarizeThreadResult> {
    if (messages.length === 0) return { text: buildFallbackSummary(messages) };
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), GENERATION_TIMEOUT_MS);
    try {
      const response = await fetch(`${this.baseUrl}/v1/chat/completions`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
        },
        signal: controller.signal,
        body: JSON.stringify({
          model: this.modelName,
          temperature: 0.2,
          messages: [
            { role: "system", content: SYSTEM_SUMMARY_INSTRUCTION },
            { role: "user", content: formatThreadTranscript(messages) },
          ],
        }),
      });
      if (!response.ok) return { text: buildFallbackSummary(messages) };
      const body: unknown = await response.json();
      const text = extractOpenAiContent(body)?.trim();
      if (!text) return { text: buildFallbackSummary(messages) };
      return { text, usage: extractOpenAiUsage(body) };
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

  async *summarizeThreadStream(
    messages: ThreadMessageInput[],
  ): AsyncGenerator<StreamChunk> {
    const res = await this.summarizeThreadWithUsage(messages);
    const words = res.text.split(/(\s+)/);
    for (let i = 0; i < words.length; i += 4) {
      const chunk = words.slice(i, i + 4).join("");
      if (chunk) yield { delta: chunk, model: this.modelName };
    }
    yield { delta: "", done: true, usage: res.usage, model: this.modelName };
  }

  async testConnection(): Promise<ConnectionTestResult> {
    const startedAt = Date.now();
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), TEST_TIMEOUT_MS);
    try {
      const response = await fetch(`${this.baseUrl}/v1/chat/completions`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        signal: controller.signal,
        body: JSON.stringify({
          model: this.modelName,
          messages: [{ role: "user", content: "Reply with: OK" }],
        }),
      });
      const latencyMs = Date.now() - startedAt;
      if (!response.ok) {
        return {
          ok: false,
          latencyMs,
          error: `Pollinations returned HTTP ${response.status}`,
        };
      }
      return { ok: true, latencyMs };
    } catch (error) {
      return {
        ok: false,
        latencyMs: Date.now() - startedAt,
        error: safeErrorMessage(error),
      };
    } finally {
      clearTimeout(timeout);
    }
  }
}
