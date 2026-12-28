import { WorkspaceRole } from "@prisma/client";
import { apiHandler } from "@/lib/api";
import { getAccessibleChannel } from "@/lib/channel-access";
import { HttpError } from "@/lib/errors";
import { prisma } from "@/lib/prisma";
import { requireWorkspace } from "@/lib/tenant";
import { channelMemberSchema } from "@/lib/validation";

type RouteContext = { params: Promise<{ slug: string; channelSlug: string }> };

export async function POST(request: Request, context: RouteContext) {
  return apiHandler(request, async (requestId) => {
    const { slug, channelSlug } = await context.params;
    const { user, membership, workspace } = await requireWorkspace(slug);
    const channel = await getAccessibleChannel(workspace.id, channelSlug, user.id);

    if (channel.isDirect) {
      throw new HttpError(400, "Cannot modify direct message participants");
    }
    if (membership.role !== WorkspaceRole.ADMIN && channel.createdById !== user.id) {
      throw new HttpError(403, "Only an Admin or channel creator can manage members");
    }

    const body: unknown = await request.json();
    const input = channelMemberSchema.parse(body);

    const targetMembership = await prisma.membership.findFirst({
      where: { workspaceId: workspace.id, userId: input.userId },
      include: { user: { select: { id: true, displayName: true, email: true } } },
    });
    if (!targetMembership) throw new HttpError(404, "Workspace member not found");

    const existing = await prisma.channelMember.findUnique({
      where: { channelId_userId: { channelId: channel.id, userId: input.userId } },
    });
    if (!existing) {
      await prisma.$transaction(async (tx) => {
        await tx.channelMember.create({
          data: {
            workspaceId: workspace.id,
            channelId: channel.id,
            userId: input.userId,
          },
        });
        await tx.auditEvent.create({
          data: {
            workspaceId: workspace.id,
            actorType: "USER",
            actorId: user.id,
            requestId,
            action: "CHANNEL_MEMBER_ADDED",
            afterJson: { channelId: channel.id, userId: input.userId },
          },
        });
      });
    }

    return Response.json({
      member: {
        userId: targetMembership.user.id,
        displayName: targetMembership.user.displayName,
        email: targetMembership.user.email,
      },
    });
  });
}

export async function DELETE(request: Request, context: RouteContext) {
  return apiHandler(request, async (requestId) => {
    const { slug, channelSlug } = await context.params;
    const { user, membership, workspace } = await requireWorkspace(slug);
    const channel = await getAccessibleChannel(workspace.id, channelSlug, user.id);

    if (channel.isDirect) {
      throw new HttpError(400, "Cannot modify direct message participants");
    }

    const body: unknown = await request.json();
    const input = channelMemberSchema.parse(body);

    const isSelf = input.userId === user.id;
    const canManage =
      membership.role === WorkspaceRole.ADMIN || channel.createdById === user.id;
    if (!isSelf && !canManage) {
      throw new HttpError(403, "Only an Admin or channel creator can remove members");
    }

    await prisma.$transaction(async (tx) => {
      await tx.channelMember.deleteMany({
        where: { channelId: channel.id, userId: input.userId },
      });
      await tx.auditEvent.create({
        data: {
          workspaceId: workspace.id,
          actorType: "USER",
          actorId: user.id,
          requestId,
          action: "CHANNEL_MEMBER_REMOVED",
          afterJson: { channelId: channel.id, userId: input.userId },
        },
      });
    });

    return Response.json({ ok: true, userId: input.userId });
  });
}

export async function PATCH(request: Request, context: RouteContext) {
  return apiHandler(request, async (requestId) => {
    const { slug, channelSlug } = await context.params;
    const { user, membership, workspace } = await requireWorkspace(slug);
    const channel = await getAccessibleChannel(workspace.id, channelSlug, user.id);

    if (channel.isDirect) {
      throw new HttpError(400, "Cannot modify direct message participants");
    }
    if (membership.role !== WorkspaceRole.ADMIN && channel.createdById !== user.id) {
      throw new HttpError(403, "Only an Admin or channel creator can change moderators");
    }

    const body: unknown = await request.json();
    const input = channelMemberSchema.parse(body);
    const isModerator = Boolean(input.isModerator);

    const existing = await prisma.channelMember.findUnique({
      where: { channelId_userId: { channelId: channel.id, userId: input.userId } },
    });
    if (!existing) {
      await prisma.channelMember.create({
        data: {
          workspaceId: workspace.id,
          channelId: channel.id,
          userId: input.userId,
          isModerator,
        },
      });
    } else {
      await prisma.channelMember.update({
        where: { channelId_userId: { channelId: channel.id, userId: input.userId } },
        data: { isModerator },
      });
    }

    await prisma.auditEvent.create({
      data: {
        workspaceId: workspace.id,
        actorType: "USER",
        actorId: user.id,
        requestId,
        action: "CHANNEL_MODERATOR_UPDATED",
        afterJson: { channelId: channel.id, userId: input.userId, isModerator },
      },
    });

    return Response.json({ ok: true, userId: input.userId, isModerator });
  });
}
