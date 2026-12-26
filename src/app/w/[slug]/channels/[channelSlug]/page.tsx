import { WorkspaceRole } from "@prisma/client";
import { notFound, redirect } from "next/navigation";
import { ChannelsWorkspace } from "@/app/components/channels-client";
import { HttpError } from "@/lib/errors";
import { prisma } from "@/lib/prisma";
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

  const [channels, readStates] = await Promise.all([
    prisma.channel.findMany({
      where: { workspaceId: context.workspace.id },
      orderBy: { createdAt: "asc" },
      include: {
        _count: {
          select: { messages: { where: { parentId: null, deletedAt: null } } },
        },
      },
    }),
    prisma.channelReadState.findMany({
      where: { workspaceId: context.workspace.id, userId: context.user.id },
      select: { channelId: true, lastReadAt: true },
    }),
  ]);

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
          authorId: { not: context.user.id },
          ...(lastReadAt ? { createdAt: { gt: lastReadAt } } : {}),
        },
      });
    }),
  );

  // Unlimited message history stored in PostgreSQL (no 90-day cutoff).
  const messages = await prisma.message.findMany({
    where: {
      channelId: active.id,
      workspaceId: context.workspace.id,
      parentId: null,
      deletedAt: null,
    },
    orderBy: { createdAt: "asc" },
    include: {
      author: { select: { id: true, displayName: true } },
      _count: { select: { replies: { where: { deletedAt: null } } } },
    },
  });

  const serializedChannels = channels.map((channel, index) => ({
    id: channel.id,
    name: channel.name,
    slug: channel.slug,
    description: channel.description,
    isPrivate: channel.isPrivate,
    createdAt: channel.createdAt.toISOString(),
    messageCount: channel._count.messages,
    unreadCount: unreadCounts[index] ?? 0,
  }));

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
      initialMessages={messages.map((message) => ({
        id: message.id,
        channelId: message.channelId,
        workspaceId: message.workspaceId,
        authorId: message.authorId,
        authorName: message.author.displayName,
        parentId: message.parentId,
        body: message.body,
        replyCount: message._count.replies,
        editedAt: message.editedAt?.toISOString() ?? null,
        createdAt: message.createdAt.toISOString(),
        updatedAt: message.updatedAt.toISOString(),
      }))}
    />
  );
}
