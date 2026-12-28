import { HttpError } from "@/lib/errors";
import { prisma } from "@/lib/prisma";

export function accessibleChannelsWhere(workspaceId: string, userId: string) {
  return {
    workspaceId,
    OR: [
      { isPrivate: false, isDirect: false },
      { members: { some: { userId } } },
    ],
  };
}

export async function getAccessibleChannel(
  workspaceId: string,
  channelSlug: string,
  userId: string,
) {
  const channel = await prisma.channel.findFirst({
    where: {
      workspaceId,
      slug: channelSlug,
    },
    include: {
      members: {
        include: {
          user: { select: { id: true, displayName: true, email: true } },
        },
      },
    },
  });
  if (!channel) throw new HttpError(404, "Channel not found");
  const restricted = channel.isPrivate || channel.isDirect;
  if (restricted) {
    const isMember = channel.members.some((m) => m.userId === userId);
    if (!isMember) throw new HttpError(404, "Channel not found");
  }
  return channel;
}

export async function listAccessibleChannelIds(
  workspaceId: string,
  userId: string,
): Promise<Set<string>> {
  const rows = await prisma.channel.findMany({
    where: accessibleChannelsWhere(workspaceId, userId),
    select: { id: true },
  });
  return new Set(rows.map((r) => r.id));
}
