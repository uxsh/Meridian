import { WorkspaceRole } from "@prisma/client";
import type { ReactNode } from "react";
import { notFound, redirect } from "next/navigation";
import { CommandPalette } from "@/app/components/command-palette";
import { WorkspaceRail } from "@/app/components/workspace-nav";
import { HttpError } from "@/lib/errors";
import { prisma } from "@/lib/prisma";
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

  const [channels, pendingProposals, memberCount] = await Promise.all([
    prisma.channel.findMany({
      where: { workspaceId: context.workspace.id },
      orderBy: { createdAt: "asc" },
      select: { id: true, name: true, slug: true, isPrivate: true },
      take: 50,
    }),
    prisma.agentProposal.count({
      where: { workspaceId: context.workspace.id, status: "PENDING" },
    }),
    prisma.membership.count({
      where: { workspaceId: context.workspace.id },
    }),
  ]);

  return (
    <div className="workspace">
      <WorkspaceRail
        slug={slug}
        workspaceName={context.workspace.name}
        role={role}
        userDisplayName={context.user.displayName}
        isAdmin={isAdmin}
        pendingProposals={pendingProposals}
        channels={channels}
      />
      <div className="main-column">
        <header className="topbar glass-header">
          <span className="breadcrumb">
            {context.workspace.name} <span aria-hidden="true">·</span> Team workspace
          </span>
          <div className="topbar-actions">
            <CommandPalette slug={slug} isAdmin={isAdmin} channels={channels} />
            <span className="topbar-date tabular">
              {memberCount} {memberCount === 1 ? "member" : "members"}
            </span>
          </div>
        </header>
        {children}
      </div>
    </div>
  );
}
