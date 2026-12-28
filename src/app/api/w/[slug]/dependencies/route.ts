import { z } from "zod";
import { apiHandler } from "@/lib/api";
import { addDependency, removeDependency } from "@/lib/tasks";
import { requireRole } from "@/lib/tenant";

const schema = z.object({
  blockerTaskId: z.string().min(1),
  blockedTaskId: z.string().min(1),
});

type RouteContext = { params: Promise<{ slug: string }> };

export async function POST(request: Request, context: RouteContext) {
  return apiHandler(request, async (requestId) => {
    const { slug } = await context.params;
    const { user, membership, workspace } = await requireRole(slug, ["ADMIN", "MEMBER"]);
    const body: unknown = await request.json();
    const input = schema.parse(body);
    const dependency = await addDependency({
      ...input,
      workspaceId: workspace.id,
      actorId: user.id,
      requestId,
      role: membership.role,
    });
    return Response.json({ dependency }, { status: 201 });
  });
}

export async function DELETE(request: Request, context: RouteContext) {
  return apiHandler(request, async (requestId) => {
    const { slug } = await context.params;
    const { user, membership, workspace } = await requireRole(slug, ["ADMIN", "MEMBER"]);
    const body: unknown = await request.json();
    const input = schema.parse(body);
    const result = await removeDependency({
      ...input,
      workspaceId: workspace.id,
      actorId: user.id,
      requestId,
      role: membership.role,
    });
    return Response.json(result);
  });
}
