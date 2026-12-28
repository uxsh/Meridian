import { WorkspaceRole } from "@prisma/client";
import { BoardClient, type BoardTaskStatus } from "@/app/components/board-client";
import { TaskCreateForm } from "@/app/components/task-create-form";
import { prisma } from "@/lib/prisma";
import { requireWorkspace } from "@/lib/tenant";

type Props = { params: Promise<{ slug: string }> };

export default async function BoardPage({ params }: Props) {
  const { slug } = await params;
  const { workspace, membership } = await requireWorkspace(slug);
  const canEdit = membership.role !== WorkspaceRole.VIEWER;

  const [tasks, memberships] = await Promise.all([
    prisma.task.findMany({
      where: { workspaceId: workspace.id },
      include: { blockers: { select: { blockerTaskId: true } } },
      orderBy: [{ dueAt: "asc" }, { createdAt: "asc" }],
    }),
    prisma.membership.findMany({
      where: { workspaceId: workspace.id },
      include: { user: { select: { id: true, displayName: true } } },
      orderBy: { user: { displayName: "asc" } },
    }),
  ]);

  return (
    <main className="workspace-pane">
      <div className="content">
        <div className="page-heading">
          <div>
            <p className="eyebrow">TASKS</p>
            <h1>Task board</h1>
            <p>Move tasks between stages, edit details, and link or unlink blockers.</p>
          </div>
        </div>
        <BoardClient
          slug={slug}
          canEdit={canEdit}
          members={memberships.map((m) => ({
            userId: m.user.id,
            displayName: m.user.displayName,
          }))}
          initialTasks={tasks.map((task) => ({
            id: task.id,
            title: task.title,
            description: task.description,
            status: task.status as BoardTaskStatus,
            riskState: task.riskState,
            ownerId: task.ownerId,
            dueAt: task.dueAt?.toISOString() ?? null,
            version: task.version,
            blockerIds: task.blockers.map((b) => b.blockerTaskId),
          }))}
        />
        {canEdit && (
          <div style={{ maxWidth: 620, marginTop: 8 }}>
            <TaskCreateForm slug={slug} />
          </div>
        )}
      </div>
    </main>
  );
}
