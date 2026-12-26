import { AiProviderType, WorkspaceRole } from "@prisma/client";
import { redirect } from "next/navigation";
import { AiSettingsForm } from "@/app/components/ai-settings-form";
import { hasConfiguredSecret } from "@/lib/crypto";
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
              <p className="eyebrow">403 / ADMIN ACCESS REQUIRED</p>
              <h1>AI provider settings</h1>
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

  const initialConfig = config
    ? {
        configured: true,
        provider: config.provider,
        model: config.model,
        baseUrl: config.baseUrl,
        isActive: config.isActive,
        maskedKey:
          config.provider === AiProviderType.OLLAMA
            ? "No key required"
            : hasConfiguredSecret(config)
              ? "Configured ••••"
              : null,
        updatedAt: config.updatedAt.toISOString(),
      }
    : {
        configured: false,
        provider: AiProviderType.GEMINI,
        model: "",
        baseUrl: null,
        isActive: false,
        maskedKey: null,
        updatedAt: null,
      };

  return (
    <main className="workspace-pane">
      <div className="content">
        <div className="page-heading">
          <div>
            <p className="eyebrow">BYOK VAULT / AES-256-GCM</p>
            <h1>AI provider settings</h1>
            <p>
              Bring your own Gemini, OpenAI, Anthropic, or self-hosted Ollama model. Every key change is recorded in the append-only audit log.
            </p>
          </div>
        </div>
        <AiSettingsForm
          slug={slug}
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
