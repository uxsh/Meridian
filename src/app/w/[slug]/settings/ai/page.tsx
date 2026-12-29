import { AiProviderType, WorkspaceRole } from "@prisma/client";
import { redirect } from "next/navigation";
import { AiSettingsForm } from "@/app/components/ai-settings-form";
import { isPollinationsEnabledByDefault } from "@/lib/ai/provider";
import { hasConfiguredSecret } from "@/lib/crypto";
import { isDemoMode } from "@/lib/demo-mode";
import { HttpError } from "@/lib/errors";
import { prisma } from "@/lib/prisma";
import { requireWorkspace } from "@/lib/tenant";

type Props = { params: Promise<{ slug: string }> };

export default async function AiSettingsPage({ params }: Props) {
  const { slug } = await params;
  let context: Awaited<ReturnType<typeof requireWorkspace>>;
  try {
    context = await requireWorkspace(slug);
  } catch (error) {
    if (error instanceof HttpError && error.status === 401) redirect("/login");
    throw error;
  }

  if (context.membership.role !== WorkspaceRole.ADMIN) {
    return (
      <main className="workspace-pane">
        <div className="content">
          <div className="page-heading">
            <div>
              <p className="eyebrow">ADMIN ACCESS REQUIRED</p>
              <h1>AI Settings</h1>
              <p>
                Only workspace admins can manage encrypted API keys and provider configuration.
              </p>
            </div>
          </div>
          <section className="panel glass-card-strong" style={{ padding: 24, maxWidth: 640 }}>
            <div className="callout">
              Your current role is <strong>{context.membership.role}</strong>. Ask a workspace Admin to configure or rotate the BYOK provider key for this workspace.
            </div>
          </section>
        </div>
      </main>
    );
  }

  const [config, recentUsage, usageTotals] = await Promise.all([
    prisma.workspaceAiConfig.findUnique({
      where: { workspaceId: context.workspace.id },
    }),
    prisma.aiUsageLog.findMany({
      where: { workspaceId: context.workspace.id },
      orderBy: { createdAt: "desc" },
      take: 15,
    }),
    prisma.aiUsageLog.aggregate({
      where: { workspaceId: context.workspace.id },
      _count: { id: true },
      _sum: { tokensEstimate: true },
    }),
  ]);

  const demoMode = isDemoMode();
  const pollinationsActive = isPollinationsEnabledByDefault();

  const initialConfig = config
    ? {
        configured: true,
        provider: config.provider,
        model: config.model,
        baseUrl: config.baseUrl,
        isActive: config.isActive,
        maskedKey:
          config.provider === AiProviderType.OLLAMA ||
          config.provider === AiProviderType.POLLINATIONS
            ? "No key required"
            : hasConfiguredSecret(config)
              ? "Configured ••••"
              : null,
        embeddingProvider: config.embeddingProvider,
        embeddingModel: config.embeddingModel,
        embeddingDims: config.embeddingDims,
        embeddingCompatibility: config.embeddingCompatibility,
        embeddingWarning: config.embeddingWarning,
        dailyTokenBudget: config.dailyTokenBudget,
        monthlyTokenBudget: config.monthlyTokenBudget,
        enforceBudget: config.enforceBudget,
        updatedAt: config.updatedAt.toISOString(),
      }
    : {
        configured: pollinationsActive,
        provider: pollinationsActive ? AiProviderType.POLLINATIONS : AiProviderType.GEMINI,
        model: pollinationsActive ? "openai" : (process.env.GEMINI_MODEL?.trim() ?? ""),
        baseUrl: null,
        isActive: pollinationsActive,
        maskedKey: pollinationsActive ? "No key required (demo)" : null,
        embeddingProvider:
          (process.env.EMBEDDING_PROVIDER?.trim().toUpperCase() as AiProviderType | undefined) ?? null,
        embeddingModel: process.env.EMBEDDING_MODEL?.trim() ?? null,
        embeddingDims: null,
        embeddingCompatibility: "lexical_fallback",
        embeddingWarning:
          "No embedding model configured. Knowledge search operates in tsvector lexical retrieval mode.",
        dailyTokenBudget: null,
        monthlyTokenBudget: null,
        enforceBudget: false,
        updatedAt: null,
      };

  return (
    <main className="workspace-pane">
      <div className="content">
        <div className="page-heading">
          <div>
            <p className="eyebrow">INTEGRATIONS</p>
            <h1>AI Settings</h1>
            <p>
              {pollinationsActive
                ? "Demo mode uses Pollinations.ai (keyless public gateway) for live summaries and drafts, with automatic fallback."
                : "Optional: connect Gemini, OpenAI, Anthropic, Ollama, or Pollinations. Without a key, a built-in fallback handles summaries and drafts."}
            </p>
          </div>
        </div>
        <AiSettingsForm
          slug={slug}
          demoMode={demoMode}
          pollinationsActive={pollinationsActive}
          geminiEnvModel={process.env.GEMINI_MODEL?.trim() ?? ""}
          initialConfig={initialConfig}
          totalRequests={usageTotals._count.id}
          totalTokensEstimate={usageTotals._sum.tokensEstimate ?? 0}
          recentUsage={recentUsage.map((row) => ({
            id: row.id,
            provider: row.provider,
            model: row.model,
            action: row.action,
            tokensEstimate: row.tokensEstimate,
            isEstimated: row.isEstimated,
            createdAt: row.createdAt.toISOString(),
          }))}
        />
      </div>
    </main>
  );
}
