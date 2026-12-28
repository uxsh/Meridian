import { WorkspaceRole } from "@prisma/client";
import { apiHandler } from "@/lib/api";
import { getAccessibleChannel } from "@/lib/channel-access";
import { HttpError } from "@/lib/errors";
import { publishWorkspaceEvent } from "@/lib/events";
import { prisma } from "@/lib/prisma";
import { requireRole } from "@/lib/tenant";

type RouteContext = {
  params: Promise<{ slug: string; channelSlug: string; messageId: string }>;
};

export async function POST(request: Request, context: RouteContext) {
  return apiHandler(request, async (requestId) => {
    const { slug, channelSlug, messageId } = await context.params;
    const { user, workspace } = await requireRole(slug, [
      WorkspaceRole.ADMIN,
      WorkspaceRole.MEMBER,
    ]);
    const channel = await getAccessibleChannel(workspace.id, channelSlug, user.id);

    const message = await prisma.message.findFirst({
      where: {
        id: messageId,
        channelId: channel.id,
        workspaceId: workspace.id,
        deletedAt: null,
      },
      select: { id: true, channelId: true, pinnedAt: true },
    });
    if (!message) throw new HttpError(404, "Message not found");

    const nextPinnedAt = message.pinnedAt ? null : new Date();
    const nextPinnedById = nextPinnedAt ? user.id : null;

    const result = await prisma.$transaction(async (tx) => {
      const updated = await tx.message.update({
        where: { id: message.id },
        data: { pinnedAt: nextPinnedAt, pinnedById: nextPinnedById },
        select: { id: true, channelId: true, pinnedAt: true, pinnedById: true },
      });
      const audit = await tx.auditEvent.create({
        data: {
          workspaceId: workspace.id,
          actorType: "USER",
          actorId: user.id,
          requestId,
          action: nextPinnedAt ? "MESSAGE_PINNED" : "MESSAGE_UNPINNED",
          afterJson: { messageId: message.id, channelId: channel.id },
        },
      });
      return { updated, audit };
    });

    const pinnedAtIso = result.updated.pinnedAt?.toISOString() ?? null;
    await publishWorkspaceEvent(workspace.id, {
      id: result.audit.id,
      action: "PIN_UPDATED",
      createdAt: result.audit.createdAt.toISOString(),
      channelId: channel.id,
      pinUpdate: {
        messageId: message.id,
        channelId: channel.id,
        pinnedAt: pinnedAtIso,
        pinnedById: result.updated.pinnedById,
      },
    });

    return Response.json({
      messageId: message.id,
      pinnedAt: pinnedAtIso,
      pinnedById: result.updated.pinnedById,
    });
  });
}
