import { WorkspaceRole } from "@prisma/client";
import { redirect } from "next/navigation";
import { ChannelsWorkspace } from "@/app/components/channels-client";
import { accessibleChannelsWhere } from "@/lib/channel-access";
import { HttpError } from "@/lib/errors";
import { prisma } from "@/lib/prisma";
import { listOnlineUserIds } from "@/lib/presence";
import { requireWorkspace } from "@/lib/tenant";

type Props = { params: Promise<{ slug: string }> };

export default async function ChannelsIndexPage({ params }: Props) {
  const { slug } = await params;
  let context: Awaited<ReturnType<typeof requireWorkspace>>;
  try {
    context = await requireWorkspace(slug);
  } catch (error) {
    if (error instanceof HttpError && error.status === 401) redirect("/login");
    throw error;
  }

  const [firstChannel, memberships, onlineUserIds] = await Promise.all([
    prisma.channel.findFirst({
      where: accessibleChannelsWhere(context.workspace.id, context.user.id),
      orderBy: { createdAt: "asc" },
      select: { slug: true },
    }),
    prisma.membership.findMany({
      where: { workspaceId: context.workspace.id },
      include: { user: { select: { id: true, displayName: true, email: true } } },
      orderBy: { user: { displayName: "asc" } },
    }),
    listOnlineUserIds(context.workspace.id),
  ]);

  if (firstChannel) {
    redirect(`/w/${slug}/channels/${firstChannel.slug}`);
  }

  return (
    <ChannelsWorkspace
      slug={slug}
      currentUserId={context.user.id}
      currentUserName={context.user.displayName}
      isAdmin={context.membership.role === WorkspaceRole.ADMIN}
      canPost={context.membership.role !== WorkspaceRole.VIEWER}
      initialChannels={[]}
      activeChannel={null}
      initialMessages={[]}
      workspaceMembers={memberships.map((m) => ({
        userId: m.user.id,
        displayName: m.user.displayName,
        email: m.user.email,
        role: m.role,
      }))}
      initialOnlineUserIds={onlineUserIds}
    />
  );
}
