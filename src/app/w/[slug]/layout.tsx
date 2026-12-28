import { WorkspaceRole } from "@prisma/client";
import type { ReactNode } from "react";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { CommandPalette } from "@/app/components/command-palette";
import { DemoBanner } from "@/app/components/demo-banner";
import { WaveBackdrop } from "@/app/components/wave-backdrop";
import { WorkspaceBreadcrumbLabel } from "@/app/components/workspace-breadcrumb-label";
import { MobileWorkspaceDrawer, WorkspaceRail } from "@/app/components/workspace-nav";
import { accessibleChannelsWhere } from "@/lib/channel-access";
import { channelDisplayName } from "@/lib/channels";
import { isDemoMode } from "@/lib/demo-mode";
import { HttpError } from "@/lib/errors";
import { prisma } from "@/lib/prisma";
import { listOnlineUserIds, touchPresence } from "@/lib/presence";
import { requireWorkspace } from "@/lib/tenant";

type Props = {
  children: ReactNode;
  params: Promise<{ slug: string }>;
};

export default async function WorkspaceLayout({ children, params }: Props) {
  const { slug } = await params;
  let context: Awaited<ReturnType<typeof requireWorkspace>>;
  try {
    context = await requireWorkspace(slug);
  } catch (error) {
    if (error instanceof HttpError && error.status === 401) redirect("/login");
    if (error instanceof HttpError && error.status === 404) notFound();
    throw error;
  }

  const role = context.membership.role.toLowerCase() as Lowercase<WorkspaceRole>;
  const isAdmin = context.membership.role === WorkspaceRole.ADMIN;
  const demoMode = isDemoMode();

  await touchPresence(context.workspace.id, context.user.id);

  const [rawChannels, pendingProposals, unreadMentions, memberCount, onlineUserIds, readStates] = await Promise.all([
    prisma.channel.findMany({
      where: accessibleChannelsWhere(context.workspace.id, context.user.id),
      orderBy: { createdAt: "asc" },
      include: {
        members: {
          include: {
            user: { select: { id: true, displayName: true } },
          },
        },
      },
      take: 80,
    }),
    prisma.agentProposal.count({
      where: { workspaceId: context.workspace.id, status: "PENDING" },
    }),
    prisma.messageMention.count({
      where: { workspaceId: context.workspace.id, userId: context.user.id, readAt: null },
    }),
    prisma.membership.count({
      where: { workspaceId: context.workspace.id },
    }),
    listOnlineUserIds(context.workspace.id),
    prisma.channelReadState.findMany({
      where: { userId: context.user.id },
      select: { channelId: true, lastReadAt: true },
    }),
  ]);

  const readAtByChannel = new Map(readStates.map((r) => [r.channelId, r.lastReadAt]));
  const unreadCounts = await Promise.all(
    rawChannels.map(async (ch) => {
      const lastReadAt = readAtByChannel.get(ch.id);
      if (!lastReadAt) return [ch.id, 0] as const;
      const count = await prisma.message.count({
        where: {
          channelId: ch.id,
          parentId: null,
          authorId: { not: context.user.id },
          createdAt: { gt: lastReadAt },
        },
      });
      return [ch.id, count] as const;
    }),
  );
  const unreadByChannel = new Map(unreadCounts);

  const channels = rawChannels.map((ch) => {
    const members = ch.members.map((m) => ({
      userId: m.user.id,
      displayName: m.user.displayName,
    }));
    const otherMembers = members.filter((m) => m.userId !== context.user.id);
    return {
      id: ch.id,
      name: ch.name,
      slug: ch.slug,
      isPrivate: ch.isPrivate,
      isDirect: ch.isDirect,
      displayName: channelDisplayName({ name: ch.name, isDirect: ch.isDirect, members }, context.user.id),
      otherUserId: ch.isDirect && otherMembers.length === 1 ? otherMembers[0].userId : undefined,
      unreadCount: unreadByChannel.get(ch.id) ?? 0,
    };
  });

  const userInitial = context.user.displayName.slice(0, 1).toUpperCase();

  return (
    <div className="workspace-frame wave-stage">
      <WaveBackdrop />
      <div className="workspace">
        <WorkspaceRail
          slug={slug}
          workspaceName={context.workspace.name}
          role={role}
          userDisplayName={context.user.displayName}
          isAdmin={isAdmin}
          pendingProposals={pendingProposals}
          unreadMentions={unreadMentions}
          channels={channels}
          onlineUserIds={onlineUserIds}
        />
        <div className="main-column">
          <header className="topbar">
            <div className="topbar-left">
              <MobileWorkspaceDrawer
                slug={slug}
                workspaceName={context.workspace.name}
                role={role}
                userDisplayName={context.user.displayName}
                isAdmin={isAdmin}
                pendingProposals={pendingProposals}
                unreadMentions={unreadMentions}
                channels={channels}
                onlineUserIds={onlineUserIds}
              />
              <span className="breadcrumb">
                <svg className="breadcrumb-home-icon" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="M3 10.5 12 3l9 7.5V20a1 1 0 0 1-1 1h-5.5v-6.5h-5V21H4a1 1 0 0 1-1-1z" />
                </svg>
                <span className="breadcrumb-sep" aria-hidden="true">/</span>
                <strong>{context.workspace.name}</strong>
                <span className="breadcrumb-tail" aria-hidden="true">/</span>
                <WorkspaceBreadcrumbLabel slug={slug} />
              </span>
            </div>
            <div className="topbar-actions">
              <CommandPalette slug={slug} isAdmin={isAdmin} channels={channels} />
              <Link href={`/w/${slug}/settings/members`} className="topbar-members tabular" title="View workspace members">
                <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" />
                  <circle cx="9" cy="7" r="4" />
                  <path d="M22 21v-2a4 4 0 0 0-3-3.87" />
                  <path d="M16 3.13a4 4 0 0 1 0 7.75" />
                </svg>
                {memberCount} {memberCount === 1 ? "member" : "members"}
              </Link>
              <span className="avatar" title={context.user.displayName} aria-hidden="true">
                {userInitial}
              </span>
            </div>
          </header>
          {demoMode && <DemoBanner />}
          {children}
        </div>
      </div>
    </div>
  );
}
