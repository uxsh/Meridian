import Link from "next/link";
import { TaskStatus } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { requireWorkspace } from "@/lib/tenant";

type Props = { params: Promise<{ slug: string }> };

function formatLabel(value: string) {
  return value.replaceAll("_", " ").toLowerCase().replace(/^\w/, (c) => c.toUpperCase());
}

export default async function OverviewPage({ params }: Props) {
  const { slug } = await params;
  const { workspace } = await requireWorkspace(slug);

  const [
    tasks,
    pendingProposals,
    documentCount,
    recentEvents,
    todoCount,
    inProgressCount,
    blockedCount,
    doneCount,
    atRiskCount,
    brief,
  ] = await Promise.all([
    prisma.task.findMany({
      where: { workspaceId: workspace.id },
      include: { blockers: { select: { blockerTaskId: true } } },
      orderBy: [{ updatedAt: "desc" }],
      take: 5,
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
    prisma.task.count({
      where: { workspaceId: workspace.id, status: TaskStatus.TODO },
    }),
    prisma.task.count({
      where: { workspaceId: workspace.id, status: TaskStatus.IN_PROGRESS },
    }),
    prisma.task.count({
      where: { workspaceId: workspace.id, status: TaskStatus.BLOCKED },
    }),
    prisma.task.count({
      where: { workspaceId: workspace.id, status: TaskStatus.DONE },
    }),
    prisma.task.count({
      where: { workspaceId: workspace.id, riskState: { in: ["AT_RISK", "BLOCKED"] } },
    }),
    prisma.workspaceDocument.findFirst({
      where: { workspaceId: workspace.id, kind: "LAUNCH_BRIEF" },
      orderBy: { createdAt: "asc" },
      include: { chunks: { orderBy: { ordinal: "asc" }, take: 1 } },
    }),
  ]);

  const activeCount = todoCount + inProgressCount;
  const totalTasks = todoCount + inProgressCount + blockedCount + doneCount;
  const safeTotal = totalTasks > 0 ? totalTasks : 1;

  const featuredIndex = Math.max(
    0,
    tasks.findIndex((task) => task.riskState !== "NORMAL" || task.status === TaskStatus.IN_PROGRESS),
  );

  return (
    <main className="workspace-pane">
      <div className="content">
        <div className="page-heading">
          <div>
            <p className="eyebrow">Overview</p>
            <h1>Workspace overview</h1>
            <p>Open tasks, pending drafts, documents, and recent activity in one place.</p>
          </div>
          <Link href={`/w/${slug}/board`} className="button button-primary">
            Open board
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <line x1="5" y1="12" x2="19" y2="12" />
              <polyline points="12 5 19 12 12 19" />
            </svg>
          </Link>
        </div>

        <section className="metrics" aria-label="Workspace metrics">
          <article className="metric glass-card-strong">
            <div className="metric-label">Open tasks</div>
            <div className="metric-value tabular">{activeCount}</div>
            <div className="metric-foot">Planned or in progress</div>
          </article>
          <article className="metric glass-card-strong">
            <div className="metric-label">Needs attention</div>
            <div className="metric-value tabular">{atRiskCount}</div>
            <div className="metric-foot">At risk or blocked</div>
          </article>
          <article className="metric glass-card-strong">
            <div className="metric-label">Pending drafts</div>
            <div className="metric-value tabular">{pendingProposals}</div>
            <div className="metric-foot">Waiting for approval</div>
          </article>
          <article className="metric glass-card-strong">
            <div className="metric-label">Documents</div>
            <div className="metric-value tabular">{documentCount}</div>
            <div className="metric-foot">Searchable notes</div>
          </article>
        </section>

        <div className="overview-grid">
          <section className="task-deck" aria-label="Recent tasks">
            <div className="task-deck-head">
              <h2>Recent tasks</h2>
              <Link
                href={`/w/${slug}/board`}
                className="text-[12.5px] font-semibold"
                style={{ color: "var(--accent-bright)" }}
              >
                View all →
              </Link>
            </div>

            {tasks.length === 0 ? (
              <div className="task-card empty-state">No tasks yet. Create one on the task board.</div>
            ) : (
              tasks.map((task, idx) => {
                const isFeatured = idx === featuredIndex;
                const riskClass =
                  task.riskState !== "NORMAL"
                    ? "risk"
                    : task.status === TaskStatus.DONE
                      ? "done"
                      : "active";

                return (
                  <article
                    key={task.id}
                    className={`task-card${isFeatured ? " task-card-featured" : ""}`}
                  >
                    <div className="task-card-top">
                      <span className="task-card-meta-line">
                        {formatLabel(task.status)}
                      </span>
                      <span className={`status-label ${riskClass}`}>
                        {formatLabel(task.riskState)}
                      </span>
                    </div>

                    <div className="task-card-title-row">
                      {isFeatured && (
                        <div className="task-card-icon" aria-hidden="true">
                          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                            <path d="M12 3l1.9 5.8h6.1l-4.9 3.6 1.9 5.8-5-3.6-5 3.6 1.9-5.8-4.9-3.6h6.1z" />
                          </svg>
                        </div>
                      )}
                      <div style={{ minWidth: 0 }}>
                        <strong>{task.title}</strong>
                        <p>
                          {task.blockers.length
                            ? `${task.blockers.length} blocker${task.blockers.length === 1 ? "" : "s"} linked`
                            : "No active blockers"}
                        </p>
                      </div>
                    </div>

                    <div className="task-card-footer">
                      <span className="tabular text-[12px]" style={{ color: "var(--muted)" }}>
                        {task.dueAt
                          ? `Due ${task.dueAt.toLocaleDateString()}`
                          : `Updated ${task.updatedAt.toLocaleDateString()}`}
                      </span>
                      <Link
                        href={`/w/${slug}/board`}
                        className="small-button"
                      >
                        Open board
                      </Link>
                    </div>
                  </article>
                );
              })
            )}
          </section>

          <div className="stack">
            <section className="widget-note" aria-label="Launch brief">
              <div className="widget-note-head">
                <h2>{brief?.title ?? "Launch brief"}</h2>
                <Link
                  href={`/w/${slug}/docs`}
                  className="widget-arrow-btn"
                  aria-label="Open documents"
                  title="Open documents"
                >
                  <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <line x1="7" y1="17" x2="17" y2="7" />
                    <polyline points="7 7 17 7 17 17" />
                  </svg>
                </Link>
              </div>
              <blockquote>
                {brief?.chunks[0]?.content.slice(0, 180) ??
                  "Add briefs or meeting notes in Documents to search them across your workspace."}
              </blockquote>
              <div className="widget-note-foot">
                <span>Uploaded text is stored as data only.</span>
                <Link href={`/w/${slug}/docs`} style={{ fontWeight: 600, color: "var(--widget-note-ink)" }}>
                  Docs
                </Link>
              </div>
            </section>

            <section className="panel glass-card-strong" aria-label="Documents">
              <div className="panel-head">
                <h2>Documents</h2>
                <span className="tabular">{documentCount} saved</span>
              </div>
              <div style={{ padding: "18px 20px", display: "flex", alignItems: "center", justifyContent: "space-between", gap: 14 }}>
                <div style={{ display: "flex", alignItems: "center", gap: 12, minWidth: 0 }}>
                  <div
                    aria-hidden="true"
                    style={{
                      width: 42,
                      height: 42,
                      flexShrink: 0,
                      borderRadius: 13,
                      display: "grid",
                      placeItems: "center",
                      border: "1px solid var(--glass-border-subtle)",
                      background: "var(--accent-soft)",
                      color: "var(--accent-bright)",
                    }}
                  >
                    <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
                      <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
                      <polyline points="14 2 14 8 20 8" />
                      <line x1="8" y1="13" x2="16" y2="13" />
                      <line x1="8" y1="17" x2="13" y2="17" />
                    </svg>
                  </div>
                  <div style={{ minWidth: 0 }}>
                    <div className="tabular" style={{ fontSize: 15, fontWeight: 600, color: "var(--ink)" }}>
                      {documentCount === 0
                        ? "No documents yet"
                        : `${documentCount} searchable note${documentCount === 1 ? "" : "s"}`}
                    </div>
                    <div style={{ fontSize: 12, color: "var(--muted)" }}>
                      Indexed for workspace search
                    </div>
                  </div>
                </div>
                <Link href={`/w/${slug}/docs`} className="small-button">
                  Open docs
                </Link>
              </div>
            </section>

            <section className="panel glass-card-strong" aria-label="Activity">
              <div className="panel-head">
                <div>
                  <h2>Activity</h2>
                  <span className="tabular" style={{ display: "block", marginTop: 2, letterSpacing: 0, fontWeight: 500 }}>
                    {doneCount} of {totalTasks} tasks complete
                  </span>
                </div>
                <Link
                  href={`/w/${slug}/audit`}
                  className="widget-arrow-btn"
                  aria-label="Open full activity log"
                  title="Open full activity log"
                >
                  <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <line x1="7" y1="17" x2="17" y2="7" />
                    <polyline points="7 7 17 7 17 17" />
                  </svg>
                </Link>
              </div>

              <div style={{ padding: "14px 20px 18px", display: "grid", gap: 14 }}>
                {totalTasks > 0 && (
                  <div>
                    <div className="status-bar-track" aria-label="Task status distribution">
                      {todoCount > 0 && (
                        <div className="status-bar-seg todo" style={{ width: `${(todoCount / safeTotal) * 100}%` }} />
                      )}
                      {inProgressCount > 0 && (
                        <div className="status-bar-seg progress" style={{ width: `${(inProgressCount / safeTotal) * 100}%` }} />
                      )}
                      {blockedCount > 0 && (
                        <div className="status-bar-seg blocked" style={{ width: `${(blockedCount / safeTotal) * 100}%` }} />
                      )}
                      {doneCount > 0 && (
                        <div className="status-bar-seg done" style={{ width: `${(doneCount / safeTotal) * 100}%` }} />
                      )}
                    </div>
                    <div
                      className="tabular"
                      style={{
                        display: "flex",
                        flexWrap: "wrap",
                        gap: "6px 12px",
                        marginTop: 8,
                        fontSize: 11,
                        color: "var(--muted)",
                      }}
                    >
                      <span>{todoCount} planned</span>
                      <span>{inProgressCount} active</span>
                      <span>{blockedCount} blocked</span>
                      <span>{doneCount} done</span>
                    </div>
                  </div>
                )}

                <div>
                  {recentEvents.length === 0 ? (
                    <div className="empty-state" style={{ padding: "16px 0" }}>
                      No activity yet.
                    </div>
                  ) : (
                    recentEvents.map((event) => (
                      <div className="activity-item" key={event.id}>
                        <div className="activity-line"><i className="activity-dot" /></div>
                        <div>
                          <p>{event.action.replaceAll("_", " ").toLowerCase()}</p>
                          <time className="tabular">{event.createdAt.toLocaleString()}</time>
                        </div>
                      </div>
                    ))
                  )}
                </div>
              </div>
            </section>
          </div>
        </div>
      </div>
    </main>
  );
}
