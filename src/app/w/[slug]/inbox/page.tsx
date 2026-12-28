import { notFound, redirect } from "next/navigation";
import { WorkspaceRole } from "@prisma/client";
import { ProposalComposer } from "@/app/components/inbox-actions";
import { InboxListClient } from "@/app/components/inbox-list-client";
import { HttpError } from "@/lib/errors";
import { prisma } from "@/lib/prisma";
import { requireWorkspace } from "@/lib/tenant";

type Props = { params: Promise<{ slug: string }> };

export default async function InboxPage({ params }: Props) {
  const { slug } = await params;
  let context: Awaited<ReturnType<typeof requireWorkspace>>;
  try {
    context = await requireWorkspace(slug);
  } catch (error) {
    if (error instanceof HttpError && error.status === 401) redirect("/login");
    if (error instanceof HttpError && error.status === 404) notFound();
    throw error;
  }
  const { workspace, membership } = context;
  const proposals = await prisma.agentProposal.findMany({
    where: { workspaceId: workspace.id },
    orderBy: { createdAt: "desc" },
    take: 50,
  });
  const canApprove = membership.role !== WorkspaceRole.VIEWER;

  return (
    <main className="workspace-pane">
      <div className="content">
        <div className="page-heading">
          <div>
            <p className="eyebrow">REVIEW</p>
            <h1>Inbox</h1>
            <p>Drafts stay here until a Member or Admin approves them.</p>
          </div>
        </div>
        {canApprove && (
          <div style={{ maxWidth: 640 }}>
            <ProposalComposer slug={slug} />
          </div>
        )}
        <InboxListClient
          slug={slug}
          canApprove={canApprove}
          proposals={proposals.map((p) => ({
            id: p.id,
            status: p.status,
            engineUsed: p.engineUsed,
            model: p.model,
            latencyMs: p.latencyMs,
            createdAt: p.createdAt.toISOString(),
            payload: p.payload,
          }))}
        />
      </div>
    </main>
  );
}
