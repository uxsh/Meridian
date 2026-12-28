import { notFound, redirect } from "next/navigation";
import { WorkspaceRole } from "@prisma/client";
import { BoardClient, type BoardTaskStatus } from "@/app/components/board-client";
import { HttpError } from "@/lib/errors";
import { prisma } from "@/lib/prisma";
import { requireWorkspace } from "@/lib/tenant";

type Props = { params: Promise<{ slug: string }> };

export default async function BoardPage({ params }: Props) {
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
  const canEdit = membership.role !== WorkspaceRole.VIEWER;
  const now = new Date();
  const serverNowMs = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();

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
        <BoardClient
          key={tasks.map((t) => `${t.id}:${t.version}`).join(",")}
          slug={slug}
          canEdit={canEdit}
          serverNowMs={serverNowMs}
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
      </div>
    </main>
  );
}
