import { WorkspaceRole } from "@prisma/client";
import { apiHandler } from "@/lib/api";
import { HttpError } from "@/lib/errors";
import { prisma } from "@/lib/prisma";
import { requireRole } from "@/lib/tenant";
import { memberUpdateSchema } from "@/lib/validation";

type RouteContext = { params: Promise<{ slug: string; userId: string }> };

export async function PATCH(request: Request, context: RouteContext) {
  return apiHandler(request, async (requestId) => {
    const { slug, userId } = await context.params;
    const { user: actor, workspace } = await requireRole(slug, [WorkspaceRole.ADMIN]);
    const body: unknown = await request.json();
    const input = memberUpdateSchema.parse(body);

    const existing = await prisma.membership.findUnique({
      where: { workspaceId_userId: { workspaceId: workspace.id, userId } },
    });
    if (!existing) throw new HttpError(404, "Member not found");

    if (existing.role === WorkspaceRole.ADMIN && input.role !== WorkspaceRole.ADMIN) {
      const adminCount = await prisma.membership.count({
        where: { workspaceId: workspace.id, role: WorkspaceRole.ADMIN },
      });
      if (adminCount <= 1) {
        throw new HttpError(409, "At least one Admin must remain in the workspace");
      }
    }

    const updated = await prisma.$transaction(async (tx) => {
      const membership = await tx.membership.update({
        where: { id: existing.id },
        data: { role: input.role },
      });
      await tx.auditEvent.create({
        data: {
          workspaceId: workspace.id,
          actorType: "USER",
          actorId: actor.id,
          requestId,
          action: "MEMBER_ROLE_UPDATED",
          beforeJson: { userId, role: existing.role },
          afterJson: { userId, role: input.role },
        },
      });
      return membership;
    });

    return Response.json({ member: { userId, role: updated.role } });
  });
}

export async function DELETE(request: Request, context: RouteContext) {
  return apiHandler(request, async (requestId) => {
    const { slug, userId } = await context.params;
    const { user: actor, workspace } = await requireRole(slug, [WorkspaceRole.ADMIN]);

    const existing = await prisma.membership.findUnique({
      where: { workspaceId_userId: { workspaceId: workspace.id, userId } },
    });
    if (!existing) throw new HttpError(404, "Member not found");

    if (existing.role === WorkspaceRole.ADMIN) {
      const adminCount = await prisma.membership.count({
        where: { workspaceId: workspace.id, role: WorkspaceRole.ADMIN },
      });
      if (adminCount <= 1) {
        throw new HttpError(409, "Cannot remove the last Admin");
      }
    }

    await prisma.$transaction(async (tx) => {
      await tx.channelMember.deleteMany({
        where: { workspaceId: workspace.id, userId },
      });
      await tx.membership.delete({ where: { id: existing.id } });
      await tx.auditEvent.create({
        data: {
          workspaceId: workspace.id,
          actorType: "USER",
          actorId: actor.id,
          requestId,
          action: "MEMBER_REMOVED",
          afterJson: { userId },
        },
      });
    });

    return Response.json({ ok: true, userId });
  });
}
