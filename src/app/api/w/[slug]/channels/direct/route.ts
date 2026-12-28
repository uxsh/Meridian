import { createHash } from "node:crypto";
import { apiHandler } from "@/lib/api";
import { channelDisplayName } from "@/lib/channels";
import { HttpError } from "@/lib/errors";
import { prisma } from "@/lib/prisma";
import { requireWorkspace } from "@/lib/tenant";
import { directChannelSchema } from "@/lib/validation";

type RouteContext = { params: Promise<{ slug: string }> };

export async function POST(request: Request, context: RouteContext) {
  return apiHandler(request, async (requestId) => {
    const { slug } = await context.params;
    const { user, workspace } = await requireWorkspace(slug);
    const body: unknown = await request.json();
    const input = directChannelSchema.parse(body);

    const participantIds = [...new Set([user.id, ...input.memberIds])].sort();
    if (participantIds.length < 2) {
      throw new HttpError(400, "Select at least one other workspace member");
    }

    const memberships = await prisma.membership.findMany({
      where: { workspaceId: workspace.id, userId: { in: participantIds } },
      include: { user: { select: { id: true, displayName: true, email: true } } },
    });
    if (memberships.length !== participantIds.length) {
      throw new HttpError(404, "One or more workspace members were not found");
    }

    const rawKey = participantIds.join("-");
    const dmSlug =
      rawKey.length <= 58
        ? `dm-${rawKey}`
        : `dm-${createHash("sha256").update(rawKey).digest("hex").slice(0, 24)}`;

    const existing = await prisma.channel.findFirst({
      where: { workspaceId: workspace.id, slug: dmSlug },
      include: {
        members: {
          include: {
            user: { select: { id: true, displayName: true, email: true } },
          },
        },
        _count: {
          select: { messages: { where: { parentId: null, deletedAt: null } } },
        },
      },
    });

    if (existing) {
      const members = existing.members.map((m) => ({
        userId: m.user.id,
        displayName: m.user.displayName,
        email: m.user.email,
      }));
      return Response.json({
        channel: {
          id: existing.id,
          name: existing.name,
          slug: existing.slug,
          description: existing.description,
          isPrivate: true,
          isDirect: true,
          displayName: channelDisplayName({ name: existing.name, isDirect: true, members }, user.id),
          memberIds: members.map((m) => m.userId),
          members,
          createdAt: existing.createdAt.toISOString(),
          messageCount: existing._count.messages,
          unreadCount: 0,
        },
      });
    }

    const members = memberships.map((m) => ({
      userId: m.user.id,
      displayName: m.user.displayName,
      email: m.user.email,
    }));
    const dmName = members.map((m) => m.displayName).join(", ").slice(0, 64);

    const created = await prisma.$transaction(async (tx) => {
      const channel = await tx.channel.create({
        data: {
          workspaceId: workspace.id,
          name: dmName,
          slug: dmSlug,
          description: "",
          isPrivate: true,
          isDirect: true,
          createdById: user.id,
        },
      });
      for (const participantId of participantIds) {
        await tx.channelMember.create({
          data: {
            workspaceId: workspace.id,
            channelId: channel.id,
            userId: participantId,
          },
        });
      }
      await tx.auditEvent.create({
        data: {
          workspaceId: workspace.id,
          actorType: "USER",
          actorId: user.id,
          requestId,
          action: "DM_CREATED",
          afterJson: { channelId: channel.id, slug: channel.slug },
        },
      });
      return channel;
    });

    return Response.json(
      {
        channel: {
          id: created.id,
          name: created.name,
          slug: created.slug,
          description: created.description,
          isPrivate: true,
          isDirect: true,
          displayName: channelDisplayName({ name: created.name, isDirect: true, members }, user.id),
          memberIds: participantIds,
          members,
          createdAt: created.createdAt.toISOString(),
          messageCount: 0,
          unreadCount: 0,
        },
      },
      { status: 201 },
    );
  });
}
