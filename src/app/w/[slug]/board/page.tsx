import { TaskStatus } from "@prisma/client";
import { TaskCreateForm } from "@/app/components/task-create-form";
import { prisma } from "@/lib/prisma";
import { requireWorkspace } from "@/lib/tenant";

type Props = { params: Promise<{ slug: string }> };
const columns: { status: TaskStatus; label: string }[] = [
  { status: TaskStatus.TODO, label: "Planned" },
  { status: TaskStatus.IN_PROGRESS, label: "In progress" },
  { status: TaskStatus.BLOCKED, label: "Blocked" },
  { status: TaskStatus.DONE, label: "Complete" },
];

export default async function BoardPage({ params }: Props) {
  const { slug } = await params;
  const { workspace } = await requireWorkspace(slug);
  const tasks = await prisma.task.findMany({
    where: { workspaceId: workspace.id },
    include: { blockers: { select: { blockerTaskId: true } } },
    orderBy: [{ dueAt: "asc" }, { createdAt: "asc" }],
  });
  return (
    <main className="workspace-pane">
      <div className="content">
        <div className="page-heading">
          <div><p className="eyebrow">THE WORK, AT A GLANCE</p><h1>Task board</h1><p>Dependencies make the sequence visible. Risk follows the work downstream.</p></div>
        </div>
        <section className="board" aria-label="Task board">
          {columns.map((column) => {
            const items = tasks.filter((task) => task.status === column.status);
            return (
              <div className="board-column" key={column.status}>
                <div className="board-column-head">{column.label}<span className="tabular">{String(items.length).padStart(2, "0")}</span></div>
                {items.map((task) => (
                  <article className="board-task glass-card-strong" key={task.id}>
                    <strong>{task.title}</strong>
                    <small>{task.blockers.length ? `${task.blockers.length} blocker(s) · ` : ""}{task.riskState.replace("_", " ")}</small>
                    {task.dueAt && <small className="tabular" style={{ display: "block", marginTop: 7 }}>Due {task.dueAt.toLocaleDateString()}</small>}
                  </article>
                ))}
                {items.length === 0 && <p className="empty-state">Nothing here yet.</p>}
              </div>
            );
          })}
        </section>
        <div style={{ maxWidth: 620, marginTop: 8 }}><TaskCreateForm slug={slug} /></div>
      </div>
    </main>
  );
}
