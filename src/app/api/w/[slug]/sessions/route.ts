import { WorkspaceRole } from "@prisma/client";
import { z } from "zod";
import { apiHandler } from "@/lib/api";
import { extractAuditRequestMeta } from "@/lib/audit";
import { currentSessionId } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { requireRole } from "@/lib/tenant";

type RouteContext = { params: Promise<{ slug: string }> };

const revokeSchema = z.object({
  sessionId: z.string().min(1).optional(),
  userId: z.string().min(1).optional(),
  revokeAll: z.boolean().optional(),
});

export async function GET(request: Request, context: RouteContext) {
  return apiHandler(request, async () => {
    const { slug } = await context.params;
    const { workspace } = await requireRole(slug, [WorkspaceRole.ADMIN]);
    const activeSid = await currentSessionId();

    const memberships = await prisma.membership.findMany({
      where: { workspaceId: workspace.id },
      select: { userId: true },
    });
    const memberUserIds = memberships.map((m) => m.userId);

    const sessions = await prisma.userSession.findMany({
      where: {
        userId: { in: memberUserIds },
        revokedAt: null,
        expiresAt: { gt: new Date() },
      },
      orderBy: { lastSeenAt: "desc" },
      include: {
        user: { select: { id: true, email: true, displayName: true } },
      },
      take: 100,
    });

    return Response.json({
      sessions: sessions.map((s) => ({
        id: s.id,
        userId: s.userId,
        displayName: s.user.displayName,
        email: s.user.email,
        userAgent: s.userAgent ?? "Unknown device",
        ipHash: s.ipHash ?? "",
        isCurrent: s.id === activeSid,
        createdAt: s.createdAt.toISOString(),
        lastSeenAt: s.lastSeenAt.toISOString(),
        expiresAt: s.expiresAt.toISOString(),
      })),
    });
  });
}

export async function DELETE(request: Request, context: RouteContext) {
  return apiHandler(request, async (requestId) => {
    const { slug } = await context.params;
    const { user, workspace } = await requireRole(slug, [WorkspaceRole.ADMIN]);
    const body: unknown = await request.json();
    const input = revokeSchema.parse(body);
    const meta = extractAuditRequestMeta(request);

    const memberships = await prisma.membership.findMany({
      where: { workspaceId: workspace.id },
      select: { userId: true },
    });
    const memberIds = new Set(memberships.map((m) => m.userId));

    if (input.userId && input.revokeAll && memberIds.has(input.userId)) {
      await prisma.$transaction(async (tx) => {
        await tx.user.update({
          where: { id: input.userId! },
          data: { sessionVersion: { increment: 1 } },
        });
        await tx.userSession.updateMany({
          where: { userId: input.userId!, revokedAt: null },
          data: { revokedAt: new Date() },
        });
      });
      await prisma.auditEvent.create({
        data: {
          workspaceId: workspace.id,
          actorType: "USER",
          actorId: user.id,
          requestId,
          action: "USER_SESSIONS_REVOKED",
          userAgent: meta.userAgent,
          ipHash: meta.ipHash,
          afterJson: { targetUserId: input.userId },
        },
      });
      return Response.json({ ok: true });
    }

    if (input.sessionId) {
      await prisma.userSession.updateMany({
        where: {
          id: input.sessionId,
          userId: { in: [...memberIds] },
          revokedAt: null,
        },
        data: { revokedAt: new Date() },
      });
      await prisma.auditEvent.create({
        data: {
          workspaceId: workspace.id,
          actorType: "USER",
          actorId: user.id,
          requestId,
          action: "SESSION_REVOKED",
          userAgent: meta.userAgent,
          ipHash: meta.ipHash,
          afterJson: { sessionId: input.sessionId },
        },
      });
    }

    return Response.json({ ok: true });
  });
}
