import { WorkspaceRole } from "@prisma/client";
import { apiHandler } from "@/lib/api";
import { getAccessibleChannel } from "@/lib/channel-access";
import { HttpError } from "@/lib/errors";
import { publishWorkspaceEvent } from "@/lib/events";
import { syncMessageMentions } from "@/lib/mentions";
import { prisma } from "@/lib/prisma";
import { requireRole } from "@/lib/tenant";
import { forwardMessageSchema } from "@/lib/validation";

type RouteContext = {
  params: Promise<{ slug: string; channelSlug: string; messageId: string }>;
};

export async function POST(request: Request, context: RouteContext) {
  return apiHandler(request, async (requestId) => {
    const { slug, channelSlug, messageId } = await context.params;
    const { user, membership, workspace } = await requireRole(slug, [
      WorkspaceRole.ADMIN,
      WorkspaceRole.MEMBER,
    ]);

    const sourceChannel = await getAccessibleChannel(workspace.id, channelSlug, user.id);
    const sourceMessage = await prisma.message.findFirst({
      where: {
        id: messageId,
        workspaceId: workspace.id,
        channelId: sourceChannel.id,
        deletedAt: null,
      },
      include: { author: { select: { displayName: true } } },
    });
    if (!sourceMessage) throw new HttpError(404, "Message not found");

    const body: unknown = await request.json();
    const input = forwardMessageSchema.parse(body);

    const targetChannel = await getAccessibleChannel(
      workspace.id,
      input.targetChannelSlug,
      user.id,
    );
    if (targetChannel.archivedAt) {
      throw new HttpError(403, "Target channel is archived and read-only.");
    }
    if (targetChannel.isAnnouncement && membership.role !== WorkspaceRole.ADMIN) {
      const cm = await prisma.channelMember.findUnique({
        where: { channelId_userId: { channelId: targetChannel.id, userId: user.id } },
        select: { isModerator: true },
      });
      if (!cm?.isModerator && targetChannel.createdById !== user.id) {
        throw new HttpError(403, "Only Admins or moderators can post in announcement channels.");
      }
    }

    const forwardBody = input.note?.trim()
      ? `${input.note.trim()}\n\n> ${sourceMessage.body.replace(/\n/g, "\n> ")}`
      : sourceMessage.body;

    const result = await prisma.$transaction(async (tx) => {
      const created = await tx.message.create({
        data: {
          workspaceId: workspace.id,
          channelId: targetChannel.id,
          authorId: user.id,
          body: forwardBody,
          forwardedFromId: sourceMessage.id,
          forwardedAuthorName: sourceMessage.author.displayName,
          forwardedChannelName: sourceChannel.isDirect ? "Direct message" : `#${sourceChannel.name}`,
          deliveredAt: new Date(),
        },
        include: { author: { select: { id: true, displayName: true } } },
      });
      const audit = await tx.auditEvent.create({
        data: {
          workspaceId: workspace.id,
          actorType: "USER",
          actorId: user.id,
          requestId,
          action: "MESSAGE_FORWARDED",
          afterJson: {
            messageId: created.id,
            sourceMessageId: sourceMessage.id,
            targetChannelSlug: targetChannel.slug,
          },
        },
      });
      return { created, audit };
    });

    await syncMessageMentions({
      workspaceId: workspace.id,
      channelId: targetChannel.id,
      messageId: result.created.id,
      authorId: user.id,
      body: forwardBody,
    });

    const serialized = {
      id: result.created.id,
      channelId: result.created.channelId,
      workspaceId: result.created.workspaceId,
      authorId: result.created.authorId,
      authorName: result.created.author.displayName,
      parentId: null,
      body: result.created.body,
      forwardedFromId: result.created.forwardedFromId,
      forwardedAuthorName: result.created.forwardedAuthorName,
      forwardedChannelName: result.created.forwardedChannelName,
      replyCount: 0,
      pinnedAt: null,
      pinnedById: null,
      reactions: [],
      createdAt: result.created.createdAt.toISOString(),
      updatedAt: result.created.updatedAt.toISOString(),
    };

    await publishWorkspaceEvent(workspace.id, {
      id: result.audit.id,
      action: "MESSAGE_CREATED",
      createdAt: result.audit.createdAt.toISOString(),
      channelId: targetChannel.id,
      message: serialized,
    });

    return Response.json(
      { message: serialized, targetChannelSlug: targetChannel.slug },
      { status: 201 },
    );
  });
}
