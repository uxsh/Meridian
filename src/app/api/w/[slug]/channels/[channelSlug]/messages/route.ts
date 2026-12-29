import { WorkspaceRole } from "@prisma/client";
import { apiHandler } from "@/lib/api";
import { getAccessibleChannel } from "@/lib/channel-access";
import { aggregateReactions } from "@/lib/channels";
import { HttpError } from "@/lib/errors";
import { publishWorkspaceEvent } from "@/lib/events";
import { syncMessageMentions } from "@/lib/mentions";
import {
  buildKeysetFilter,
  decodeKeysetCursor,
  encodeKeysetCursor,
  parseLimitParam,
} from "@/lib/pagination";
import { prisma } from "@/lib/prisma";
import { checkWorkspaceLimitAsync } from "@/lib/rate-limit";
import { maybeTriggerSchedulerTick } from "@/lib/scheduler";
import { requireWorkspace } from "@/lib/tenant";
import { messageCreateSchema } from "@/lib/validation";
import { dispatchWorkspaceWebhooks } from "@/lib/webhooks";

type RouteContext = { params: Promise<{ slug: string; channelSlug: string }> };

function serializeMessage(
  message: {
    id: string;
    channelId: string;
    workspaceId: string;
    authorId: string;
    author: { displayName: string };
    parentId: string | null;
    body: string;
    pinnedAt: Date | null;
    pinnedById: string | null;
    forwardedFromId?: string | null;
    forwardedAuthorName?: string | null;
    forwardedChannelName?: string | null;
    deliverAt?: Date | null;
    deliveredAt?: Date | null;
    reactions: Array<{ emoji: string; userId: string }>;
    editedAt: Date | null;
    createdAt: Date;
    updatedAt: Date;
  },
  userId: string,
  replyCount: number,
  savedSet?: Set<string>,
) {
  return {
    id: message.id,
    channelId: message.channelId,
    workspaceId: message.workspaceId,
    authorId: message.authorId,
    authorName: message.author.displayName,
    parentId: message.parentId,
    body: message.body,
    replyCount,
    pinnedAt: message.pinnedAt?.toISOString() ?? null,
    pinnedById: message.pinnedById ?? null,
    forwardedFromId: message.forwardedFromId ?? null,
    forwardedAuthorName: message.forwardedAuthorName ?? null,
    forwardedChannelName: message.forwardedChannelName ?? null,
    deliverAt: message.deliverAt?.toISOString() ?? null,
    deliveredAt: message.deliveredAt?.toISOString() ?? null,
    saved: savedSet ? savedSet.has(message.id) : false,
    reactions: aggregateReactions(message.reactions, userId),
    editedAt: message.editedAt?.toISOString() ?? null,
    createdAt: message.createdAt.toISOString(),
    updatedAt: message.updatedAt.toISOString(),
  };
}

export async function GET(request: Request, context: RouteContext) {
  return apiHandler(request, async () => {
    const { slug, channelSlug } = await context.params;
    const { user, workspace } = await requireWorkspace(slug);
    maybeTriggerSchedulerTick(workspace.id);
    const channel = await getAccessibleChannel(workspace.id, channelSlug, user.id);

    const url = new URL(request.url);
    const parentId = url.searchParams.get("parentId");
    const scheduledOnly = url.searchParams.get("scheduled") === "1";
    const cursor = decodeKeysetCursor(url.searchParams.get("cursor"));
    const limit = parseLimitParam(url.searchParams.get("limit"), 50, 100);

    if (scheduledOnly) {
      const scheduled = await prisma.message.findMany({
        where: {
          channelId: channel.id,
          workspaceId: workspace.id,
          authorId: user.id,
          deletedAt: null,
          deliverAt: { not: null },
          deliveredAt: null,
        },
        orderBy: { deliverAt: "asc" },
        include: {
          author: { select: { id: true, displayName: true } },
          reactions: { select: { emoji: true, userId: true } },
        },
      });
      return Response.json({
        messages: scheduled.map((msg) => serializeMessage(msg, user.id, 0)),
      });
    }

    const savedRows = await prisma.savedItem.findMany({
      where: { workspaceId: workspace.id, userId: user.id, messageId: { not: null } },
      select: { messageId: true },
    });
    const savedSet = new Set(
      savedRows.map((row) => row.messageId).filter((id): id is string => Boolean(id)),
    );

    const visibleFilter = {
      OR: [{ deliverAt: null }, { deliveredAt: { not: null } }],
    };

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
      const keysetWhere = buildKeysetFilter(cursor, "after");
      const repliesDesc = await prisma.message.findMany({
        where: {
          parentId: root.id,
          channelId: channel.id,
          workspaceId: workspace.id,
          deletedAt: null,
          ...visibleFilter,
          ...(keysetWhere ?? {}),
        },
        orderBy: [{ createdAt: "asc" }, { id: "asc" }],
        take: limit + 1,
        include: {
          author: { select: { id: true, displayName: true } },
          reactions: { select: { emoji: true, userId: true } },
        },
      });
      const hasMore = repliesDesc.length > limit;
      const replies = hasMore ? repliesDesc.slice(0, limit) : repliesDesc;
      const last = replies[replies.length - 1];
      return Response.json({
        root: serializeMessage(root, user.id, replies.length, savedSet),
        replies: replies.map((reply) => serializeMessage(reply, user.id, 0, savedSet)),
        hasMore,
        nextCursor: hasMore && last ? encodeKeysetCursor(last.createdAt, last.id) : null,
      });
    }

    const keysetWhere = buildKeysetFilter(cursor, "before");
    const rowsDesc = await prisma.message.findMany({
      where: {
        channelId: channel.id,
        workspaceId: workspace.id,
        parentId: null,
        deletedAt: null,
        ...visibleFilter,
        ...(keysetWhere ?? {}),
      },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      take: limit + 1,
      include: {
        author: { select: { id: true, displayName: true } },
        reactions: { select: { emoji: true, userId: true } },
        _count: { select: { replies: { where: { deletedAt: null, ...visibleFilter } } } },
      },
    });

    const hasMore = rowsDesc.length > limit;
    const pageDesc = hasMore ? rowsDesc.slice(0, limit) : rowsDesc;
    const oldestInPage = pageDesc[pageDesc.length - 1];
    const chronological = [...pageDesc].reverse();

    return Response.json({
      messages: chronological.map((message) =>
        serializeMessage(message, user.id, message._count.replies, savedSet),
      ),
      hasMore,
      nextCursor:
        hasMore && oldestInPage
          ? encodeKeysetCursor(oldestInPage.createdAt, oldestInPage.id)
          : null,
    });
  });
}

export async function POST(request: Request, context: RouteContext) {
  return apiHandler(request, async (requestId) => {
    const { slug, channelSlug } = await context.params;
    const { user, membership, workspace } = await requireWorkspace(slug);
    if (!(await checkWorkspaceLimitAsync(workspace.id, "message_create", 120))) {
      throw new HttpError(429, "Message rate limit exceeded");
    }

    const channel = await getAccessibleChannel(workspace.id, channelSlug, user.id);

    if (channel.archivedAt) {
      throw new HttpError(403, "This channel is archived and read-only.");
    }

    const channelMembership = await prisma.channelMember.findUnique({
      where: { channelId_userId: { channelId: channel.id, userId: user.id } },
      select: { isModerator: true },
    });
    const isAdmin = membership.role === WorkspaceRole.ADMIN;
    const isModerator = Boolean(channelMembership?.isModerator) || channel.createdById === user.id;

    if (membership.role === WorkspaceRole.VIEWER) {
      if (channel.readOnlyForViewers || workspace.defaultReadOnlyForViewers || channel.isAnnouncement) {
        throw new HttpError(403, "Viewers have read-only access in this channel.");
      }
      throw new HttpError(403, "Viewers cannot post messages.");
    }
    if (channel.isAnnouncement && !isAdmin && !isModerator) {
      throw new HttpError(403, "Only Admins or channel moderators can post in announcement channels.");
    }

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

    const deliverAtDate = input.deliverAt ? new Date(input.deliverAt) : null;
    const isScheduled = Boolean(deliverAtDate && deliverAtDate.getTime() > Date.now() + 5_000);

    const result = await prisma.$transaction(async (tx) => {
      const created = await tx.message.create({
        data: {
          channelId: channel.id,
          workspaceId: workspace.id,
          authorId: user.id,
          parentId,
          body: input.body,
          deliverAt: isScheduled ? deliverAtDate : null,
          deliveredAt: isScheduled ? null : new Date(),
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
          action: isScheduled ? "MESSAGE_SCHEDULED" : "MESSAGE_CREATED",
          afterJson: {
            messageId: created.id,
            channelId: channel.id,
            channelSlug: channel.slug,
            parentId,
            ...(isScheduled && deliverAtDate ? { deliverAt: deliverAtDate.toISOString() } : {}),
          },
        },
      });
      return { message: created, audit };
    });

    const serialized = serializeMessage(
      { ...result.message, reactions: [] },
      user.id,
      0,
    );

    if (!isScheduled) {
      await syncMessageMentions({
        workspaceId: workspace.id,
        channelId: channel.id,
        messageId: result.message.id,
        authorId: user.id,
        body: input.body,
      });

      await publishWorkspaceEvent(workspace.id, {
        id: result.audit.id,
        action: result.audit.action,
        createdAt: result.audit.createdAt.toISOString(),
        channelId: channel.id,
        message: serialized,
      });

      void dispatchWorkspaceWebhooks(workspace.id, "MESSAGE_CREATED", {
        messageId: serialized.id,
        channelSlug: channel.slug,
        authorName: serialized.authorName,
        parentId: serialized.parentId,
        bodyPreview: serialized.body.slice(0, 240),
      });
    }

    return Response.json({ message: serialized, scheduled: isScheduled }, { status: 201 });
  });
}
