import { apiHandler } from "@/lib/api";
import { getAccessibleChannel } from "@/lib/channel-access";
import { aggregateReactions } from "@/lib/channels";
import { HttpError } from "@/lib/errors";
import { publishWorkspaceEvent } from "@/lib/events";
import { prisma } from "@/lib/prisma";
import { requireWorkspace } from "@/lib/tenant";
import { reactionToggleSchema } from "@/lib/validation";

type RouteContext = {
  params: Promise<{ slug: string; channelSlug: string; messageId: string }>;
};

export async function POST(request: Request, context: RouteContext) {
  return apiHandler(request, async (requestId) => {
    const { slug, channelSlug, messageId } = await context.params;
    const { user, workspace } = await requireWorkspace(slug);
    const channel = await getAccessibleChannel(workspace.id, channelSlug, user.id);

    const message = await prisma.message.findFirst({
      where: {
        id: messageId,
        channelId: channel.id,
        workspaceId: workspace.id,
        deletedAt: null,
      },
      select: { id: true, channelId: true },
    });
    if (!message) throw new HttpError(404, "Message not found");

    const body: unknown = await request.json();
    const input = reactionToggleSchema.parse(body);

    const result = await prisma.$transaction(async (tx) => {
      const existing = await tx.messageReaction.findUnique({
        where: {
          messageId_userId_emoji: {
            messageId: message.id,
            userId: user.id,
            emoji: input.emoji,
          },
        },
      });
      if (existing) {
        await tx.messageReaction.delete({ where: { id: existing.id } });
      } else {
        await tx.messageReaction.create({
          data: {
            workspaceId: workspace.id,
            messageId: message.id,
            userId: user.id,
            emoji: input.emoji,
          },
        });
      }
      const rows = await tx.messageReaction.findMany({
        where: { messageId: message.id, workspaceId: workspace.id },
        select: { emoji: true, userId: true },
      });
      const audit = await tx.auditEvent.create({
        data: {
          workspaceId: workspace.id,
          actorType: "USER",
          actorId: user.id,
          requestId,
          action: existing ? "REACTION_REMOVED" : "REACTION_ADDED",
          afterJson: { messageId: message.id, channelId: channel.id, emoji: input.emoji },
        },
      });
      return { rows, audit };
    });

    await publishWorkspaceEvent(workspace.id, {
      id: result.audit.id,
      action: "REACTION_UPDATED",
      createdAt: result.audit.createdAt.toISOString(),
      channelId: channel.id,
      reactionUpdate: {
        messageId: message.id,
        channelId: channel.id,
        reactions: result.rows,
      },
    });

    return Response.json({
      messageId: message.id,
      reactions: aggregateReactions(result.rows, user.id),
    });
  });
}
