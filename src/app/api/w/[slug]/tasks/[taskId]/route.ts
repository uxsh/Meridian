import { apiHandler } from "@/lib/api";
import { HttpError } from "@/lib/errors";
import { prisma } from "@/lib/prisma";
import { requireWorkspace } from "@/lib/tenant";
import { updateTaskStatus } from "@/lib/tasks";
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
