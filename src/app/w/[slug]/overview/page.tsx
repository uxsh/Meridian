import Link from "next/link";
import { TaskStatus } from "@prisma/client";
import { SimulateDelay } from "@/app/components/simulate-delay";
import { prisma } from "@/lib/prisma";
import { requireWorkspace } from "@/lib/tenant";

type Props = { params: Promise<{ slug: string }> };

export default async function OverviewPage({ params }: Props) {
  const { slug } = await params;
  const { workspace } = await requireWorkspace(slug);
  const [tasks, pendingProposals, documentCount, recentEvents] = await Promise.all([
    prisma.task.findMany({
      where: { workspaceId: workspace.id },
      include: { blockers: { select: { blockerTaskId: true } } },
      orderBy: [{ updatedAt: "desc" }],
      take: 6,
    }),
    prisma.agentProposal.count({
      where: { workspaceId: workspace.id, status: "PENDING" },
    }),
    prisma.workspaceDocument.count({ where: { workspaceId: workspace.id } }),
    prisma.auditEvent.findMany({
      where: { workspaceId: workspace.id },
      orderBy: { createdAt: "desc" },
      take: 4,
      select: { id: true, action: true, createdAt: true },
    }),
  ]);
  const active = await prisma.task.count({
    where: {
      workspaceId: workspace.id,
      status: { in: [TaskStatus.TODO, TaskStatus.IN_PROGRESS] },
    },
  });
  const atRisk = await prisma.task.count({
    where: { workspaceId: workspace.id, riskState: { in: ["AT_RISK", "BLOCKED"] } },
  });
  const brief = await prisma.workspaceDocument.findFirst({
    where: { workspaceId: workspace.id, kind: "LAUNCH_BRIEF" },
    orderBy: { createdAt: "asc" },
    include: { chunks: { orderBy: { ordinal: "asc" }, take: 1 } },
  });

  return (
    <main className="workspace-pane">
      <div className="content">
        <div className="page-heading">
          <div>
            <p className="eyebrow"><span className="status-dot" /> WORKSPACE SNAPSHOT / CURRENT CYCLE</p>
            <h1>Good work moves with <em className="serif">good context.</em></h1>
            <p>A clear view of what is moving, what needs attention, and what your team has decided.</p>
          </div>
          <SimulateDelay slug={slug} />
        </div>
        <section className="metrics" aria-label="Workspace metrics">
          <article className="metric glass-card-strong"><div className="metric-label">Active work</div><div className="metric-value tabular">{active}</div><div className="metric-foot">open tasks across workspace</div></article>
          <article className="metric glass-card-strong"><div className="metric-label">Needs attention</div><div className="metric-value tabular">{atRisk}</div><div className="metric-foot">at risk or blocked</div></article>
          <article className="metric glass-card-strong"><div className="metric-label">Awaiting review</div><div className="metric-value tabular">{pendingProposals}</div><div className="metric-foot">human decisions, not autopilot</div></article>
          <article className="metric glass-card-strong"><div className="metric-label">Shared context</div><div className="metric-value tabular">{documentCount}</div><div className="metric-foot">sources indexed for team</div></article>
        </section>
        <div className="overview-grid">
          <section className="panel glass-card-strong">
            <div className="panel-head"><h2>Work in motion</h2><Link href={`/w/${slug}/board`}>View board <span aria-hidden="true">→</span></Link></div>
            {tasks.length === 0 ? <div className="empty-state">Your task board is ready for its first commitment.</div> : tasks.map((task) => (
              <article className="task-row" key={task.id}>
                <div><strong>{task.title}</strong><span>{task.blockers.length ? `${task.blockers.length} upstream dependency` : "Independent work"}</span></div>
                <span className={`pill ${task.riskState !== "NORMAL" ? "pill-risk" : "pill-done"}`}>{task.riskState.replace("_", " ")}</span>
                <span className="pill pill-sapphire">{task.status.replace("_", " ")}</span>
              </article>
            ))}
          </section>
          <div className="stack">
            <section className="panel glass-card-strong">
              <div className="panel-head"><h2>From the launch brief</h2><Link href={`/w/${slug}/docs`}>Open docs →</Link></div>
              <div className="brief-card">
                <p className="eyebrow">{brief?.title ?? "TEAM CONTEXT"}</p>
                <blockquote>{brief?.chunks[0]?.content.slice(0, 185) ?? "A shared place for the details that make the work make sense."}</blockquote>
                <p>Ingested sources are treated as untrusted context. Proposals always wait for your review.</p>
              </div>
            </section>
            <section className="panel glass-card-strong">
              <div className="panel-head"><h2>Recent signals</h2><Link href={`/w/${slug}/audit`}>Full log →</Link></div>
              <div style={{ padding: "8px 17px" }}>
                {recentEvents.length === 0 ? <div className="empty-state">Workspace activity will appear here.</div> : recentEvents.map((event) => (
                  <div className="activity-item" key={event.id}>
                    <div className="activity-line"><i className="activity-dot" /></div>
                    <div><p>{event.action.replaceAll("_", " ").toLowerCase()}</p><time className="tabular">{event.createdAt.toLocaleString()}</time></div>
                  </div>
                ))}
              </div>
            </section>
          </div>
        </div>
      </div>
    </main>
  );
}
