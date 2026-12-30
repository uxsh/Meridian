import { AiProviderType, EngineUsed } from "@prisma/client";
import { AnthropicProvider } from "@/lib/ai/anthropic";
import {
  inspectEmbeddingCapability,
  resolveEmbeddingConfig,
  type EmbeddingCapabilityResult,
  type EmbeddingConfigInput,
} from "@/lib/ai/embeddings";
import { FallbackProvider } from "@/lib/ai/fallback";
import { GeminiProvider, clearGeminiModelCache } from "@/lib/ai/gemini";
import { OllamaProvider } from "@/lib/ai/ollama";
import { OpenAiProvider } from "@/lib/ai/openai";
import {
  DEFAULT_POLLINATIONS_BASE_URL,
  PollinationsProvider,
} from "@/lib/ai/pollinations";
import {
  DEFAULT_OLLAMA_BASE_URL,
  DEFAULT_PROVIDER_MODELS,
  estimateTokens,
  isLocalOllamaDisabled,
  proposalSchema,
  resolveConfiguredModel,
  type AiProvider,
  type AiTokenUsage,
  type ConnectionTestResult,
  type GenerateProposalInput,
  type ProposalContextCitation,
  type ProposalDraft,
  type ProposalPayload,
  type StreamChunk,
  type SummarizeThreadResult,
  type ThreadMessageInput,
} from "@/lib/ai/types";
import { decryptSecret, hasConfiguredSecret } from "@/lib/crypto";
import { isDemoMode } from "@/lib/demo-mode";
import { HttpError } from "@/lib/errors";
import { prisma } from "@/lib/prisma";

export {
  AnthropicProvider,
  DEFAULT_OLLAMA_BASE_URL,
  DEFAULT_POLLINATIONS_BASE_URL,
  DEFAULT_PROVIDER_MODELS,
  FallbackProvider,
  GeminiProvider,
  OllamaProvider,
  OpenAiProvider,
  PollinationsProvider,
  clearGeminiModelCache,
  estimateTokens,
  proposalSchema,
  resolveConfiguredModel,
  type AiProvider,
  type AiTokenUsage,
  type ConnectionTestResult,
  type GenerateProposalInput,
  type ProposalContextCitation,
  type ProposalDraft,
  type ProposalPayload,
  type StreamChunk,
  type SummarizeThreadResult,
  type ThreadMessageInput,
};

export type CreateAiProviderInput = {
  provider: AiProviderType;
  model?: string | null;
  apiKey?: string | null;
  baseUrl?: string | null;
};

export function isPollinationsEnabledByDefault(): boolean {
  const flag = process.env.POLLINATIONS_ENABLED?.trim().toLowerCase();
  if (flag === "true") return true;
  if (flag === "false") return false;
  return isDemoMode() && process.env.VITEST !== "true";
}

export function createAiProvider(config: CreateAiProviderInput): AiProvider {
  const model = resolveConfiguredModel(config.provider, config.model);
  switch (config.provider) {
    case AiProviderType.OLLAMA:
      return new OllamaProvider({
        model,
        baseUrl: config.baseUrl,
      });
    case AiProviderType.POLLINATIONS:
      return new PollinationsProvider({
        model,
        baseUrl: config.baseUrl,
      });
    case AiProviderType.GEMINI:
      if (!config.apiKey?.trim()) return new FallbackProvider();
      return new GeminiProvider({
        apiKey: config.apiKey.trim(),
        model,
      });
    case AiProviderType.OPENAI:
      if (!config.apiKey?.trim()) return new FallbackProvider();
      return new OpenAiProvider({
        apiKey: config.apiKey.trim(),
        model,
        baseUrl: config.baseUrl,
      });
    case AiProviderType.ANTHROPIC:
      if (!config.apiKey?.trim()) return new FallbackProvider();
      return new AnthropicProvider({
        apiKey: config.apiKey.trim(),
        model,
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
    case EngineUsed.POLLINATIONS:
      return AiProviderType.POLLINATIONS;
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

export type WorkspaceBudgetStatus = {
  allowed: boolean;
  enforceBudget: boolean;
  dailyUsed: number;
  dailyLimit: number | null;
  monthlyUsed: number;
  monthlyLimit: number | null;
  estimatedRequestTokens: number;
};

/**
 * Enforces workspace daily & monthly token budgets BEFORE invoking an external AI provider.
 */
export async function checkWorkspaceAiBudget(
  workspaceId: string,
  estimatedRequestTokens: number,
  options?: { throwOnExceeded?: boolean },
): Promise<WorkspaceBudgetStatus> {
  const config = await prisma.workspaceAiConfig.findUnique({
    where: { workspaceId },
    select: {
      dailyTokenBudget: true,
      monthlyTokenBudget: true,
      enforceBudget: true,
    },
  });

  const now = new Date();
  const dayStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  const monthStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));

  const [dailyAgg, monthlyAgg] = await Promise.all([
    prisma.aiUsageLog.aggregate({
      where: { workspaceId, createdAt: { gte: dayStart } },
      _sum: { tokensEstimate: true },
    }),
    prisma.aiUsageLog.aggregate({
      where: { workspaceId, createdAt: { gte: monthStart } },
      _sum: { tokensEstimate: true },
    }),
  ]);

  const dailyUsed = dailyAgg._sum.tokensEstimate ?? 0;
  const monthlyUsed = monthlyAgg._sum.tokensEstimate ?? 0;
  const dailyLimit = config?.dailyTokenBudget ?? null;
  const monthlyLimit = config?.monthlyTokenBudget ?? null;
  const enforceBudget = Boolean(config?.enforceBudget);

  const dailyExceeded =
    dailyLimit !== null && dailyUsed + estimatedRequestTokens > dailyLimit;
  const monthlyExceeded =
    monthlyLimit !== null && monthlyUsed + estimatedRequestTokens > monthlyLimit;
  const allowed = !enforceBudget || (!dailyExceeded && !monthlyExceeded);

  if (!allowed && (options?.throwOnExceeded ?? true)) {
    throw new HttpError(
      429,
      dailyExceeded
        ? `Workspace daily AI token budget exceeded (${dailyUsed}/${dailyLimit} tokens used)`
        : `Workspace monthly AI token budget exceeded (${monthlyUsed}/${monthlyLimit} tokens used)`,
    );
  }

  return {
    allowed,
    enforceBudget,
    dailyUsed,
    dailyLimit,
    monthlyUsed,
    monthlyLimit,
    estimatedRequestTokens,
  };
}

/**
 * Resolves the workspace embedding configuration + capability check in memory without exposing secrets.
 */
export async function getWorkspaceEmbeddingConfig(
  workspaceId: string,
): Promise<{
  config: EmbeddingConfigInput;
  capability: EmbeddingCapabilityResult;
}> {
  const row = await prisma.workspaceAiConfig.findUnique({
    where: { workspaceId },
  });

  if (row?.isActive && row.embeddingProvider && row.embeddingModel) {
    let apiKey: string | null = null;
    if (
      hasConfiguredSecret(row) &&
      (row.embeddingProvider === row.provider ||
        row.embeddingProvider === AiProviderType.GEMINI ||
        row.embeddingProvider === AiProviderType.OPENAI)
    ) {
      try {
        apiKey = decryptSecret({
          encryptedApiKey: row.encryptedApiKey,
          iv: row.iv,
          authTag: row.authTag,
          keyVersion: row.keyVersion,
        });
      } catch {
        apiKey = null;
      }
    }
    const config: EmbeddingConfigInput = {
      provider: row.embeddingProvider,
      model: row.embeddingModel,
      apiKey,
      baseUrl: row.baseUrl,
    };
    const capability = await inspectEmbeddingCapability(config);
    return { config, capability };
  }

  const envConfig = resolveEmbeddingConfig(null);
  const capability = await inspectEmbeddingCapability(envConfig);
  return { config: envConfig, capability };
}

/**
 * Resolves the active AI provider for a workspace by decrypting its BYOK config in memory.
 */
export async function getWorkspaceAiProvider(
  workspaceId: string,
): Promise<AiProvider> {
  const config = await prisma.workspaceAiConfig.findUnique({
    where: { workspaceId },
  });

  if (config?.isActive) {
    if (config.provider === AiProviderType.OLLAMA && isLocalOllamaDisabled()) {
      console.warn("Local Ollama provider is disabled in hosted serverless; using fallback", {
        workspaceId,
      });
      return new FallbackProvider();
    }
    if (
      config.provider === AiProviderType.OLLAMA ||
      config.provider === AiProviderType.POLLINATIONS
    ) {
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
          keyVersion: config.keyVersion,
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

  const explicitPollinations =
    process.env.POLLINATIONS_ENABLED?.trim().toLowerCase() === "true";
  if (explicitPollinations) {
    return new PollinationsProvider({
      model: process.env.POLLINATIONS_MODEL,
    });
  }

  const legacyGeminiKey = process.env.GEMINI_API_KEY?.trim();
  if (legacyGeminiKey) {
    return new GeminiProvider({
      apiKey: legacyGeminiKey,
      model: process.env.GEMINI_MODEL,
    });
  }

  if (isPollinationsEnabledByDefault()) {
    return new PollinationsProvider({
      model: process.env.POLLINATIONS_MODEL,
    });
  }

  return new FallbackProvider();
}
