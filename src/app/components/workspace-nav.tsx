"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";
import { LogoutButton } from "@/app/components/logout-button";
import { MeridianIcon } from "@/app/components/meridian-icon";
import { ThemeToggle } from "@/app/components/theme-toggle";

const links = [
  { slug: "overview", label: "Overview", icon: "◫", adminOnly: false },
  { slug: "channels", label: "Channels", icon: "#", adminOnly: false },
  { slug: "board", label: "Board", icon: "▦", adminOnly: false },
  { slug: "inbox", label: "Inbox", icon: "↳", adminOnly: false },
  { slug: "docs", label: "Docs", icon: "▤", adminOnly: false },
  { slug: "audit", label: "Audit", icon: "◷", adminOnly: false },
  { slug: "settings/ai", label: "AI Settings", icon: "⚙", adminOnly: true },
];

export function WorkspaceNav({
  slug,
  isAdmin = false,
  pendingProposals = 0,
}: {
  slug: string;
  isAdmin?: boolean;
  pendingProposals?: number;
}) {
  const pathname = usePathname();
  return (
    <nav aria-label="Workspace navigation" className="nav-list">
      {links
        .filter((link) => !link.adminOnly || isAdmin)
        .map((link) => {
          const href = `/w/${slug}/${link.slug}`;
          const active = pathname === href || pathname.startsWith(`${href}/`);
          return (
            <Link
              className={`nav-link${active ? " active" : ""}`}
              href={href}
              key={link.slug}
              aria-current={active ? "page" : undefined}
              title={link.label}
            >
              <span className="nav-link-inner">
                <span className="nav-icon" aria-hidden="true">
                  {link.icon}
                </span>
                <span className="nav-link-label">{link.label}</span>
              </span>
              {link.slug === "inbox" && pendingProposals > 0 && (
                <span
                  className="pill pill-sapphire tabular nav-link-label"
                  role="status"
                  aria-label={`${pendingProposals} pending proposals`}
                  style={{ padding: "1px 7px", fontSize: 11 }}
                >
                  {pendingProposals}
                </span>
              )}
            </Link>
          );
        })}
    </nav>
  );
}

export function WorkspaceRail({
  slug,
  workspaceName,
  role,
  userDisplayName,
  isAdmin,
  pendingProposals,
  channels,
}: {
  slug: string;
  workspaceName: string;
  role: string;
  userDisplayName: string;
  isAdmin: boolean;
  pendingProposals: number;
  channels: Array<{ id: string; name: string; slug: string; isPrivate: boolean }>;
}) {
  const pathname = usePathname();
  const [collapsed, setCollapsed] = useState(false);
  const userInitial = userDisplayName.slice(0, 1).toUpperCase();

  return (
    <aside
      aria-label="Workspace navigation"
      className={`rail glass-rail${collapsed ? " collapsed" : ""}`}
    >
      <div className="rail-top-group">
        <div className="rail-switcher-row">
          <Link
            href={`/w/${slug}/overview`}
            className="workspace-switcher"
            aria-label={`Workspace ${workspaceName}`}
          >
            <span className="workspace-switcher-left">
              <MeridianIcon size={24} />
              <span className="workspace-switcher-text" style={{ minWidth: 0 }}>
                <strong>{workspaceName}</strong>
                <span className="workspace-role-pill">{role}</span>
              </span>
            </span>
          </Link>

          <button
            type="button"
            className="rail-collapse-btn"
            onClick={() => setCollapsed((prev) => !prev)}
            aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
            title={collapsed ? "Expand sidebar" : "Collapse sidebar"}
          >
            <span aria-hidden="true">{collapsed ? "⇥" : "⇤"}</span>
          </button>
        </div>

        <WorkspaceNav
          slug={slug}
          isAdmin={isAdmin}
          pendingProposals={pendingProposals}
        />

        <div className="rail-channels-wrap">
          <div className="channels-sidebar-head">
            <span className="rail-label" style={{ margin: 0 }}>
              Channels
            </span>
            <Link
              href={`/w/${slug}/channels`}
              aria-label="All channels"
              style={{ color: "var(--muted)", fontSize: 13 }}
              title="Open channels"
            >
              +
            </Link>
          </div>
          <div className="rail-channels-scroll">
            {channels.map((channel) => {
              const href = `/w/${slug}/channels/${channel.slug}`;
              const active = pathname === href;
              return (
                <Link
                  key={channel.id}
                  href={href}
                  className={`channel-link${active ? " active" : ""}`}
                >
                  <span className="channel-link-name">
                    <span aria-hidden="true">
                      {channel.isPrivate ? "🔒" : "#"}
                    </span>
                    <span>{channel.name}</span>
                  </span>
                </Link>
              );
            })}
          </div>
        </div>
      </div>

      <div className="rail-bottom">
        <div className="rail-bottom-capsule">
          <div className="rail-user">
            <div className="avatar">{userInitial}</div>
            <div className="rail-user-meta" style={{ minWidth: 0 }}>
              <strong>{userDisplayName}</strong>
              <span>{role}</span>
            </div>
          </div>
          <ThemeToggle />
        </div>
        <LogoutButton />
      </div>
    </aside>
  );
}
