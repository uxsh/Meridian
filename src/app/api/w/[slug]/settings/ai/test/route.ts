import { AiProviderType, WorkspaceRole } from "@prisma/client";
import { apiHandler } from "@/lib/api";
import { inspectEmbeddingCapability } from "@/lib/ai/embeddings";
import { isLocalOllamaDisabled } from "@/lib/ai/types";
import {
  DEFAULT_OLLAMA_BASE_URL,
  createAiProvider,
  recordAiUsage,
  resolveConfiguredModel,
} from "@/lib/ai/provider";
import { decryptSecret, hasConfiguredSecret } from "@/lib/crypto";
import { isDemoMode } from "@/lib/demo-mode";
import { HttpError } from "@/lib/errors";
import { prisma } from "@/lib/prisma";
import { checkWorkspaceLimitAsync } from "@/lib/rate-limit";
import { requireRole } from "@/lib/tenant";
import { aiTestConnectionSchema } from "@/lib/validation";

type RouteContext = { params: Promise<{ slug: string }> };

export async function POST(request: Request, context: RouteContext) {
  return apiHandler(request, async () => {
    const { slug } = await context.params;
    const { workspace } = await requireRole(slug, [WorkspaceRole.ADMIN]);
    if (isDemoMode()) {
      throw new HttpError(
        403,
        "Provider connection tests are disabled in demo mode. Self-host with Docker to connect a provider.",
      );
    }
    if (!(await checkWorkspaceLimitAsync(workspace.id, "ai_test", 15))) {
      throw new HttpError(429, "Connection test rate limit exceeded");
    }

    const body: unknown = await request.json();
    const input = aiTestConnectionSchema.parse(body);
    if (input.provider === AiProviderType.OLLAMA && isLocalOllamaDisabled()) {
      throw new HttpError(
        400,
        "Local Ollama is disabled in hosted serverless deployments. Choose Gemini, OpenAI, Anthropic, or Pollinations instead.",
      );
    }
    const model = resolveConfiguredModel(input.provider, input.model);
    const baseUrl =
      input.provider === AiProviderType.OLLAMA
        ? input.baseUrl?.trim() || DEFAULT_OLLAMA_BASE_URL
        : input.baseUrl?.trim() || null;

    let apiKey = input.apiKey?.trim() || "";
    if (
      input.provider !== AiProviderType.OLLAMA &&
      input.provider !== AiProviderType.POLLINATIONS &&
      !apiKey
    ) {
      const existing = await prisma.workspaceAiConfig.findUnique({
        where: { workspaceId: workspace.id },
      });
      if (
        existing &&
        existing.provider === input.provider &&
        hasConfiguredSecret(existing)
      ) {
        try {
          apiKey = decryptSecret({
            encryptedApiKey: existing.encryptedApiKey,
            iv: existing.iv,
            authTag: existing.authTag,
            keyVersion: existing.keyVersion,
          });
        } catch {
          throw new HttpError(
            500,
            "Unable to decrypt the saved key; paste a new API key or verify ENCRYPTION_KEY",
          );
        }
      } else {
        throw new HttpError(
          400,
          `Enter an API key to test ${input.provider}`,
        );
      }
    }

    const provider = createAiProvider({
      provider: input.provider,
      model,
      apiKey,
      baseUrl,
    });
    const result = await provider.testConnection();

    const embeddingCapability =
      input.embeddingProvider && input.embeddingModel
        ? await inspectEmbeddingCapability(
            {
              provider: input.embeddingProvider,
              model: input.embeddingModel,
              apiKey:
                input.embeddingProvider === input.provider ? apiKey : undefined,
              baseUrl,
            },
            { liveProbe: true },
          )
        : null;

    await recordAiUsage({
      workspaceId: workspace.id,
      provider: input.provider,
      model: model || "auto-discovered",
      action: "TEST_CONNECTION",
      tokensEstimate: result.ok ? 1 : 0,
      isEstimated: true,
    });

    return Response.json({
      ...result,
      embeddingCapability,
    });
  });
}
