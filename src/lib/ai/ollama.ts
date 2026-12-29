import { AiProviderType, EngineUsed } from "@prisma/client";
import {
  DEFAULT_OLLAMA_BASE_URL,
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
  validateOllamaBaseUrl,
  type AiProvider,
  type AiTokenUsage,
  type ConnectionTestResult,
  type GenerateProposalInput,
  type ProposalDraft,
  type StreamChunk,
  type SummarizeThreadResult,
  type ThreadMessageInput,
} from "@/lib/ai/types";

const GENERATION_TIMEOUT_MS = 15_000;
const TEST_TIMEOUT_MS = 5_000;

function extractOllamaText(value: unknown): string | null {
  if (!isRecord(value)) return null;
  if (isRecord(value.message) && typeof value.message.content === "string") {
    return value.message.content;
  }
  return typeof value.response === "string" ? value.response : null;
}

function extractOllamaUsage(value: unknown): AiTokenUsage | undefined {
  if (!isRecord(value)) return undefined;
  const promptTokens =
    typeof value.prompt_eval_count === "number"
      ? value.prompt_eval_count
      : undefined;
  const completionTokens =
    typeof value.eval_count === "number" ? value.eval_count : undefined;
  if (promptTokens === undefined && completionTokens === undefined) {
    return undefined;
  }
  return {
    promptTokens,
    completionTokens,
    totalTokens: (promptTokens ?? 0) + (completionTokens ?? 0),
  };
}

export class OllamaProvider implements AiProvider {
  readonly providerType = AiProviderType.OLLAMA;
  readonly modelName: string;
  private readonly baseUrl: string;

  constructor(options: { model?: string | null; baseUrl?: string | null }) {
    this.modelName =
      options.model?.trim() || DEFAULT_PROVIDER_MODELS[AiProviderType.OLLAMA];
    const validated = validateOllamaBaseUrl(
      options.baseUrl ?? DEFAULT_OLLAMA_BASE_URL,
    );
    if (!validated.ok) {
      throw new Error(validated.error);
    }
    this.baseUrl = validated.url;
  }

  async generateProposal(input: GenerateProposalInput): Promise<ProposalDraft> {
    const startedAt = Date.now();
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), GENERATION_TIMEOUT_MS);
    try {
      const response = await fetch(`${this.baseUrl}/api/chat`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        signal: controller.signal,
        body: JSON.stringify({
          model: this.modelName,
          stream: false,
          format: "json",
          messages: [
            { role: "system", content: SYSTEM_PROPOSAL_INSTRUCTION },
            { role: "user", content: buildProposalUserPrompt(input) },
          ],
        }),
      });
      if (!response.ok) {
        console.warn("Ollama proposal generation returned a non-success status", {
          model: this.modelName,
          status: response.status,
          requestId: input.requestId,
        });
        return buildFallbackDraft(input, startedAt);
      }
      const body: unknown = await response.json();
      const text = extractOllamaText(body);
      if (!text) throw new Error("Ollama response did not contain proposal JSON");
      const payload = parseValidatedProposal(text, input.idempotencyKey);
      return {
        payload,
        engineUsed: EngineUsed.OLLAMA,
        model: this.modelName,
        latencyMs: Date.now() - startedAt,
        usage: extractOllamaUsage(body),
      };
    } catch (error) {
      if (!(error instanceof Error && error.name === "AbortError")) {
        console.warn("Ollama proposal generation fell back to deterministic mode", {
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
      const response = await fetch(`${this.baseUrl}/api/chat`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        signal: controller.signal,
        body: JSON.stringify({
          model: this.modelName,
          stream: false,
          messages: [
            { role: "system", content: SYSTEM_SUMMARY_INSTRUCTION },
            { role: "user", content: formatThreadTranscript(messages) },
          ],
        }),
      });
      if (!response.ok) return { text: buildFallbackSummary(messages) };
      const body: unknown = await response.json();
      const text = extractOllamaText(body)?.trim();
      if (!text) return { text: buildFallbackSummary(messages) };
      return { text, usage: extractOllamaUsage(body) };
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
      const response = await fetch(`${this.baseUrl}/api/chat`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        signal: controller.signal,
        body: JSON.stringify({
          model: this.modelName,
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
          if (!trimmed) continue;
          try {
            const parsed: unknown = JSON.parse(trimmed);
            const u = extractOllamaUsage(parsed);
            if (u) usage = u;
            const delta = extractOllamaText(parsed);
            if (delta) {
              emitted = true;
              yield { delta, model: this.modelName };
            }
          } catch {
            // Ignore malformed NDJSON lines.
          }
        }
      }
      yield {
        delta: emitted ? "" : buildFallbackSummary(messages),
        done: true,
        usage,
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
      const response = await fetch(`${this.baseUrl}/api/tags`, {
        signal: controller.signal,
      });
      const latencyMs = Date.now() - startedAt;
      if (!response.ok) {
        return {
          ok: false,
          latencyMs,
          error: `Ollama returned HTTP ${response.status}`,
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
