import { AiProviderType, WorkspaceRole } from "@prisma/client";
import { apiHandler } from "@/lib/api";
import { encryptSecret, hasConfiguredSecret } from "@/lib/crypto";
import { isDemoMode } from "@/lib/demo-mode";
import { HttpError } from "@/lib/errors";
import { prisma } from "@/lib/prisma";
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
    isActive: boolean;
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
    const isKeyless = isOllama || input.provider === AiProviderType.POLLINATIONS;
    const suppliedKey = input.apiKey?.trim() || "";
    const isSameProvider = existing?.provider === input.provider;
    const hadKey = hasConfiguredSecret(existing);

    let secretFields = {
      encryptedApiKey: "",
      iv: "",
      authTag: "",
    };
    let keyChanged = false;

    if (!isKeyless) {
      if (suppliedKey) {
        try {
          secretFields = encryptSecret(suppliedKey);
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
        };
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
          isActive,
          updatedById: user.id,
        },
        update: {
          provider: input.provider,
          model: input.model,
          baseUrl,
          encryptedApiKey: secretFields.encryptedApiKey,
          iv: secretFields.iv,
          authTag: secretFields.authTag,
          isActive,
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
              }
            : undefined,
          afterJson: {
            provider: config.provider,
            model: config.model,
            baseUrl: config.baseUrl,
            isActive: config.isActive,
            keyConfigured: hasConfiguredSecret(config),
          },
        },
      });

      return config;
    });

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
