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
  type ConnectionTestResult,
  type GenerateProposalInput,
  type ProposalDraft,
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
          messages: [
            { role: "user", content: buildProposalUserPrompt(input) },
          ],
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

  async summarizeThread(messages: ThreadMessageInput[]): Promise<string> {
    if (messages.length === 0) return buildFallbackSummary(messages);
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
          messages: [
            { role: "user", content: formatThreadTranscript(messages) },
          ],
        }),
      });
      if (!response.ok) return buildFallbackSummary(messages);
      const body: unknown = await response.json();
      const text = extractAnthropicText(body)?.trim();
      return text || buildFallbackSummary(messages);
    } catch {
      return buildFallbackSummary(messages);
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
