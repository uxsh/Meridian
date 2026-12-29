import { WorkspaceRole } from "@prisma/client";
import { notFound, redirect } from "next/navigation";
import { ChannelsWorkspace } from "@/app/components/channels-client";
import { accessibleChannelsWhere } from "@/lib/channel-access";
import { aggregateReactions, channelDisplayName } from "@/lib/channels";
import { HttpError } from "@/lib/errors";
import { prisma } from "@/lib/prisma";
import { listOnlineUserIds, touchPresence } from "@/lib/presence";
import { maybeTriggerSchedulerTick } from "@/lib/scheduler";
import { requireWorkspace } from "@/lib/tenant";

type Props = { params: Promise<{ slug: string; channelSlug: string }> };

export default async function ChannelDetailPage({ params }: Props) {
  const { slug, channelSlug } = await params;
  let context: Awaited<ReturnType<typeof requireWorkspace>>;
  try {
    context = await requireWorkspace(slug);
  } catch (error) {
    if (error instanceof HttpError && error.status === 401) redirect("/login");
    throw error;
  }

  await touchPresence(context.workspace.id, context.user.id);
  maybeTriggerSchedulerTick(context.workspace.id);

  const visibleFilter = {
    OR: [{ deliverAt: null }, { deliveredAt: { not: null } }],
  };

  const [channels, readStates, memberships, onlineUserIds, savedRows] = await Promise.all([
    prisma.channel.findMany({
      where: accessibleChannelsWhere(context.workspace.id, context.user.id),
      orderBy: { createdAt: "asc" },
      include: {
        members: {
          include: {
            user: { select: { id: true, displayName: true, email: true } },
          },
        },
        _count: {
          select: { messages: { where: { parentId: null, deletedAt: null, ...visibleFilter } } },
        },
      },
    }),
    prisma.channelReadState.findMany({
      where: { workspaceId: context.workspace.id, userId: context.user.id },
      select: { channelId: true, lastReadAt: true },
    }),
    prisma.membership.findMany({
      where: { workspaceId: context.workspace.id },
      include: { user: { select: { id: true, displayName: true, email: true } } },
      orderBy: { user: { displayName: "asc" } },
    }),
    listOnlineUserIds(context.workspace.id),
    prisma.savedItem.findMany({
      where: { workspaceId: context.workspace.id, userId: context.user.id, messageId: { not: null } },
      select: { messageId: true },
    }),
  ]);

  const savedSet = new Set(
    savedRows.map((row) => row.messageId).filter((id): id is string => Boolean(id)),
  );

  const active = channels.find((channel) => channel.slug === channelSlug);
  if (!active) notFound();

  const readMap = new Map(readStates.map((row) => [row.channelId, row.lastReadAt]));
  const unreadCounts = await Promise.all(
    channels.map((channel) => {
      if (channel.id === active.id) return Promise.resolve(0);
      const lastReadAt = readMap.get(channel.id);
      return prisma.message.count({
        where: {
          channelId: channel.id,
          workspaceId: context.workspace.id,
          parentId: null,
          deletedAt: null,
          ...visibleFilter,
          authorId: { not: context.user.id },
          ...(lastReadAt ? { createdAt: { gt: lastReadAt } } : {}),
        },
      });
    }),
  );

  const PAGE_LIMIT = 50;
  const rawMessages = await prisma.message.findMany({
    where: {
      channelId: active.id,
      workspaceId: context.workspace.id,
      parentId: null,
      deletedAt: null,
      ...visibleFilter,
    },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    take: PAGE_LIMIT + 1,
    include: {
      author: { select: { id: true, displayName: true } },
      reactions: { select: { emoji: true, userId: true } },
      _count: { select: { replies: { where: { deletedAt: null, ...visibleFilter } } } },
    },
  });

  const hasMore = rawMessages.length > PAGE_LIMIT;
  const descPage = hasMore ? rawMessages.slice(0, PAGE_LIMIT) : rawMessages;
  const oldestInPage = descPage[descPage.length - 1];
  const initialNextCursor =
    hasMore && oldestInPage
      ? Buffer.from(
          JSON.stringify({
            createdAt: oldestInPage.createdAt.toISOString(),
            id: oldestInPage.id,
          }),
          "utf8",
        ).toString("base64url")
      : null;
  const messages = [...descPage].reverse();

  const serializedChannels = channels.map((channel, index) => {
    const members = channel.members.map((m) => ({
      userId: m.user.id,
      displayName: m.user.displayName,
      email: m.user.email,
      isModerator: m.isModerator,
    }));
    return {
      id: channel.id,
      name: channel.name,
      slug: channel.slug,
      description: channel.description,
      topic: channel.topic,
      canvas: channel.canvas,
      isPrivate: channel.isPrivate,
      isDirect: channel.isDirect,
      isAnnouncement: channel.isAnnouncement,
      readOnlyForViewers: channel.readOnlyForViewers,
      retentionDays: channel.retentionDays,
      archivedAt: channel.archivedAt?.toISOString() ?? null,
      displayName: channelDisplayName(
        { name: channel.name, isDirect: channel.isDirect, members },
        context.user.id,
      ),
      memberIds: members.map((m) => m.userId),
      members,
      createdAt: channel.createdAt.toISOString(),
      messageCount: channel._count.messages,
      unreadCount: unreadCounts[index] ?? 0,
    };
  });

  const activeSerialized = serializedChannels.find((c) => c.id === active.id) ?? null;

  return (
    <ChannelsWorkspace
      key={active.id}
      slug={slug}
      currentUserId={context.user.id}
      currentUserName={context.user.displayName}
      isAdmin={context.membership.role === WorkspaceRole.ADMIN}
      canPost={context.membership.role !== WorkspaceRole.VIEWER}
      initialChannels={serializedChannels}
      activeChannel={activeSerialized}
      activeChannelCreatedById={active.createdById}
      workspaceMembers={memberships.map((m) => ({
        userId: m.user.id,
        displayName: m.user.displayName,
        email: m.user.email,
        role: m.role,
      }))}
      initialOnlineUserIds={onlineUserIds}
      initialHasMore={hasMore}
      initialNextCursor={initialNextCursor}
      initialMessages={messages.map((message) => ({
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
        forwardedFromId: message.forwardedFromId ?? null,
        forwardedAuthorName: message.forwardedAuthorName ?? null,
        forwardedChannelName: message.forwardedChannelName ?? null,
        deliverAt: message.deliverAt?.toISOString() ?? null,
        deliveredAt: message.deliveredAt?.toISOString() ?? null,
        saved: savedSet.has(message.id),
        reactions: aggregateReactions(message.reactions, context.user.id),
        editedAt: message.editedAt?.toISOString() ?? null,
        createdAt: message.createdAt.toISOString(),
        updatedAt: message.updatedAt.toISOString(),
      }))}
    />
  );
}
