"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";
import { LogoutButton } from "@/app/components/logout-button";
import { MeridianIcon } from "@/app/components/meridian-icon";
import { ThemeToggle } from "@/app/components/theme-toggle";

function NavSvg({ slug }: { slug: string }) {
  switch (slug) {
    case "overview":
      return (
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
          <rect x="3" y="3" width="7" height="7" rx="2" />
          <rect x="14" y="3" width="7" height="7" rx="2" />
          <rect x="14" y="14" width="7" height="7" rx="2" />
          <rect x="3" y="14" width="7" height="7" rx="2" />
        </svg>
      );
    case "channels":
      return (
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
          <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />
        </svg>
      );
    case "board":
      return (
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
          <rect x="3" y="4" width="5" height="16" rx="1.5" />
          <rect x="9.5" y="4" width="5" height="11" rx="1.5" />
          <rect x="16" y="4" width="5" height="14" rx="1.5" />
        </svg>
      );
    case "inbox":
      return (
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
          <polyline points="22 12 16 12 14 15 10 15 8 12 2 12" />
          <path d="M5.45 5.11 2 12v6a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-6l-3.45-6.89A2 2 0 0 0 16.76 4H7.24a2 2 0 0 0-1.79 1.11z" />
        </svg>
      );
    case "docs":
      return (
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
          <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
          <polyline points="14 2 14 8 20 8" />
          <line x1="8" y1="13" x2="16" y2="13" />
          <line x1="8" y1="17" x2="13" y2="17" />
        </svg>
      );
    case "audit":
      return (
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
          <path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8" />
          <path d="M3 3v5h5" />
          <path d="M12 7v5l3 2" />
        </svg>
      );
    case "settings/members":
      return (
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
          <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" />
          <circle cx="9" cy="7" r="4" />
          <path d="M22 21v-2a4 4 0 0 0-3-3.87" />
          <path d="M16 3.13a4 4 0 0 1 0 7.75" />
        </svg>
      );
    default:
      return (
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
          <circle cx="12" cy="12" r="3" />
          <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9c.26.604.852.997 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" />
        </svg>
      );
  }
}

const links = [
  { slug: "overview", label: "Overview", adminOnly: false },
  { slug: "channels", label: "Channels", adminOnly: false },
  { slug: "board", label: "Board", adminOnly: false },
  { slug: "inbox", label: "Inbox", adminOnly: false },
  { slug: "docs", label: "Docs", adminOnly: false },
  { slug: "audit", label: "Activity", adminOnly: false },
  { slug: "settings/members", label: "Members", adminOnly: false },
  { slug: "settings/ai", label: "AI Settings", adminOnly: true },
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
                  <NavSvg slug={link.slug} />
                </span>
                <span className="nav-link-label">{link.label}</span>
              </span>
              {link.slug === "inbox" && pendingProposals > 0 && (
                <span
                  className="nav-badge tabular"
                  role="status"
                  aria-label={`${pendingProposals} pending proposals`}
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
  onlineUserIds = [],
}: {
  slug: string;
  workspaceName: string;
  role: string;
  userDisplayName: string;
  isAdmin: boolean;
  pendingProposals: number;
  channels: Array<{
    id: string;
    name: string;
    slug: string;
    isPrivate: boolean;
    isDirect?: boolean;
    displayName?: string;
    otherUserId?: string;
  }>;
  onlineUserIds?: string[];
}) {
  const pathname = usePathname();
  const [collapsed, setCollapsed] = useState(false);
  const userInitial = userDisplayName.slice(0, 1).toUpperCase();
  const onlineSet = new Set(onlineUserIds);
  const roomChannels = channels.filter((c) => !c.isDirect);
  const directChannels = channels.filter((c) => c.isDirect);

  return (
    <aside
      aria-label="Workspace navigation"
      className={`rail${collapsed ? " collapsed" : ""}`}
    >
      <div className="rail-top-group">
        <div className="rail-switcher-row">
          <Link
            href={`/w/${slug}/overview`}
            className="workspace-switcher"
            aria-label={`Workspace ${workspaceName}`}
          >
            <span className="workspace-switcher-left">
              <MeridianIcon size={28} />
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
            {collapsed ? (
              <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <polyline points="9 18 15 12 9 6" />
              </svg>
            ) : (
              <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <polyline points="15 18 9 12 15 6" />
              </svg>
            )}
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
              style={{ color: "var(--muted)", fontSize: 15, lineHeight: 1 }}
              title="Open channels"
            >
              +
            </Link>
          </div>
          <div className="rail-channels-scroll">
            {roomChannels.map((channel) => {
              const href = `/w/${slug}/channels/${channel.slug}`;
              const active = pathname === href;
              return (
                <Link
                  key={channel.id}
                  href={href}
                  className={`channel-link${active ? " active" : ""}`}
                >
                  <span className="channel-link-name">
                    {channel.isPrivate ? (
                      <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" style={{ opacity: 0.78, flexShrink: 0 }}>
                        <rect x="3" y="11" width="18" height="11" rx="2" />
                        <path d="M7 11V7a5 5 0 0 1 10 0v4" />
                      </svg>
                    ) : (
                      <span aria-hidden="true" style={{ opacity: 0.7 }}>#</span>
                    )}
                    <span>{channel.name}</span>
                  </span>
                </Link>
              );
            })}

            {directChannels.length > 0 && (
              <>
                <div className="channels-sidebar-head" style={{ marginTop: 10 }}>
                  <span className="rail-label" style={{ margin: 0 }}>
                    Direct messages
                  </span>
                </div>
                {directChannels.map((dm) => {
                  const href = `/w/${slug}/channels/${dm.slug}`;
                  const active = pathname === href;
                  const isOnline = dm.otherUserId ? onlineSet.has(dm.otherUserId) : false;
                  return (
                    <Link
                      key={dm.id}
                      href={href}
                      className={`channel-link${active ? " active" : ""}`}
                    >
                      <span className="channel-link-name">
                        <span
                          aria-hidden="true"
                          style={{
                            width: 7,
                            height: 7,
                            borderRadius: "50%",
                            flexShrink: 0,
                            background: isOnline ? "var(--status-approved)" : "var(--muted)",
                            opacity: isOnline ? 1 : 0.45,
                          }}
                        />
                        <span>{dm.displayName ?? dm.name}</span>
                      </span>
                    </Link>
                  );
                })}
              </>
            )}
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
