import { WorkspaceRole } from "@prisma/client";
import { apiHandler } from "@/lib/api";
import { verifyBotTokenFromRequest } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { createTask } from "@/lib/tasks";
import { requireRole, requireWorkspace } from "@/lib/tenant";
import { taskCreateSchema } from "@/lib/validation";
import { dispatchWorkspaceWebhooks } from "@/lib/webhooks";

type RouteContext = { params: Promise<{ slug: string }> };

export async function GET(request: Request, context: RouteContext) {
  return apiHandler(request, async () => {
    const { slug } = await context.params;
    const workspaceBySlug = await prisma.workspace.findUnique({ where: { slug } });
    const bot = workspaceBySlug
      ? await verifyBotTokenFromRequest(request, workspaceBySlug.id, "tasks:read")
      : null;
    const workspace = bot ? workspaceBySlug! : (await requireWorkspace(slug)).workspace;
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
    const workspaceBySlug = await prisma.workspace.findUnique({ where: { slug } });
    const bot = workspaceBySlug
      ? await verifyBotTokenFromRequest(request, workspaceBySlug.id, "tasks:write")
      : null;

    let workspaceId: string;
    let actorId: string;
    let role: WorkspaceRole;
    if (bot && workspaceBySlug) {
      workspaceId = workspaceBySlug.id;
      actorId = bot.createdById;
      role = WorkspaceRole.MEMBER;
    } else {
      const ctx = await requireRole(slug, ["ADMIN", "MEMBER"]);
      workspaceId = ctx.workspace.id;
      actorId = ctx.user.id;
      role = ctx.membership.role;
    }

    const body: unknown = await request.json();
    const input = taskCreateSchema.parse(body);
    const task = await createTask({
      ...input,
      dueAt: input.dueAt ? new Date(input.dueAt) : undefined,
      workspaceId,
      actorId,
      requestId,
      role,
    });
    void dispatchWorkspaceWebhooks(workspaceId, "TASK_CREATED", {
      taskId: task.id,
      title: task.title,
      status: task.status,
    });
    return Response.json({ task }, { status: 201 });
  });
}
