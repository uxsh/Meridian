import { apiHandler } from "@/lib/api";
import { HttpError } from "@/lib/errors";
import { prisma } from "@/lib/prisma";
import { requireWorkspace } from "@/lib/tenant";
import { deleteTask, updateTaskStatus } from "@/lib/tasks";
import { taskUpdateSchema } from "@/lib/validation";

type RouteContext = { params: Promise<{ slug: string; taskId: string }> };

export async function PATCH(request: Request, context: RouteContext) {
  return apiHandler(request, async (requestId) => {
    const { slug, taskId } = await context.params;
    const { user, membership, workspace } = await requireWorkspace(slug);
    const body: unknown = await request.json();
    const input = taskUpdateSchema.parse(body);
    const task = await updateTaskStatus({
      workspaceId: workspace.id,
      taskId,
      status: input.status,
      title: input.title,
      description: input.description,
      ownerId: input.ownerId,
      dueAt: input.dueAt === undefined ? undefined : input.dueAt === null ? null : new Date(input.dueAt),
      expectedVersion: input.version,
      actorId: user.id,
      requestId,
      role: membership.role,
    });
    return Response.json({ task });
  });
}

export async function GET(request: Request, context: RouteContext) {
  return apiHandler(request, async () => {
    const { slug, taskId } = await context.params;
    const { workspace } = await requireWorkspace(slug);
    const task = await prisma.task.findFirst({
      where: { id: taskId, workspaceId: workspace.id },
    });
    if (!task) throw new HttpError(404, "Task not found");
    return Response.json({ task });
  });
}

export async function DELETE(request: Request, context: RouteContext) {
  return apiHandler(request, async (requestId) => {
    const { slug, taskId } = await context.params;
    const { user, membership, workspace } = await requireWorkspace(slug);
    const result = await deleteTask({
      workspaceId: workspace.id,
      taskId,
      actorId: user.id,
      requestId,
      role: membership.role,
    });
    return Response.json(result);
  });
}
