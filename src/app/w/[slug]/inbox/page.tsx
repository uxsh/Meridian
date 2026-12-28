import { WorkspaceRole } from "@prisma/client";
import { InboxActions, ProposalComposer } from "@/app/components/inbox-actions";
import { prisma } from "@/lib/prisma";
import { requireWorkspace } from "@/lib/tenant";

type Props = { params: Promise<{ slug: string }> };

function proposalSummary(payload: unknown): {
  type: string;
  title: string | null;
  description: string | null;
  rationale: string;
  citations: Array<{ quote: string }>;
} {
  if (typeof payload !== "object" || payload === null) {
    return {
      type: "PROPOSAL",
      title: null,
      description: null,
      rationale: "No rationale provided.",
      citations: [],
    };
  }
  const obj = payload as Record<string, unknown>;
  const citations = Array.isArray(obj.citations)
    ? obj.citations
        .filter(
          (c): c is { quote: string } =>
            typeof c === "object" && c !== null && typeof (c as Record<string, unknown>).quote === "string",
        )
        .slice(0, 3)
    : [];
  return {
    type: typeof obj.type === "string" ? obj.type : "PROPOSAL",
    title: typeof obj.title === "string" ? obj.title : null,
    description: typeof obj.description === "string" && obj.description.trim() ? obj.description : null,
    rationale: typeof obj.rationale === "string" ? obj.rationale : "No rationale provided.",
    citations,
  };
}

export default async function InboxPage({ params }: Props) {
  const { slug } = await params;
  const { workspace, membership } = await requireWorkspace(slug);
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
          <div><p className="eyebrow">REVIEW</p><h1>Inbox</h1><p>Drafts stay here until a Member or Admin approves them.</p></div>
        </div>
        {canApprove && <div style={{ maxWidth: 620 }}><ProposalComposer slug={slug} /></div>}
        <section className="panel glass-card-strong">
          <div className="panel-head">
            <h2>Drafts</h2>
            <span className="tabular">{String(proposals.filter((item) => item.status === "PENDING").length).padStart(2, "0")} pending</span>
          </div>
          {proposals.length === 0 ? <div className="empty-state">No drafts waiting for review.</div> : <div className="inbox-list">
            {proposals.map((proposal) => {
              const summary = proposalSummary(proposal.payload);
              const pillClass =
                proposal.status === "PENDING"
                  ? "pill pill-risk"
                  : proposal.status === "APPROVED" || proposal.status === "EDITED_AND_APPROVED"
                    ? "pill pill-done"
                    : "pill";
              return (
                <article className="inbox-item" key={proposal.id}>
                  <div style={{ minWidth: 0 }}>
                    <h3>{summary.title ?? summary.type.replaceAll("_", " ")}</h3>
                    <p style={{ marginTop: 2, fontWeight: 500, color: "var(--ink)", fontSize: 12 }}>
                      {summary.type.replaceAll("_", " ")}
                    </p>
                    {summary.description && (
                      <p style={{ marginTop: 5 }}>{summary.description}</p>
                    )}
                    <p style={{ marginTop: 5 }}><em>{summary.rationale}</em></p>
                    {summary.citations.length > 0 && (
                      <div style={{ marginTop: 8, display: "grid", gap: 4 }}>
                        {summary.citations.map((c, idx) => (
                          <blockquote
                            key={idx}
                            style={{
                              margin: 0,
                              padding: "6px 10px",
                              borderLeft: "2px solid var(--accent-bright)",
                              fontSize: 12,
                              color: "var(--muted)",
                              background: "var(--glass-input-bg)",
                              borderRadius: "0 8px 8px 0",
                            }}
                          >
                            &ldquo;{c.quote.slice(0, 200)}&rdquo;
                          </blockquote>
                        ))}
                      </div>
                    )}
                    <p className="tabular" style={{ marginTop: 8 }}>{proposal.engineUsed} · {proposal.model} · {proposal.latencyMs} ms · {proposal.status.replaceAll("_", " ")}</p>
                  </div>
                  {proposal.status === "PENDING" && canApprove ? <InboxActions slug={slug} proposalId={proposal.id} payload={proposal.payload} /> : <span className={pillClass}>{proposal.status.replaceAll("_", " ")}</span>}
                </article>
              );
            })}
          </div>}
        </section>
      </div>
    </main>
  );
}
