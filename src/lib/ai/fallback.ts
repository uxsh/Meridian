import {
  buildFallbackDraft,
  buildFallbackSummary,
  type AiProvider,
  type ConnectionTestResult,
  type GenerateProposalInput,
  type ProposalDraft,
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

  async testConnection(): Promise<ConnectionTestResult> {
    return {
      ok: true,
      latencyMs: 0,
    };
  }
}
