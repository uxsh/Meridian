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
  normalizeBaseUrl,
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

const DEFAULT_OPENAI_BASE_URL = "https://api.openai.com";
const GENERATION_TIMEOUT_MS = 12_000;
const TEST_TIMEOUT_MS = 5_000;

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

export class OpenAiProvider implements AiProvider {
  readonly providerType = AiProviderType.OPENAI;
  readonly modelName: string;
  private readonly apiKey: string;
  private readonly baseUrl: string;

  constructor(options: { apiKey: string; model?: string | null; baseUrl?: string | null }) {
    this.apiKey = options.apiKey;
    this.modelName = options.model?.trim() || DEFAULT_PROVIDER_MODELS[AiProviderType.OPENAI];
    this.baseUrl = normalizeBaseUrl(options.baseUrl ?? "", DEFAULT_OPENAI_BASE_URL);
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
          authorization: `Bearer ${this.apiKey}`,
        },
        signal: controller.signal,
        body: JSON.stringify({
          model: this.modelName,
          temperature: 0.1,
          response_format: { type: "json_object" },
          messages: [
            { role: "system", content: SYSTEM_PROPOSAL_INSTRUCTION },
            { role: "user", content: buildProposalUserPrompt(input) },
          ],
        }),
      });
      if (!response.ok) {
        if (response.status !== 429) {
          console.warn("OpenAI proposal generation returned a non-success status", {
            model: this.modelName,
            status: response.status,
            requestId: input.requestId,
          });
        }
        return buildFallbackDraft(input, startedAt);
      }
      const body: unknown = await response.json();
      const text = extractOpenAiContent(body);
      if (!text) throw new Error("OpenAI response did not contain proposal JSON");
      const payload = parseValidatedProposal(text, input.idempotencyKey);
      return {
        payload,
        engineUsed: EngineUsed.OPENAI,
        model: this.modelName,
        latencyMs: Date.now() - startedAt,
        usage: extractOpenAiUsage(body),
      };
    } catch (error) {
      if (!(error instanceof Error && error.name === "AbortError")) {
        console.warn("OpenAI proposal generation fell back to deterministic mode", {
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
          authorization: `Bearer ${this.apiKey}`,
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
    if (messages.length === 0) {
      yield { delta: buildFallbackSummary(messages), done: true, model: this.modelName };
      return;
    }
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), GENERATION_TIMEOUT_MS);
    try {
      const response = await fetch(`${this.baseUrl}/v1/chat/completions`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          authorization: `Bearer ${this.apiKey}`,
        },
        signal: controller.signal,
        body: JSON.stringify({
          model: this.modelName,
          temperature: 0.2,
          stream: true,
          messages: [
            { role: "system", content: SYSTEM_SUMMARY_INSTRUCTION },
            { role: "user", content: formatThreadTranscript(messages) },
          ],
        }),
      });
      if (!response.ok || !response.body) {
        const res = await this.summarizeThreadWithUsage(messages);
        yield { delta: res.text, done: true, usage: res.usage, model: this.modelName };
        return;
      }

      const contentType = response.headers.get("content-type") ?? "";
      if (!contentType.includes("text/event-stream")) {
        const body: unknown = await response.json();
        const text = extractOpenAiContent(body)?.trim() || buildFallbackSummary(messages);
        yield { delta: text, done: true, usage: extractOpenAiUsage(body), model: this.modelName };
        return;
      }

      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";
      let emitted = false;
      let usage: AiTokenUsage | undefined;

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split("\n");
        buffer = lines.pop() ?? "";
        for (const line of lines) {
          const trimmed = line.trim();
          if (!trimmed.startsWith("data:")) continue;
          const payloadStr = trimmed.slice(5).trim();
          if (payloadStr === "[DONE]") continue;
          try {
            const parsed: unknown = JSON.parse(payloadStr);
            const u = extractOpenAiUsage(parsed);
            if (u) usage = u;
            if (
              isRecord(parsed) &&
              Array.isArray(parsed.choices) &&
              isRecord(parsed.choices[0]) &&
              isRecord(parsed.choices[0].delta) &&
              typeof parsed.choices[0].delta.content === "string"
            ) {
              const delta = parsed.choices[0].delta.content;
              if (delta) {
                emitted = true;
                yield { delta, model: this.modelName };
              }
            }
          } catch {
            // Ignore malformed SSE chunks.
          }
        }
      }
      if (!emitted) {
        yield { delta: buildFallbackSummary(messages), done: true, model: this.modelName };
      } else {
        yield { delta: "", done: true, usage, model: this.modelName };
      }
    } catch {
      yield { delta: buildFallbackSummary(messages), done: true, model: this.modelName };
    } finally {
      clearTimeout(timeout);
    }
  }

  async testConnection(): Promise<ConnectionTestResult> {
    const startedAt = Date.now();
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), TEST_TIMEOUT_MS);
    try {
      const response = await fetch(`${this.baseUrl}/v1/models`, {
        headers: { authorization: `Bearer ${this.apiKey}` },
        signal: controller.signal,
      });
      const latencyMs = Date.now() - startedAt;
      if (!response.ok) {
        return {
          ok: false,
          latencyMs,
          error: `OpenAI returned HTTP ${response.status}`,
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
