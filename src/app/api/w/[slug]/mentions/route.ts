import { z } from "zod";
import { apiHandler } from "@/lib/api";
import { listAccessibleChannelIds } from "@/lib/channel-access";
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

    const rows = await prisma.messageMention.findMany({
      where: { workspaceId: workspace.id, userId: user.id },
      orderBy: { createdAt: "desc" },
      take: 100,
      include: {
        message: {
          include: {
            author: { select: { id: true, displayName: true } },
            channel: { select: { id: true, name: true, slug: true, isDirect: true } },
          },
        },
      },
    });

    const mentions = rows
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

    const unreadCount = mentions.filter((m) => !m.readAt).length;
    return Response.json({ mentions, unreadCount });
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
