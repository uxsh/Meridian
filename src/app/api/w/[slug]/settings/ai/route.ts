import { AiProviderType, WorkspaceRole } from "@prisma/client";
import { apiHandler } from "@/lib/api";
import { inspectEmbeddingCapability } from "@/lib/ai/embeddings";
import { isLocalOllamaDisabled } from "@/lib/ai/types";
import { decryptSecret, encryptSecret, hasConfiguredSecret } from "@/lib/crypto";
import { isDemoMode } from "@/lib/demo-mode";
import { HttpError } from "@/lib/errors";
import { prisma } from "@/lib/prisma";
import { enqueue } from "@/lib/queue";
import { requireRole } from "@/lib/tenant";
import { aiConfigUpdateSchema } from "@/lib/validation";

type RouteContext = { params: Promise<{ slug: string }> };

function serializeConfig(
  config: {
    provider: AiProviderType;
    model: string;
    baseUrl: string | null;
    encryptedApiKey: string;
    iv: string;
    authTag: string;
    keyVersion: number;
    isActive: boolean;
    embeddingProvider: AiProviderType | null;
    embeddingModel: string | null;
    embeddingDims: number | null;
    embeddingCompatibility: string;
    embeddingWarning: string | null;
    dailyTokenBudget: number | null;
    monthlyTokenBudget: number | null;
    enforceBudget: boolean;
    updatedAt: Date;
  } | null,
) {
  if (!config) {
    return {
      configured: false,
      provider: AiProviderType.GEMINI,
      model: "",
      baseUrl: null,
      isActive: false,
      maskedKey: null,
      keyVersion: 1,
      embeddingProvider: null,
      embeddingModel: null,
      embeddingDims: null,
      embeddingCompatibility: "lexical_fallback",
      embeddingWarning:
        "Keyword search is active. Connect a search model to enable smart semantic search.",
      dailyTokenBudget: null,
      monthlyTokenBudget: null,
      enforceBudget: false,
      updatedAt: null,
    };
  }
  const hasKey = hasConfiguredSecret(config);
  return {
    configured: true,
    provider: config.provider,
    model: config.model,
    baseUrl: config.baseUrl,
    isActive: config.isActive,
    maskedKey:
      config.provider === AiProviderType.OLLAMA ||
      config.provider === AiProviderType.POLLINATIONS
        ? "No key required"
        : hasKey
          ? "Configured ••••"
          : null,
    keyVersion: config.keyVersion,
    embeddingProvider: config.embeddingProvider,
    embeddingModel: config.embeddingModel,
    embeddingDims: config.embeddingDims,
    embeddingCompatibility: config.embeddingCompatibility,
    embeddingWarning: config.embeddingWarning,
    dailyTokenBudget: config.dailyTokenBudget,
    monthlyTokenBudget: config.monthlyTokenBudget,
    enforceBudget: config.enforceBudget,
    updatedAt: config.updatedAt.toISOString(),
  };
}

export async function GET(request: Request, context: RouteContext) {
  return apiHandler(request, async () => {
    const { slug } = await context.params;
    const { workspace } = await requireRole(slug, [WorkspaceRole.ADMIN]);
    const [config, recentUsage, usageTotals] = await Promise.all([
      prisma.workspaceAiConfig.findUnique({
        where: { workspaceId: workspace.id },
      }),
      prisma.aiUsageLog.findMany({
        where: { workspaceId: workspace.id },
        orderBy: { createdAt: "desc" },
        take: 15,
      }),
      prisma.aiUsageLog.aggregate({
        where: { workspaceId: workspace.id },
        _count: { id: true },
        _sum: { tokensEstimate: true },
      }),
    ]);

    return Response.json({
      config: serializeConfig(config),
      usage: {
        totalRequests: usageTotals._count.id,
        totalTokensEstimate: usageTotals._sum.tokensEstimate ?? 0,
        recent: recentUsage,
      },
    });
  });
}

export async function PUT(request: Request, context: RouteContext) {
  return apiHandler(request, async (requestId) => {
    const { slug } = await context.params;
    const { user, workspace } = await requireRole(slug, [WorkspaceRole.ADMIN]);
    if (isDemoMode()) {
      throw new HttpError(
        403,
        "API keys cannot be saved in demo mode. Self-host with Docker to connect a provider.",
      );
    }
    const body: unknown = await request.json();
    const input = aiConfigUpdateSchema.parse(body);

    const existing = await prisma.workspaceAiConfig.findUnique({
      where: { workspaceId: workspace.id },
    });

    const isOllama = input.provider === AiProviderType.OLLAMA;
    if (isOllama && isLocalOllamaDisabled()) {
      throw new HttpError(
        400,
        "Local Ollama is disabled in hosted serverless deployments. Choose Gemini, OpenAI, Anthropic, or Pollinations instead.",
      );
    }
    const isKeyless = isOllama || input.provider === AiProviderType.POLLINATIONS;
    const suppliedKey = input.apiKey?.trim() || "";
    const isSameProvider = existing?.provider === input.provider;
    const hadKey = hasConfiguredSecret(existing);

    let secretFields = {
      encryptedApiKey: "",
      iv: "",
      authTag: "",
      keyVersion: 1,
    };
    let keyChanged = false;
    let plaintextKeyForCheck = "";

    if (!isKeyless) {
      if (suppliedKey) {
        try {
          secretFields = encryptSecret(suppliedKey);
          plaintextKeyForCheck = suppliedKey;
          keyChanged = true;
        } catch {
          throw new HttpError(
            500,
            "ENCRYPTION_KEY is missing or invalid; configure a 32-byte key on the server before saving API keys",
          );
        }
      } else if (existing && isSameProvider && hadKey) {
        secretFields = {
          encryptedApiKey: existing.encryptedApiKey,
          iv: existing.iv,
          authTag: existing.authTag,
          keyVersion: existing.keyVersion,
        };
        try {
          plaintextKeyForCheck = decryptSecret({
            encryptedApiKey: existing.encryptedApiKey,
            iv: existing.iv,
            authTag: existing.authTag,
            keyVersion: existing.keyVersion,
          });
        } catch {
          plaintextKeyForCheck = "";
        }
      } else {
        throw new HttpError(
          400,
          `An API key is required for ${input.provider}`,
        );
      }
    }

    const baseUrl = isOllama
      ? input.baseUrl?.trim() || "http://localhost:11434"
      : input.baseUrl?.trim() || null;
    const isActive = input.isActive ?? true;

    const embeddingProvider = input.embeddingProvider ?? null;
    const embeddingModel = input.embeddingModel?.trim() || null;
    const capability = await inspectEmbeddingCapability({
      provider: embeddingProvider,
      model: embeddingModel,
      apiKey:
        embeddingProvider === input.provider || !embeddingProvider
          ? plaintextKeyForCheck
          : null,
      baseUrl,
    });

    const embeddingChanged =
      (existing?.embeddingProvider ?? null) !== (capability.provider ?? null) ||
      (existing?.embeddingModel ?? null) !== (capability.model ?? null);

    const action = !existing
      ? "AI_KEY_CONFIGURED"
      : keyChanged || (isKeyless && hadKey)
        ? "AI_KEY_ROTATED"
        : "AI_CONFIG_UPDATED";

    const saved = await prisma.$transaction(async (tx) => {
      const config = await tx.workspaceAiConfig.upsert({
        where: { workspaceId: workspace.id },
        create: {
          workspaceId: workspace.id,
          provider: input.provider,
          model: input.model,
          baseUrl,
          encryptedApiKey: secretFields.encryptedApiKey,
          iv: secretFields.iv,
          authTag: secretFields.authTag,
          keyVersion: secretFields.keyVersion,
          isActive,
          embeddingProvider: capability.provider,
          embeddingModel: capability.model,
          embeddingDims: capability.compatible ? 768 : null,
          embeddingCompatibility: capability.compatibility,
          embeddingWarning: capability.warning,
          dailyTokenBudget: input.dailyTokenBudget ?? null,
          monthlyTokenBudget: input.monthlyTokenBudget ?? null,
          enforceBudget: input.enforceBudget ?? false,
          updatedById: user.id,
        },
        update: {
          provider: input.provider,
          model: input.model,
          baseUrl,
          encryptedApiKey: secretFields.encryptedApiKey,
          iv: secretFields.iv,
          authTag: secretFields.authTag,
          keyVersion: secretFields.keyVersion,
          isActive,
          embeddingProvider: capability.provider,
          embeddingModel: capability.model,
          embeddingDims: capability.compatible ? 768 : null,
          embeddingCompatibility: capability.compatibility,
          embeddingWarning: capability.warning,
          dailyTokenBudget: input.dailyTokenBudget ?? null,
          monthlyTokenBudget: input.monthlyTokenBudget ?? null,
          enforceBudget: input.enforceBudget ?? false,
          updatedById: user.id,
        },
      });

      await tx.auditEvent.create({
        data: {
          workspaceId: workspace.id,
          actorType: "USER",
          actorId: user.id,
          requestId,
          action,
          beforeJson: existing
            ? {
                provider: existing.provider,
                model: existing.model,
                baseUrl: existing.baseUrl,
                isActive: existing.isActive,
                keyConfigured: hadKey,
                embeddingProvider: existing.embeddingProvider,
                embeddingModel: existing.embeddingModel,
              }
            : undefined,
          afterJson: {
            provider: config.provider,
            model: config.model,
            baseUrl: config.baseUrl,
            isActive: config.isActive,
            keyConfigured: hasConfiguredSecret(config),
            embeddingProvider: config.embeddingProvider,
            embeddingModel: config.embeddingModel,
            embeddingCompatibility: config.embeddingCompatibility,
          },
        },
      });

      return config;
    });

    if (embeddingChanged) {
      await enqueue({
        workspaceId: workspace.id,
        jobType: "REINDEX_WORKSPACE_EMBEDDINGS",
        payload: {},
        requestId,
      });
    }

    return Response.json({ config: serializeConfig(saved) });
  });
}

export async function DELETE(request: Request, context: RouteContext) {
  return apiHandler(request, async (requestId) => {
    const { slug } = await context.params;
    const { user, workspace } = await requireRole(slug, [WorkspaceRole.ADMIN]);
    if (isDemoMode()) {
      throw new HttpError(
        403,
        "API keys cannot be changed in demo mode. Self-host with Docker to connect a provider.",
      );
    }

    const existing = await prisma.workspaceAiConfig.findUnique({
      where: { workspaceId: workspace.id },
    });
    if (!existing) {
      return Response.json({ config: serializeConfig(null) });
    }

    await prisma.$transaction(async (tx) => {
      await tx.workspaceAiConfig.delete({
        where: { workspaceId: workspace.id },
      });
      await tx.auditEvent.create({
        data: {
          workspaceId: workspace.id,
          actorType: "USER",
          actorId: user.id,
          requestId,
          action: "AI_KEY_DELETED",
          beforeJson: {
            provider: existing.provider,
            model: existing.model,
            baseUrl: existing.baseUrl,
            isActive: existing.isActive,
            keyConfigured: hasConfiguredSecret(existing),
          },
          afterJson: { configured: false },
        },
      });
    });

    return Response.json({ config: serializeConfig(null) });
  });
}
