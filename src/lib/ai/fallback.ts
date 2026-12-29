import {
  buildFallbackDraft,
  buildFallbackSummary,
  type AiProvider,
  type ConnectionTestResult,
  type GenerateProposalInput,
  type ProposalDraft,
  type StreamChunk,
  type SummarizeThreadResult,
  type ThreadMessageInput,
} from "@/lib/ai/types";

export class FallbackProvider implements AiProvider {
  readonly providerType = "FALLBACK" as const;
  readonly modelName = "deterministic-v1";

  async generateProposal(input: GenerateProposalInput): Promise<ProposalDraft> {
    const startedAt = Date.now();
    return buildFallbackDraft(input, startedAt);
  }

  async summarizeThread(messages: ThreadMessageInput[]): Promise<string> {
    return buildFallbackSummary(messages);
  }

  async summarizeThreadWithUsage(
    messages: ThreadMessageInput[],
  ): Promise<SummarizeThreadResult> {
    return { text: buildFallbackSummary(messages) };
  }

  async *summarizeThreadStream(
    messages: ThreadMessageInput[],
  ): AsyncGenerator<StreamChunk> {
    const text = buildFallbackSummary(messages);
    const words = text.split(/(\s+)/);
    for (let i = 0; i < words.length; i += 4) {
      const chunk = words.slice(i, i + 4).join("");
      if (chunk) yield { delta: chunk, model: this.modelName };
    }
    yield { delta: "", done: true, model: this.modelName };
  }

  async testConnection(): Promise<ConnectionTestResult> {
    return {
      ok: true,
      latencyMs: 0,
    };
  }
}
