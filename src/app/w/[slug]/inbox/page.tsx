import { WorkspaceRole } from "@prisma/client";
import { InboxActions, ProposalComposer } from "@/app/components/inbox-actions";
import { prisma } from "@/lib/prisma";
import { requireWorkspace } from "@/lib/tenant";

type Props = { params: Promise<{ slug: string }> };

function proposalSummary(payload: unknown): { type: string; rationale: string } {
  if (typeof payload !== "object" || payload === null) {
    return { type: "PROPOSAL", rationale: "No rationale provided." };
  }
  return {
    type: "type" in payload && typeof payload.type === "string" ? payload.type : "PROPOSAL",
    rationale: "rationale" in payload && typeof payload.rationale === "string" ? payload.rationale : "No rationale provided.",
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
          <div><p className="eyebrow">HUMAN-IN-THE-LOOP / NO AUTOPILOT</p><h1>Agent inbox</h1><p>Suggestions stay suggestions until your team chooses otherwise.</p></div>
        </div>
        {canApprove && <div style={{ maxWidth: 620 }}><ProposalComposer slug={slug} /></div>}
        <section className="panel glass-card-strong">
          <div className="panel-head"><h2>Suggestions for review</h2><span className="pill pill-sapphire">{String(proposals.filter((item) => item.status === "PENDING").length).padStart(2, "0")} PENDING</span></div>
          {proposals.length === 0 ? <div className="empty-state">There are no suggestions waiting. Meridian never changes work without approval.</div> : <div className="inbox-list">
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
                  <div>
                    <h3>{summary.type.replaceAll("_", " ")}</h3>
                    <p>{summary.rationale}</p>
                    <p className="tabular" style={{ marginTop: 6 }}>{proposal.engineUsed} · {proposal.model} · {proposal.latencyMs} ms · {proposal.status.replaceAll("_", " ")}</p>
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
