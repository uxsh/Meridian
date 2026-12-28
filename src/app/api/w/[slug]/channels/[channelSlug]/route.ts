import { WorkspaceRole } from "@prisma/client";
import { apiHandler } from "@/lib/api";
import { getAccessibleChannel } from "@/lib/channel-access";
import { HttpError } from "@/lib/errors";
import { publishWorkspaceEvent } from "@/lib/events";
import { prisma } from "@/lib/prisma";
import { requireWorkspace } from "@/lib/tenant";
import { channelUpdateSchema } from "@/lib/validation";
import { dispatchWorkspaceWebhooks } from "@/lib/webhooks";

type RouteContext = { params: Promise<{ slug: string; channelSlug: string }> };

export async function GET(request: Request, context: RouteContext) {
  return apiHandler(request, async () => {
    const { slug, channelSlug } = await context.params;
    const { user, workspace } = await requireWorkspace(slug);
    const channel = await getAccessibleChannel(workspace.id, channelSlug, user.id);

    const pins = await prisma.message.findMany({
      where: {
        workspaceId: workspace.id,
        channelId: channel.id,
        deletedAt: null,
        pinnedAt: { not: null },
      },
      orderBy: { pinnedAt: "desc" },
      include: { author: { select: { id: true, displayName: true } } },
    });

    return Response.json({
      channel: {
        id: channel.id,
        name: channel.name,
        slug: channel.slug,
        description: channel.description,
        topic: channel.topic ?? "",
        canvas: channel.canvas ?? "",
        isPrivate: channel.isPrivate,
        isDirect: channel.isDirect,
        isAnnouncement: Boolean(channel.isAnnouncement),
        readOnlyForViewers: Boolean(channel.readOnlyForViewers),
        retentionDays: channel.retentionDays ?? null,
        archivedAt: channel.archivedAt?.toISOString() ?? null,
      },
      pins: pins.map((p) => ({
        id: p.id,
        authorName: p.author.displayName,
        body: p.body,
        pinnedAt: p.pinnedAt?.toISOString() ?? null,
        createdAt: p.createdAt.toISOString(),
      })),
    });
  });
}

export async function PATCH(request: Request, context: RouteContext) {
  return apiHandler(request, async (requestId) => {
    const { slug, channelSlug } = await context.params;
    const { user, membership, workspace } = await requireWorkspace(slug);
    const channel = await getAccessibleChannel(workspace.id, channelSlug, user.id);

    const cm = await prisma.channelMember.findUnique({
      where: { channelId_userId: { channelId: channel.id, userId: user.id } },
      select: { isModerator: true },
    });
    const isAdmin = membership.role === WorkspaceRole.ADMIN;
    const isModerator = Boolean(cm?.isModerator) || channel.createdById === user.id;

    const body: unknown = await request.json();
    const input = channelUpdateSchema.parse(body);

    const changingGovernance =
      input.isAnnouncement !== undefined ||
      input.readOnlyForViewers !== undefined ||
      input.retentionDays !== undefined ||
      input.archived !== undefined;

    if (changingGovernance && !isAdmin && !isModerator) {
      throw new HttpError(403, "Only an Admin or channel moderator can change channel rules.");
    }
    if (membership.role === WorkspaceRole.VIEWER) {
      throw new HttpError(403, "Viewers cannot edit channel details.");
    }

    const updated = await prisma.channel.update({
      where: { id: channel.id },
      data: {
        ...(input.topic !== undefined ? { topic: input.topic } : {}),
        ...(input.description !== undefined ? { description: input.description } : {}),
        ...(input.canvas !== undefined ? { canvas: input.canvas } : {}),
        ...(input.isAnnouncement !== undefined ? { isAnnouncement: input.isAnnouncement } : {}),
        ...(input.readOnlyForViewers !== undefined
          ? { readOnlyForViewers: input.readOnlyForViewers }
          : {}),
        ...(input.retentionDays !== undefined ? { retentionDays: input.retentionDays } : {}),
        ...(input.archived !== undefined
          ? { archivedAt: input.archived ? new Date() : null }
          : {}),
      },
    });

    const audit = await prisma.auditEvent.create({
      data: {
        workspaceId: workspace.id,
        actorType: "USER",
        actorId: user.id,
        requestId,
        action: "CHANNEL_UPDATED",
        afterJson: {
          channelId: updated.id,
          slug: updated.slug,
          archived: Boolean(updated.archivedAt),
          isAnnouncement: updated.isAnnouncement,
          readOnlyForViewers: updated.readOnlyForViewers,
          retentionDays: updated.retentionDays,
        },
      },
    });

    await publishWorkspaceEvent(workspace.id, {
      id: audit.id,
      action: "CHANNEL_UPDATED",
      createdAt: audit.createdAt.toISOString(),
      channelId: updated.id,
      channelUpdate: {
        channelId: updated.id,
        slug: updated.slug,
        topic: updated.topic,
        archivedAt: updated.archivedAt?.toISOString() ?? null,
        isAnnouncement: updated.isAnnouncement,
        readOnlyForViewers: updated.readOnlyForViewers,
      },
    });

    void dispatchWorkspaceWebhooks(workspace.id, "CHANNEL_UPDATED", {
      channelId: updated.id,
      slug: updated.slug,
      archived: Boolean(updated.archivedAt),
      isAnnouncement: updated.isAnnouncement,
    });

    return Response.json({
      channel: {
        id: updated.id,
        name: updated.name,
        slug: updated.slug,
        description: updated.description,
        topic: updated.topic,
        canvas: updated.canvas,
        isPrivate: updated.isPrivate,
        isDirect: updated.isDirect,
        isAnnouncement: updated.isAnnouncement,
        readOnlyForViewers: updated.readOnlyForViewers,
        retentionDays: updated.retentionDays,
        archivedAt: updated.archivedAt?.toISOString() ?? null,
      },
    });
  });
}
