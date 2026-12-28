import { WorkspaceRole } from "@prisma/client";
import { apiHandler } from "@/lib/api";
import { getAccessibleChannel } from "@/lib/channel-access";
import { aggregateReactions } from "@/lib/channels";
import { HttpError } from "@/lib/errors";
import { publishWorkspaceEvent } from "@/lib/events";
import { prisma } from "@/lib/prisma";
import { checkWorkspaceLimitAsync } from "@/lib/rate-limit";
import { requireRole, requireWorkspace } from "@/lib/tenant";
import { messageCreateSchema } from "@/lib/validation";

type RouteContext = { params: Promise<{ slug: string; channelSlug: string }> };

export async function GET(request: Request, context: RouteContext) {
  return apiHandler(request, async () => {
    const { slug, channelSlug } = await context.params;
    const { user, workspace } = await requireWorkspace(slug);
    const channel = await getAccessibleChannel(workspace.id, channelSlug, user.id);

    const url = new URL(request.url);
    const parentId = url.searchParams.get("parentId");

    if (parentId) {
      const root = await prisma.message.findFirst({
        where: {
          id: parentId,
          channelId: channel.id,
          workspaceId: workspace.id,
          deletedAt: null,
        },
        include: {
          author: { select: { id: true, displayName: true } },
          reactions: { select: { emoji: true, userId: true } },
        },
      });
      if (!root) throw new HttpError(404, "Thread not found");
      const replies = await prisma.message.findMany({
        where: {
          parentId: root.id,
          channelId: channel.id,
          workspaceId: workspace.id,
          deletedAt: null,
        },
        orderBy: { createdAt: "asc" },
        include: {
          author: { select: { id: true, displayName: true } },
          reactions: { select: { emoji: true, userId: true } },
        },
      });
      return Response.json({
        root: {
          id: root.id,
          channelId: root.channelId,
          workspaceId: root.workspaceId,
          authorId: root.authorId,
          authorName: root.author.displayName,
          parentId: root.parentId,
          body: root.body,
          replyCount: replies.length,
          pinnedAt: root.pinnedAt?.toISOString() ?? null,
          pinnedById: root.pinnedById ?? null,
          reactions: aggregateReactions(root.reactions, user.id),
          editedAt: root.editedAt?.toISOString() ?? null,
          createdAt: root.createdAt.toISOString(),
          updatedAt: root.updatedAt.toISOString(),
        },
        replies: replies.map((reply) => ({
          id: reply.id,
          channelId: reply.channelId,
          workspaceId: reply.workspaceId,
          authorId: reply.authorId,
          authorName: reply.author.displayName,
          parentId: reply.parentId,
          body: reply.body,
          replyCount: 0,
          pinnedAt: reply.pinnedAt?.toISOString() ?? null,
          pinnedById: reply.pinnedById ?? null,
          reactions: aggregateReactions(reply.reactions, user.id),
          editedAt: reply.editedAt?.toISOString() ?? null,
          createdAt: reply.createdAt.toISOString(),
          updatedAt: reply.updatedAt.toISOString(),
        })),
      });
    }

    const messages = await prisma.message.findMany({
      where: {
        channelId: channel.id,
        workspaceId: workspace.id,
        parentId: null,
        deletedAt: null,
      },
      orderBy: { createdAt: "asc" },
      include: {
        author: { select: { id: true, displayName: true } },
        reactions: { select: { emoji: true, userId: true } },
        _count: { select: { replies: { where: { deletedAt: null } } } },
      },
    });

    return Response.json({
      messages: messages.map((message) => ({
        id: message.id,
        channelId: message.channelId,
        workspaceId: message.workspaceId,
        authorId: message.authorId,
        authorName: message.author.displayName,
        parentId: message.parentId,
        body: message.body,
        replyCount: message._count.replies,
        pinnedAt: message.pinnedAt?.toISOString() ?? null,
        pinnedById: message.pinnedById ?? null,
        reactions: aggregateReactions(message.reactions, user.id),
        editedAt: message.editedAt?.toISOString() ?? null,
        createdAt: message.createdAt.toISOString(),
        updatedAt: message.updatedAt.toISOString(),
      })),
    });
  });
}

export async function POST(request: Request, context: RouteContext) {
  return apiHandler(request, async (requestId) => {
    const { slug, channelSlug } = await context.params;
    const { user, workspace } = await requireRole(slug, [
      WorkspaceRole.ADMIN,
      WorkspaceRole.MEMBER,
    ]);
    if (!(await checkWorkspaceLimitAsync(workspace.id, "message_create", 120))) {
      throw new HttpError(429, "Message rate limit exceeded");
    }

    const channel = await getAccessibleChannel(workspace.id, channelSlug, user.id);

    const body: unknown = await request.json();
    const input = messageCreateSchema.parse(body);
    const parentId = input.parentId ?? null;

    if (parentId) {
      const parent = await prisma.message.findFirst({
        where: {
          id: parentId,
          channelId: channel.id,
          workspaceId: workspace.id,
          parentId: null,
          deletedAt: null,
        },
        select: { id: true },
      });
      if (!parent) throw new HttpError(404, "Parent message not found");
    }

    const result = await prisma.$transaction(async (tx) => {
      const created = await tx.message.create({
        data: {
          channelId: channel.id,
          workspaceId: workspace.id,
          authorId: user.id,
          parentId,
          body: input.body,
        },
        include: {
          author: { select: { id: true, displayName: true } },
        },
      });
      const audit = await tx.auditEvent.create({
        data: {
          workspaceId: workspace.id,
          actorType: "USER",
          actorId: user.id,
          requestId,
          action: "MESSAGE_CREATED",
          afterJson: {
            messageId: created.id,
            channelId: channel.id,
            channelSlug: channel.slug,
            parentId,
          },
        },
      });
      return { message: created, audit };
    });

    const serialized = {
      id: result.message.id,
      channelId: result.message.channelId,
      workspaceId: result.message.workspaceId,
      authorId: result.message.authorId,
      authorName: result.message.author.displayName,
      parentId: result.message.parentId,
      body: result.message.body,
      replyCount: 0,
      pinnedAt: null,
      pinnedById: null,
      reactions: [],
      createdAt: result.message.createdAt.toISOString(),
      updatedAt: result.message.updatedAt.toISOString(),
    };

    await publishWorkspaceEvent(workspace.id, {
      id: result.audit.id,
      action: result.audit.action,
      createdAt: result.audit.createdAt.toISOString(),
      channelId: channel.id,
      message: serialized,
    });

    return Response.json({ message: serialized }, { status: 201 });
  });
}
