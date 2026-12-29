import { z } from "zod";
import { apiHandler } from "@/lib/api";
import { listAccessibleChannelIds } from "@/lib/channel-access";
import {
  buildKeysetFilter,
  decodeKeysetCursor,
  parseLimitParam,
  slicePaginatedDesc,
} from "@/lib/pagination";
import { prisma } from "@/lib/prisma";
import { requireWorkspace } from "@/lib/tenant";

type RouteContext = { params: Promise<{ slug: string }> };

const markReadSchema = z.object({
  mentionId: z.string().min(1).optional(),
  markAll: z.boolean().optional(),
});

export async function GET(request: Request, context: RouteContext) {
  return apiHandler(request, async () => {
    const { slug } = await context.params;
    const { user, workspace } = await requireWorkspace(slug);
    const accessibleIds = await listAccessibleChannelIds(workspace.id, user.id);

    const url = new URL(request.url);
    const cursor = decodeKeysetCursor(url.searchParams.get("cursor"));
    const limit = parseLimitParam(url.searchParams.get("limit"), 40, 100);
    const keysetWhere = buildKeysetFilter(cursor, "before");

    const rows = await prisma.messageMention.findMany({
      where: {
        workspaceId: workspace.id,
        userId: user.id,
        ...(keysetWhere ?? {}),
      },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      take: limit + 1,
      include: {
        message: {
          include: {
            author: { select: { id: true, displayName: true } },
            channel: { select: { id: true, name: true, slug: true, isDirect: true } },
          },
        },
      },
    });

    const paginated = slicePaginatedDesc(rows, limit);

    const mentions = paginated.items
      .filter((row) => row.message && !row.message.deletedAt && accessibleIds.has(row.channelId))
      .map((row) => ({
        id: row.id,
        readAt: row.readAt?.toISOString() ?? null,
        createdAt: row.createdAt.toISOString(),
        messageId: row.messageId,
        channelId: row.channelId,
        channelSlug: row.message.channel.slug,
        channelName: row.message.channel.name,
        isDirect: row.message.channel.isDirect,
        authorName: row.message.author.displayName,
        body: row.message.body,
        parentId: row.message.parentId,
      }));

    const unreadCount = await prisma.messageMention.count({
      where: {
        workspaceId: workspace.id,
        userId: user.id,
        readAt: null,
        channelId: { in: [...accessibleIds] },
      },
    });

    return Response.json({
      mentions,
      unreadCount,
      hasMore: paginated.hasMore,
      nextCursor: paginated.nextCursor,
    });
  });
}

export async function POST(request: Request, context: RouteContext) {
  return apiHandler(request, async () => {
    const { slug } = await context.params;
    const { user, workspace } = await requireWorkspace(slug);
    const body: unknown = await request.json();
    const input = markReadSchema.parse(body);
    const now = new Date();

    if (input.markAll) {
      await prisma.messageMention.updateMany({
        where: { workspaceId: workspace.id, userId: user.id, readAt: null },
        data: { readAt: now },
      });
      return Response.json({ ok: true });
    }

    if (input.mentionId) {
      await prisma.messageMention.updateMany({
        where: { id: input.mentionId, workspaceId: workspace.id, userId: user.id },
        data: { readAt: now },
      });
    }
    return Response.json({ ok: true });
  });
}
