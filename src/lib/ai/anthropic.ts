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

const ANTHROPIC_API_URL = "https://api.anthropic.com/v1/messages";
const ANTHROPIC_VERSION = "2023-06-01";
const GENERATION_TIMEOUT_MS = 12_000;
const TEST_TIMEOUT_MS = 6_000;

function extractAnthropicText(value: unknown): string | null {
  if (!isRecord(value) || !Array.isArray(value.content)) return null;
  const block = value.content.find(
    (entry): entry is { type: string; text: string } =>
      isRecord(entry) && entry.type === "text" && typeof entry.text === "string",
  );
  return block?.text ?? null;
}

function extractAnthropicUsage(value: unknown): AiTokenUsage | undefined {
  if (!isRecord(value) || !isRecord(value.usage)) return undefined;
  const promptTokens =
    typeof value.usage.input_tokens === "number"
      ? value.usage.input_tokens
      : undefined;
  const completionTokens =
    typeof value.usage.output_tokens === "number"
      ? value.usage.output_tokens
      : undefined;
  if (promptTokens === undefined && completionTokens === undefined) {
    return undefined;
  }
  return {
    promptTokens,
    completionTokens,
    totalTokens: (promptTokens ?? 0) + (completionTokens ?? 0),
  };
}

export class AnthropicProvider implements AiProvider {
  readonly providerType = AiProviderType.ANTHROPIC;
  readonly modelName: string;
  private readonly apiKey: string;

  constructor(options: { apiKey: string; model?: string | null }) {
    this.apiKey = options.apiKey;
    this.modelName =
      options.model?.trim() || DEFAULT_PROVIDER_MODELS[AiProviderType.ANTHROPIC];
  }

  async generateProposal(input: GenerateProposalInput): Promise<ProposalDraft> {
    const startedAt = Date.now();
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), GENERATION_TIMEOUT_MS);
    try {
      const response = await fetch(ANTHROPIC_API_URL, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-api-key": this.apiKey,
          "anthropic-version": ANTHROPIC_VERSION,
        },
        signal: controller.signal,
        body: JSON.stringify({
          model: this.modelName,
          max_tokens: 1024,
          system: `${SYSTEM_PROPOSAL_INSTRUCTION} Respond with raw JSON only.`,
          messages: [{ role: "user", content: buildProposalUserPrompt(input) }],
        }),
      });
      if (!response.ok) {
        if (response.status !== 429) {
          console.warn("Anthropic proposal generation returned a non-success status", {
            model: this.modelName,
            status: response.status,
            requestId: input.requestId,
          });
        }
        return buildFallbackDraft(input, startedAt);
      }
      const body: unknown = await response.json();
      const text = extractAnthropicText(body);
      if (!text) throw new Error("Anthropic response did not contain proposal JSON");
      const payload = parseValidatedProposal(text, input.idempotencyKey);
      return {
        payload,
        engineUsed: EngineUsed.ANTHROPIC,
        model: this.modelName,
        latencyMs: Date.now() - startedAt,
        usage: extractAnthropicUsage(body),
      };
    } catch (error) {
      if (!(error instanceof Error && error.name === "AbortError")) {
        console.warn("Anthropic proposal generation fell back to deterministic mode", {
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
      const response = await fetch(ANTHROPIC_API_URL, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-api-key": this.apiKey,
          "anthropic-version": ANTHROPIC_VERSION,
        },
        signal: controller.signal,
        body: JSON.stringify({
          model: this.modelName,
          max_tokens: 512,
          system: SYSTEM_SUMMARY_INSTRUCTION,
          messages: [{ role: "user", content: formatThreadTranscript(messages) }],
        }),
      });
      if (!response.ok) return { text: buildFallbackSummary(messages) };
      const body: unknown = await response.json();
      const text = extractAnthropicText(body)?.trim();
      if (!text) return { text: buildFallbackSummary(messages) };
      return { text, usage: extractAnthropicUsage(body) };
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
      const response = await fetch(ANTHROPIC_API_URL, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-api-key": this.apiKey,
          "anthropic-version": ANTHROPIC_VERSION,
        },
        signal: controller.signal,
        body: JSON.stringify({
          model: this.modelName,
          max_tokens: 512,
          stream: true,
          system: SYSTEM_SUMMARY_INSTRUCTION,
          messages: [{ role: "user", content: formatThreadTranscript(messages) }],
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
        const text = extractAnthropicText(body)?.trim() || buildFallbackSummary(messages);
        yield { delta: text, done: true, usage: extractAnthropicUsage(body), model: this.modelName };
        return;
      }

      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";
      let emitted = false;
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split("\n");
        buffer = lines.pop() ?? "";
        for (const line of lines) {
          const trimmed = line.trim();
          if (!trimmed.startsWith("data:")) continue;
          try {
            const parsed: unknown = JSON.parse(trimmed.slice(5).trim());
            if (
              isRecord(parsed) &&
              parsed.type === "content_block_delta" &&
              isRecord(parsed.delta) &&
              typeof parsed.delta.text === "string"
            ) {
              emitted = true;
              yield { delta: parsed.delta.text, model: this.modelName };
            }
          } catch {
            // Ignore malformed SSE lines.
          }
        }
      }
      yield {
        delta: emitted ? "" : buildFallbackSummary(messages),
        done: true,
        model: this.modelName,
      };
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
      const response = await fetch(ANTHROPIC_API_URL, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-api-key": this.apiKey,
          "anthropic-version": ANTHROPIC_VERSION,
        },
        signal: controller.signal,
        body: JSON.stringify({
          model: this.modelName,
          max_tokens: 1,
          messages: [{ role: "user", content: "ping" }],
        }),
      });
      const latencyMs = Date.now() - startedAt;
      if (!response.ok) {
        return {
          ok: false,
          latencyMs,
          error: `Anthropic returned HTTP ${response.status}`,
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
