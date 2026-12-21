import { apiHandler } from "@/lib/api";
import { prisma } from "@/lib/prisma";
import { requireRole, requireWorkspace } from "@/lib/tenant";
import { createTask } from "@/lib/tasks";
import { taskCreateSchema } from "@/lib/validation";

type RouteContext = { params: Promise<{ slug: string }> };

export async function GET(_request: Request, context: RouteContext) {
  return apiHandler(_request, async () => {
    const { slug } = await context.params;
    const { workspace } = await requireWorkspace(slug);
    const tasks = await prisma.task.findMany({
      where: { workspaceId: workspace.id },
      include: {
        blockers: { select: { blockerTaskId: true } },
        blocking: { select: { blockedTaskId: true } },
      },
      orderBy: [{ dueAt: "asc" }, { createdAt: "asc" }],
    });
    return Response.json({ tasks });
  });
}

export async function POST(request: Request, context: RouteContext) {
  return apiHandler(request, async (requestId) => {
    const { slug } = await context.params;
    const { user, membership, workspace } = await requireRole(slug, ["ADMIN", "MEMBER"]);
    const body: unknown = await request.json();
    const input = taskCreateSchema.parse(body);
    const task = await createTask({
      ...input,
      dueAt: input.dueAt ? new Date(input.dueAt) : undefined,
      workspaceId: workspace.id,
      actorId: user.id,
      requestId,
      role: membership.role,
    });
    return Response.json({ task }, { status: 201 });
  });
}
