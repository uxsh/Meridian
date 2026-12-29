import { apiHandler } from "@/lib/api";
import { accessibleChannelsWhere } from "@/lib/channel-access";
import { channelDisplayName } from "@/lib/channels";
import {
  decodeKeysetCursor,
  encodeKeysetCursor,
  parseLimitParam,
} from "@/lib/pagination";
import { prisma } from "@/lib/prisma";
import { requireWorkspace } from "@/lib/tenant";

type RouteContext = { params: Promise<{ slug: string }> };

export async function GET(request: Request, context: RouteContext) {
  return apiHandler(request, async () => {
    const { slug } = await context.params;
    const { user, workspace } = await requireWorkspace(slug);

    const url = new URL(request.url);
    const cursor = decodeKeysetCursor(url.searchParams.get("cursor"));
    const limit = parseLimitParam(url.searchParams.get("limit"), 40, 100);

    const channels = await prisma.channel.findMany({
      where: accessibleChannelsWhere(workspace.id, user.id),
      include: {
        members: {
          include: { user: { select: { id: true, displayName: true } } },
        },
        readStates: {
          where: { userId: user.id },
          select: { lastReadAt: true },
        },
      },
    });

    if (channels.length === 0) {
      return Response.json({
        threads: [],
        unreadThreadsCount: 0,
        nextCursor: null,
        hasMore: false,
      });
    }

    const channelMap = new Map(
      channels.map((ch) => [
        ch.id,
        {
          slug: ch.slug,
          isDirect: ch.isDirect,
          label: channelDisplayName(
            {
              name: ch.name,
              isDirect: ch.isDirect,
              members: ch.members.map((m) => ({
                userId: m.user.id,
                displayName: m.user.displayName,
              })),
            },
            user.id,
          ),
          lastReadAt: ch.readStates[0]?.lastReadAt ?? new Date(0),
        },
      ]),
    );

    const replies = await prisma.message.findMany({
      where: {
        workspaceId: workspace.id,
        channelId: { in: channels.map((c) => c.id) },
        parentId: { not: null },
        deletedAt: null,
        OR: [{ deliverAt: null }, { deliveredAt: { not: null } }],
      },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      take: 400,
      include: {
        author: { select: { id: true, displayName: true } },
      },
    });

    const grouped = new Map<
      string,
      {
        parentId: string;
        channelId: string;
        latestReplyAt: Date;
        latestAuthorName: string;
        latestBody: string;
        replyCount: number;
        unreadCount: number;
      }
    >();

    for (const reply of replies) {
      if (!reply.parentId) continue;
      const ch = channelMap.get(reply.channelId);
      if (!ch) continue;
      const isUnread =
        reply.authorId !== user.id && reply.createdAt.getTime() > ch.lastReadAt.getTime();
      const existing = grouped.get(reply.parentId);
      if (!existing) {
        grouped.set(reply.parentId, {
          parentId: reply.parentId,
          channelId: reply.channelId,
          latestReplyAt: reply.createdAt,
          latestAuthorName: reply.author.displayName,
          latestBody: reply.body,
          replyCount: 1,
          unreadCount: isUnread ? 1 : 0,
        });
      } else {
        existing.replyCount += 1;
        if (isUnread) existing.unreadCount += 1;
      }
    }

    const parentIds = [...grouped.keys()];
    const roots = parentIds.length
      ? await prisma.message.findMany({
          where: { id: { in: parentIds }, workspaceId: workspace.id, deletedAt: null },
          include: { author: { select: { displayName: true } } },
        })
      : [];
    const rootById = new Map(roots.map((r) => [r.id, r]));

    const allThreads = [...grouped.values()]
      .map((entry) => {
        const root = rootById.get(entry.parentId);
        const ch = channelMap.get(entry.channelId);
        if (!root || !ch) return null;
        return {
          parentId: entry.parentId,
          channelId: entry.channelId,
          channelSlug: ch.slug,
          channelName: ch.label,
          isDirect: ch.isDirect,
          rootAuthorName: root.author.displayName,
          rootBody: root.body,
          latestAuthorName: entry.latestAuthorName,
          latestBody: entry.latestBody,
          latestReplyAt: entry.latestReplyAt.toISOString(),
          replyCount: entry.replyCount,
          unreadCount: entry.unreadCount,
        };
      })
      .filter((t): t is NonNullable<typeof t> => t !== null)
      .sort((a, b) => {
        const aTime = new Date(a.latestReplyAt).getTime();
        const bTime = new Date(b.latestReplyAt).getTime();
        if (bTime !== aTime) return bTime - aTime;
        return b.parentId.localeCompare(a.parentId);
      });

    const unreadThreadsCount = allThreads.filter((t) => t.unreadCount > 0).length;
    const filteredByCursor = cursor
      ? allThreads.filter((t) => {
          const tMs = new Date(t.latestReplyAt).getTime();
          const cMs = new Date(cursor.createdAt).getTime();
          return tMs < cMs || (tMs === cMs && t.parentId < cursor.id);
        })
      : allThreads;

    const hasMore = filteredByCursor.length > limit;
    const threads = hasMore ? filteredByCursor.slice(0, limit) : filteredByCursor;
    const last = threads[threads.length - 1];

    return Response.json({
      threads,
      unreadThreadsCount,
      hasMore,
      nextCursor:
        hasMore && last ? encodeKeysetCursor(last.latestReplyAt, last.parentId) : null,
    });
  });
}
