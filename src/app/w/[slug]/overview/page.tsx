import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { TaskStatus } from "@prisma/client";
import { OverviewDisclosure, OverviewTaskPreview } from "@/app/components/overview-disclosure";
import { OverviewQuickFlows } from "@/app/components/overview-quick-flows";
import { HttpError } from "@/lib/errors";
import { formatDate, formatDateTime } from "@/lib/format-date";
import { prisma } from "@/lib/prisma";
import { requireWorkspace } from "@/lib/tenant";

type Props = { params: Promise<{ slug: string }> };

function formatLabel(value: string) {
  return value.replaceAll("_", " ").toLowerCase().replace(/^\w/, (c) => c.toUpperCase());
}

export default async function OverviewPage({ params }: Props) {
  const { slug } = await params;
  let context: Awaited<ReturnType<typeof requireWorkspace>>;
  try {
    context = await requireWorkspace(slug);
  } catch (error) {
    if (error instanceof HttpError && error.status === 401) redirect("/login");
    if (error instanceof HttpError && error.status === 404) notFound();
    throw error;
  }
  const { workspace } = context;

  const [
    tasks,
    pendingProposals,
    pendingItems,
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
      take: 6,
    }),
    prisma.agentProposal.count({
      where: { workspaceId: workspace.id, status: "PENDING" },
    }),
    prisma.agentProposal.findMany({
      where: { workspaceId: workspace.id, status: "PENDING" },
      orderBy: { createdAt: "desc" },
      take: 2,
      select: { id: true, payload: true },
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
  const completionPct = totalTasks > 0 ? Math.round((doneCount / totalTasks) * 100) : 0;

  const taskCards = tasks.map((task) => {
    const riskClass =
      task.riskState !== "NORMAL"
        ? "risk"
        : task.status === TaskStatus.DONE
          ? "done"
          : "active";

    return (
      <article key={task.id} className="task-card overview-task-card">
        <div className="task-card-top">
          <span className="task-card-meta-line">
            {formatLabel(task.status)}
          </span>
          <span className={`status-label ${riskClass}`}>
            {formatLabel(task.riskState)}
          </span>
        </div>

        <div className="task-card-title-row">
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
              ? `Due ${formatDate(task.dueAt)}`
              : `Updated ${formatDate(task.updatedAt)}`}
          </span>
          <Link
            href={`/w/${slug}/board`}
            className="small-button overview-quiet-action"
          >
            Open board
          </Link>
        </div>
      </article>
    );
  });

  const disclosureSummary = [
    brief ? "Brief" : "Notes",
    `${documentCount} doc${documentCount === 1 ? "" : "s"}`,
    `${completionPct}% done`,
  ];

  return (
    <main className="workspace-pane">
      <div className="content overview-content">
        <div className="page-heading meridian-enter meridian-enter-1">
          <div>
            <p className="eyebrow">WORKSPACE</p>
            <h1>Overview</h1>
            <p>Jump straight into hybrid search, collaborative docs, or pending approval diffs.</p>
          </div>
          <Link href={`/w/${slug}/board`} className="button button-primary">
            Open board
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <line x1="5" y1="12" x2="19" y2="12" />
              <polyline points="12 5 19 12 12 19" />
            </svg>
          </Link>
        </div>

        <section className="metrics meridian-enter meridian-enter-2" aria-label="Workspace metrics">
          <Link href={`/w/${slug}/board`} className="metric metric-link glass-card-strong">
            <div className="metric-label">Open tasks</div>
            <div className="metric-value tabular">{activeCount}</div>
            <div className="metric-foot">Planned or in progress →</div>
          </Link>
          <Link href={`/w/${slug}/board`} className="metric metric-link glass-card-strong">
            <div className="metric-label">Needs attention</div>
            <div className="metric-value tabular">{atRiskCount}</div>
            <div className="metric-foot">At risk or blocked →</div>
          </Link>
          <Link href={`/w/${slug}/inbox`} className="metric metric-link glass-card-strong">
            <div className="metric-label">Pending drafts</div>
            <div className="metric-value tabular">{pendingProposals}</div>
            <div className="metric-foot">Waiting for approval →</div>
          </Link>
          <Link href={`/w/${slug}/docs`} className="metric metric-link glass-card-strong">
            <div className="metric-label">Documents</div>
            <div className="metric-value tabular">{documentCount}</div>
            <div className="metric-foot">Searchable notes →</div>
          </Link>
        </section>

        <OverviewQuickFlows
          slug={slug}
          pendingProposals={pendingProposals}
          documentCount={documentCount}
        />

        {pendingProposals > 0 && (() => {
          const firstPayload =
            pendingItems[0]?.payload && typeof pendingItems[0].payload === "object"
              ? (pendingItems[0].payload as Record<string, unknown>)
              : null;
          const firstTitle =
            typeof firstPayload?.title === "string"
              ? firstPayload.title
              : "Review pending draft";
          return (
            <div
              className="pending-review-strip meridian-enter meridian-enter-2"
              role="region"
              aria-label="Pending review"
            >
              <div className="pending-review-items">
                <span className="status-label risk tabular">
                  {pendingProposals} pending review
                </span>
                <span aria-hidden="true" style={{ color: "var(--muted)" }}>·</span>
                <span className="pending-review-title">{firstTitle}</span>
              </div>
              <Link href={`/w/${slug}/inbox`} className="small-button">
                Review inbox →
              </Link>
            </div>
          );
        })()}

        <section className="task-deck meridian-enter meridian-enter-3" aria-label="Focus tasks">
          <div className="task-deck-head">
            <h2>Focus</h2>
            <Link
              href={`/w/${slug}/board`}
              className="overview-subtle-link"
            >
              All tasks →
            </Link>
          </div>

          {tasks.length === 0 ? (
            <div className="task-card empty-state" style={{ display: "grid", gap: 12, justifyItems: "center" }}>
              <span>No tasks yet.</span>
              <Link href={`/w/${slug}/board`} className="button button-primary">
                Create first task
              </Link>
            </div>
          ) : (
            <OverviewTaskPreview initialCount={3} items={taskCards} />
          )}
        </section>

        <div className="meridian-enter meridian-enter-4">
          <OverviewDisclosure
            storageKey={`meridian:overview-details:${slug}`}
            label="Workspace details"
            summaryItems={disclosureSummary}
          >
            <section className="panel glass-card-strong" aria-label="Launch brief">
              <div className="panel-head">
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
              <div style={{ padding: "16px 20px 18px", display: "grid", gap: 12 }}>
                <blockquote style={{ margin: 0, fontSize: 13.5, lineHeight: 1.55, color: "var(--ink)" }}>
                  {brief?.chunks[0]?.content.slice(0, 180) ??
                    "Add briefs or meeting notes in Documents to search them across your workspace."}
                </blockquote>
                <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, fontSize: 12, color: "var(--muted)" }}>
                  <span>Stored as searchable data</span>
                  <Link href={`/w/${slug}/docs`} style={{ fontWeight: 600, color: "var(--accent-bright)" }}>
                    Docs
                  </Link>
                </div>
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
                  aria-label="Open full activity"
                  title="Open full activity"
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
                    <div className="status-legend">
                      <span className="status-legend-item">
                        <span className="status-legend-dot todo" aria-hidden="true" />
                        {todoCount} planned
                      </span>
                      <span className="status-legend-item">
                        <span className="status-legend-dot progress" aria-hidden="true" />
                        {inProgressCount} active
                      </span>
                      <span className="status-legend-item">
                        <span className="status-legend-dot blocked" aria-hidden="true" />
                        {blockedCount} blocked
                      </span>
                      <span className="status-legend-item">
                        <span className="status-legend-dot done" aria-hidden="true" />
                        {doneCount} done
                      </span>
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
                          <time className="tabular">{formatDateTime(event.createdAt)}</time>
                        </div>
                      </div>
                    ))
                  )}
                </div>
              </div>
            </section>
          </OverviewDisclosure>
        </div>
      </div>
    </main>
  );
}
