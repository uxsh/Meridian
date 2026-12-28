import { WorkspaceRole } from "@prisma/client";
import { apiHandler } from "@/lib/api";
import { getAccessibleChannel } from "@/lib/channel-access";
import { aggregateReactions } from "@/lib/channels";
import { HttpError } from "@/lib/errors";
import { publishWorkspaceEvent } from "@/lib/events";
import { syncMessageMentions } from "@/lib/mentions";
import { prisma } from "@/lib/prisma";
import { requireWorkspace } from "@/lib/tenant";
import { messageUpdateSchema } from "@/lib/validation";

type RouteContext = {
  params: Promise<{ slug: string; channelSlug: string; messageId: string }>;
};

export async function PATCH(request: Request, context: RouteContext) {
  return apiHandler(request, async (requestId) => {
    const { slug, channelSlug, messageId } = await context.params;
    const { user, membership, workspace } = await requireWorkspace(slug);
    const channel = await getAccessibleChannel(workspace.id, channelSlug, user.id);

    const existing = await prisma.message.findFirst({
      where: {
        id: messageId,
        channelId: channel.id,
        workspaceId: workspace.id,
        deletedAt: null,
      },
    });
    if (!existing) throw new HttpError(404, "Message not found");

    const isAuthor = existing.authorId === user.id;
    const isAdmin = membership.role === WorkspaceRole.ADMIN;
    if (!isAuthor && !isAdmin) {
      throw new HttpError(403, "Only the message author or an Admin can edit messages");
    }

    const body: unknown = await request.json();
    const input = messageUpdateSchema.parse(body);

    const result = await prisma.$transaction(async (tx) => {
      const updated = await tx.message.update({
        where: { id: existing.id },
        data: { body: input.body, editedAt: new Date() },
        include: {
          author: { select: { id: true, displayName: true } },
          reactions: { select: { emoji: true, userId: true } },
          _count: { select: { replies: { where: { deletedAt: null } } } },
        },
      });
      const audit = await tx.auditEvent.create({
        data: {
          workspaceId: workspace.id,
          actorType: "USER",
          actorId: user.id,
          requestId,
          action: "MESSAGE_UPDATED",
          afterJson: {
            messageId: updated.id,
            channelId: channel.id,
            channelSlug: channel.slug,
            parentId: updated.parentId,
          },
        },
      });
      return { message: updated, audit };
    });

    const serialized = {
      id: result.message.id,
      channelId: result.message.channelId,
      workspaceId: result.message.workspaceId,
      authorId: result.message.authorId,
      authorName: result.message.author.displayName,
      parentId: result.message.parentId,
      body: result.message.body,
      replyCount: result.message._count.replies,
      pinnedAt: result.message.pinnedAt?.toISOString() ?? null,
      pinnedById: result.message.pinnedById ?? null,
      reactions: aggregateReactions(result.message.reactions, user.id),
      editedAt: result.message.editedAt?.toISOString() ?? null,
      deletedAt: null,
      createdAt: result.message.createdAt.toISOString(),
      updatedAt: result.message.updatedAt.toISOString(),
    };

    await syncMessageMentions({
      workspaceId: workspace.id,
      channelId: channel.id,
      messageId: result.message.id,
      authorId: result.message.authorId,
      body: input.body,
    });

    await publishWorkspaceEvent(workspace.id, {
      id: result.audit.id,
      action: "MESSAGE_UPDATED",
      createdAt: result.audit.createdAt.toISOString(),
      channelId: channel.id,
      message: serialized,
    });

    return Response.json({ message: serialized });
  });
}

export async function DELETE(request: Request, context: RouteContext) {
  return apiHandler(request, async (requestId) => {
    const { slug, channelSlug, messageId } = await context.params;
    const { user, membership, workspace } = await requireWorkspace(slug);
    const channel = await getAccessibleChannel(workspace.id, channelSlug, user.id);

    const existing = await prisma.message.findFirst({
      where: {
        id: messageId,
        channelId: channel.id,
        workspaceId: workspace.id,
        deletedAt: null,
      },
    });
    if (!existing) throw new HttpError(404, "Message not found");

    const isAuthor = existing.authorId === user.id;
    const isAdmin = membership.role === WorkspaceRole.ADMIN;
    const cm = await prisma.channelMember.findUnique({
      where: { channelId_userId: { channelId: channel.id, userId: user.id } },
      select: { isModerator: true },
    });
    const isModerator = Boolean(cm?.isModerator) || channel.createdById === user.id;
    if (!isAuthor && !isAdmin && !isModerator) {
      throw new HttpError(
        403,
        "Only the message author, a moderator, or an Admin can delete messages",
      );
    }

    const result = await prisma.$transaction(async (tx) => {
      const deleted = await tx.message.update({
        where: { id: existing.id },
        data: { deletedAt: new Date() },
      });
      const audit = await tx.auditEvent.create({
        data: {
          workspaceId: workspace.id,
          actorType: "USER",
          actorId: user.id,
          requestId,
          action: "MESSAGE_DELETED",
          afterJson: {
            messageId: deleted.id,
            channelId: channel.id,
            channelSlug: channel.slug,
            parentId: deleted.parentId,
          },
        },
      });
      return { deleted, audit };
    });

    await publishWorkspaceEvent(workspace.id, {
      id: result.audit.id,
      action: "MESSAGE_DELETED",
      createdAt: result.audit.createdAt.toISOString(),
      channelId: channel.id,
      deletedMessage: {
        id: result.deleted.id,
        channelId: channel.id,
        parentId: result.deleted.parentId,
      },
    });

    return Response.json({ ok: true, id: result.deleted.id });
  });
}
