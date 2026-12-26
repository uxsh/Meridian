import { WorkspaceRole } from "@prisma/client";
import { redirect } from "next/navigation";
import { ChannelsWorkspace } from "@/app/components/channels-client";
import { HttpError } from "@/lib/errors";
import { prisma } from "@/lib/prisma";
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

  const firstChannel = await prisma.channel.findFirst({
    where: { workspaceId: context.workspace.id },
    orderBy: { createdAt: "asc" },
    select: { slug: true },
  });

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
    />
  );
}
