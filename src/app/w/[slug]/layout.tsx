import { WorkspaceRole } from "@prisma/client";
import Link from "next/link";
import type { ReactNode } from "react";
import { notFound, redirect } from "next/navigation";
import { CommandPalette } from "@/app/components/command-palette";
import { LogoutButton } from "@/app/components/logout-button";
import { ThemeToggle } from "@/app/components/theme-toggle";
import { WorkspaceNav } from "@/app/components/workspace-nav";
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
  const initial = context.workspace.name.slice(0, 1).toUpperCase();
  const role = context.membership.role.toLowerCase() as Lowercase<WorkspaceRole>;
  const isAdmin = context.membership.role === WorkspaceRole.ADMIN;
  const channels = await prisma.channel.findMany({
    where: { workspaceId: context.workspace.id },
    orderBy: { createdAt: "asc" },
    select: { id: true, name: true, slug: true, isPrivate: true },
    take: 50,
  });

  return (
    <div className="workspace">
      <aside className="rail glass-rail">
        <div className="rail-brand">
          <Link className="wordmark" href="/">
            <span className="wordmark-mark">M</span> Meridian
          </Link>
        </div>
        <div className="workspace-switcher">
          <div className="workspace-monogram">{initial}</div>
          <div><strong>{context.workspace.name}</strong><span>{role} workspace</span></div>
        </div>
        <WorkspaceNav slug={slug} isAdmin={isAdmin} />
        <div className="rail-bottom">
          <div className="rail-user">
            <div className="avatar">{context.user.displayName.slice(0, 1).toUpperCase()}</div>
            <div><strong>{context.user.displayName}</strong><span>{role}</span></div>
          </div>
          <LogoutButton />
        </div>
      </aside>
      <div className="main-column">
        <header className="topbar glass-header">
          <span className="breadcrumb">{context.workspace.name} <span aria-hidden="true">/</span> Team operations</span>
          <div className="topbar-actions">
            <CommandPalette slug={slug} isAdmin={isAdmin} channels={channels} />
            <span className="topbar-date tabular">{new Intl.DateTimeFormat("en", { dateStyle: "medium" }).format(new Date())}</span>
            <ThemeToggle />
          </div>
        </header>
        {children}
      </div>
    </div>
  );
}
