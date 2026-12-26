import { WorkspaceRole } from "@prisma/client";
import { apiHandler } from "@/lib/api";
import { HttpError } from "@/lib/errors";
import { publishWorkspaceEvent } from "@/lib/events";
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

    const channel = await prisma.channel.findUnique({
      where: {
        workspaceId_slug: { workspaceId: workspace.id, slug: channelSlug },
      },
      select: { id: true, slug: true },
    });
    if (!channel) throw new HttpError(404, "Channel not found");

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
      editedAt: result.message.editedAt?.toISOString() ?? null,
      deletedAt: null,
      createdAt: result.message.createdAt.toISOString(),
      updatedAt: result.message.updatedAt.toISOString(),
    };

    await publishWorkspaceEvent(workspace.id, {
      id: result.audit.id,
      action: "MESSAGE_UPDATED",
      createdAt: result.audit.createdAt.toISOString(),
      message: serialized,
    });

    return Response.json({ message: serialized });
  });
}

export async function DELETE(request: Request, context: RouteContext) {
  return apiHandler(request, async (requestId) => {
    const { slug, channelSlug, messageId } = await context.params;
    const { user, membership, workspace } = await requireWorkspace(slug);

    const channel = await prisma.channel.findUnique({
      where: {
        workspaceId_slug: { workspaceId: workspace.id, slug: channelSlug },
      },
      select: { id: true, slug: true },
    });
    if (!channel) throw new HttpError(404, "Channel not found");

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
      throw new HttpError(
        403,
        "Only the message author or an Admin can delete messages",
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
      deletedMessage: {
        id: result.deleted.id,
        channelId: channel.id,
        parentId: result.deleted.parentId,
      },
    });

    return Response.json({ ok: true, id: result.deleted.id });
  });
}
