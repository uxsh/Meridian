import { AiProviderType, EngineUsed } from "@prisma/client";
import { AnthropicProvider } from "@/lib/ai/anthropic";
import { FallbackProvider } from "@/lib/ai/fallback";
import { GeminiProvider, clearGeminiModelCache } from "@/lib/ai/gemini";
import { OllamaProvider } from "@/lib/ai/ollama";
import { OpenAiProvider } from "@/lib/ai/openai";
import {
  DEFAULT_OLLAMA_BASE_URL,
  DEFAULT_PROVIDER_MODELS,
  estimateTokens,
  proposalSchema,
  type AiProvider,
  type AiTokenUsage,
  type ConnectionTestResult,
  type GenerateProposalInput,
  type ProposalContextCitation,
  type ProposalDraft,
  type ProposalPayload,
  type SummarizeThreadResult,
  type ThreadMessageInput,
} from "@/lib/ai/types";
import { decryptSecret, hasConfiguredSecret } from "@/lib/crypto";
import { prisma } from "@/lib/prisma";

export {
  AnthropicProvider,
  DEFAULT_OLLAMA_BASE_URL,
  DEFAULT_PROVIDER_MODELS,
  FallbackProvider,
  GeminiProvider,
  OllamaProvider,
  OpenAiProvider,
  clearGeminiModelCache,
  estimateTokens,
  proposalSchema,
  type AiProvider,
  type AiTokenUsage,
  type ConnectionTestResult,
  type GenerateProposalInput,
  type ProposalContextCitation,
  type ProposalDraft,
  type ProposalPayload,
  type SummarizeThreadResult,
  type ThreadMessageInput,
};

export type CreateAiProviderInput = {
  provider: AiProviderType;
  model?: string | null;
  apiKey?: string | null;
  baseUrl?: string | null;
};

export function createAiProvider(config: CreateAiProviderInput): AiProvider {
  switch (config.provider) {
    case AiProviderType.OLLAMA:
      return new OllamaProvider({
        model: config.model,
        baseUrl: config.baseUrl,
      });
    case AiProviderType.GEMINI:
      if (!config.apiKey?.trim()) return new FallbackProvider();
      return new GeminiProvider({
        apiKey: config.apiKey.trim(),
        model: config.model,
      });
    case AiProviderType.OPENAI:
      if (!config.apiKey?.trim()) return new FallbackProvider();
      return new OpenAiProvider({
        apiKey: config.apiKey.trim(),
        model: config.model,
        baseUrl: config.baseUrl,
      });
    case AiProviderType.ANTHROPIC:
      if (!config.apiKey?.trim()) return new FallbackProvider();
      return new AnthropicProvider({
        apiKey: config.apiKey.trim(),
        model: config.model,
      });
  }
}

export function engineUsedToProviderType(
  engineUsed: EngineUsed,
): AiProviderType | null {
  switch (engineUsed) {
    case EngineUsed.GEMINI:
      return AiProviderType.GEMINI;
    case EngineUsed.OPENAI:
      return AiProviderType.OPENAI;
    case EngineUsed.ANTHROPIC:
      return AiProviderType.ANTHROPIC;
    case EngineUsed.OLLAMA:
      return AiProviderType.OLLAMA;
    case EngineUsed.FALLBACK:
      return null;
  }
}

export async function recordAiUsage(input: {
  workspaceId: string;
  provider: AiProviderType;
  model: string;
  action: string;
  tokensEstimate: number;
  isEstimated?: boolean;
}): Promise<void> {
  try {
    await prisma.aiUsageLog.create({
      data: {
        workspaceId: input.workspaceId,
        provider: input.provider,
        model: input.model.slice(0, 120),
        action: input.action.slice(0, 64),
        tokensEstimate: Math.max(0, Math.round(input.tokensEstimate)),
        isEstimated: input.isEstimated ?? true,
      },
    });
  } catch (error) {
    console.warn("Unable to record AI usage log", {
      workspaceId: input.workspaceId,
      action: input.action,
      reason: error instanceof Error ? error.name : "unknown error",
    });
  }
}

/**
 * Resolves the active AI provider for a workspace by decrypting its BYOK config in memory.
 * Falls back to legacy GEMINI_API_KEY (if present) and then deterministic FallbackProvider.
 */
export async function getWorkspaceAiProvider(
  workspaceId: string,
): Promise<AiProvider> {
  const config = await prisma.workspaceAiConfig.findUnique({
    where: { workspaceId },
  });

  if (config?.isActive) {
    if (config.provider === AiProviderType.OLLAMA) {
      return createAiProvider({
        provider: config.provider,
        model: config.model,
        baseUrl: config.baseUrl,
      });
    }

    if (hasConfiguredSecret(config)) {
      try {
        const apiKey = decryptSecret({
          encryptedApiKey: config.encryptedApiKey,
          iv: config.iv,
          authTag: config.authTag,
        });
        return createAiProvider({
          provider: config.provider,
          model: config.model,
          apiKey,
          baseUrl: config.baseUrl,
        });
      } catch (error) {
        console.warn("Failed to decrypt workspace AI key; using fallback provider", {
          workspaceId,
          provider: config.provider,
          reason: error instanceof Error ? error.name : "unknown error",
        });
        return new FallbackProvider();
      }
    }
  }

  const legacyGeminiKey = process.env.GEMINI_API_KEY?.trim();
  if (legacyGeminiKey) {
    return new GeminiProvider({
      apiKey: legacyGeminiKey,
      model: process.env.GEMINI_MODEL,
    });
  }

  return new FallbackProvider();
}
