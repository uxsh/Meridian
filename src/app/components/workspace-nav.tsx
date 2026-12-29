"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { LogoutButton } from "@/app/components/logout-button";
import { MeridianIcon } from "@/app/components/meridian-icon";
import { ThemeToggle } from "@/app/components/theme-toggle";
import { useFocusTrap } from "@/app/components/use-focus-trap";

function NavSvg({ slug }: { slug: string }) {
  switch (slug) {
    case "overview":
      return (
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.85" strokeLinecap="round" strokeLinejoin="round">
          <path d="M3 10.5 12 3l9 7.5V20a1 1 0 0 1-1 1h-5.5v-6.5h-5V21H4a1 1 0 0 1-1-1z" />
        </svg>
      );
    case "channels":
      return (
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.85" strokeLinecap="round" strokeLinejoin="round">
          <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />
        </svg>
      );
    case "board":
      return (
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.85" strokeLinecap="round" strokeLinejoin="round">
          <rect x="3" y="4" width="5" height="16" rx="1.5" />
          <rect x="9.5" y="4" width="5" height="11" rx="1.5" />
          <rect x="16" y="4" width="5" height="14" rx="1.5" />
        </svg>
      );
    case "inbox":
      return (
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.85" strokeLinecap="round" strokeLinejoin="round">
          <polyline points="22 12 16 12 14 15 10 15 8 12 2 12" />
          <path d="M5.45 5.11 2 12v6a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-6l-3.45-6.89A2 2 0 0 0 16.76 4H7.24a2 2 0 0 0-1.79 1.11z" />
        </svg>
      );
    case "docs":
      return (
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.85" strokeLinecap="round" strokeLinejoin="round">
          <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
          <polyline points="14 2 14 8 20 8" />
          <line x1="8" y1="13" x2="16" y2="13" />
          <line x1="8" y1="17" x2="13" y2="17" />
        </svg>
      );
    case "activity":
      return (
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.85" strokeLinecap="round" strokeLinejoin="round">
          <path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9" />
          <path d="M13.73 21a2 2 0 0 1-3.46 0" />
        </svg>
      );
    case "audit":
      return (
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.85" strokeLinecap="round" strokeLinejoin="round">
          <path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8" />
          <path d="M3 3v5h5" />
          <path d="M12 7v5l3 2" />
        </svg>
      );
    case "settings/members":
      return (
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.85" strokeLinecap="round" strokeLinejoin="round">
          <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" />
          <circle cx="9" cy="7" r="4" />
          <path d="M22 21v-2a4 4 0 0 0-3-3.87" />
          <path d="M16 3.13a4 4 0 0 1 0 7.75" />
        </svg>
      );
    case "settings/security":
      return (
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.85" strokeLinecap="round" strokeLinejoin="round">
          <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
        </svg>
      );
    default:
      return (
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.85" strokeLinecap="round" strokeLinejoin="round">
          <circle cx="12" cy="12" r="3" />
          <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9c.26.604.852.997 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" />
        </svg>
      );
  }
}

const primaryLinks = [
  { slug: "overview", label: "Home", fullLabel: "Home" },
  { slug: "channels", label: "Chat", fullLabel: "Chat" },
  { slug: "board", label: "Board", fullLabel: "Board" },
  { slug: "docs", label: "Docs", fullLabel: "Docs" },
  { slug: "inbox", label: "Inbox", fullLabel: "Inbox" },
  { slug: "activity", label: "Mentions", fullLabel: "Mentions" },
];

const secondaryLinks = [
  { slug: "audit", label: "Activity log", adminOnly: false },
  { slug: "settings/members", label: "Members", adminOnly: false },
  { slug: "settings/security", label: "Security", adminOnly: false },
  { slug: "settings/ai", label: "AI Settings", adminOnly: true },
];

const allDrawerLinks = [
  { slug: "overview", label: "Home", adminOnly: false },
  { slug: "channels", label: "Chat", adminOnly: false },
  { slug: "board", label: "Board", adminOnly: false },
  { slug: "docs", label: "Docs", adminOnly: false },
  { slug: "inbox", label: "Inbox", adminOnly: false },
  { slug: "activity", label: "Mentions", adminOnly: false },
  { slug: "audit", label: "Activity log", adminOnly: false },
  { slug: "settings/members", label: "Members", adminOnly: false },
  { slug: "settings/security", label: "Security", adminOnly: false },
  { slug: "settings/ai", label: "AI Settings", adminOnly: true },
];

export function WorkspaceNav({
  slug,
  isAdmin = false,
  pendingProposals = 0,
  unreadMentions = 0,
  onNavigate,
}: {
  slug: string;
  isAdmin?: boolean;
  pendingProposals?: number;
  unreadMentions?: number;
  onNavigate?: () => void;
}) {
  const pathname = usePathname();
  return (
    <nav aria-label="Workspace navigation" className="nav-list">
      {allDrawerLinks
        .filter((link) => !link.adminOnly || isAdmin)
        .map((link) => {
          const href = `/w/${slug}/${link.slug}`;
          const active = pathname === href || pathname.startsWith(`${href}/`);
          const badgeCount =
            link.slug === "inbox"
              ? pendingProposals
              : link.slug === "activity"
                ? unreadMentions
                : 0;
          return (
            <Link
              className={`nav-link${active ? " active" : ""}`}
              href={href}
              key={link.slug}
              aria-current={active ? "page" : undefined}
              title={link.label}
              onClick={onNavigate}
            >
              <span className="nav-link-inner">
                <span className="nav-icon" aria-hidden="true">
                  <NavSvg slug={link.slug} />
                </span>
                <span className="nav-link-label">{link.label}</span>
              </span>
              {badgeCount > 0 && (
                <span
                  className="nav-badge tabular"
                  role="status"
                  aria-label={`${badgeCount} unread`}
                >
                  {badgeCount}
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
  unreadMentions = 0,
}: {
  slug: string;
  workspaceName: string;
  role: string;
  userDisplayName: string;
  isAdmin: boolean;
  pendingProposals: number;
  unreadMentions?: number;
  channels?: Array<{
    id: string;
    name: string;
    slug: string;
    isPrivate: boolean;
    isDirect?: boolean;
    displayName?: string;
    otherUserId?: string;
    unreadCount?: number;
  }>;
  onlineUserIds?: string[];
}) {
  const pathname = usePathname();
  const router = useRouter();
  const [menuOpen, setMenuOpen] = useState(false);
  const menuWrapRef = useRef<HTMLDivElement | null>(null);
  const userInitial = userDisplayName.slice(0, 1).toUpperCase();

  const isSecondaryActive = secondaryLinks.some(
    (link) =>
      (!link.adminOnly || isAdmin) &&
      (pathname === `/w/${slug}/${link.slug}` ||
        pathname.startsWith(`/w/${slug}/${link.slug}/`)),
  );

  useEffect(() => {
    if (!menuOpen) return;
    function onPointerDown(event: MouseEvent) {
      if (!menuWrapRef.current?.contains(event.target as Node)) {
        setMenuOpen(false);
      }
    }
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") setMenuOpen(false);
    }
    window.addEventListener("mousedown", onPointerDown);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("mousedown", onPointerDown);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [menuOpen]);

  async function handleLogout() {
    setMenuOpen(false);
    await fetch("/api/auth/logout", { method: "POST" });
    router.push("/login");
    router.refresh();
  }

  return (
    <aside aria-label="Workspace navigation" className="rail">
      <div className="rail-top">
        <Link
          href={`/w/${slug}/overview`}
          className="rail-brand"
          aria-label={`${workspaceName} home`}
          title={workspaceName}
        >
          <MeridianIcon size={28} />
        </Link>

        <nav aria-label="Primary navigation" className="rail-nav">
          {primaryLinks.map((link) => {
            const href = `/w/${slug}/${link.slug}`;
            const active = pathname === href || pathname.startsWith(`${href}/`);
            const badgeCount =
              link.slug === "inbox"
                ? pendingProposals
                : link.slug === "activity"
                  ? unreadMentions
                  : 0;
            return (
              <Link
                key={link.slug}
                href={href}
                className={`rail-item${active ? " active" : ""}`}
                aria-current={active ? "page" : undefined}
                aria-label={link.fullLabel}
                title={link.fullLabel}
              >
                <span className="rail-item-icon" aria-hidden="true">
                  <NavSvg slug={link.slug} />
                  {badgeCount > 0 && (
                    <span className="rail-item-badge tabular">
                      {badgeCount > 9 ? "9+" : badgeCount}
                    </span>
                  )}
                </span>
                <span className="rail-item-label">{link.label}</span>
              </Link>
            );
          })}
        </nav>
      </div>

      <div className="rail-bottom" ref={menuWrapRef}>
        <button
          type="button"
          className={`rail-item${isSecondaryActive || menuOpen ? " active" : ""}`}
          onClick={() => setMenuOpen((prev) => !prev)}
          aria-haspopup="menu"
          aria-expanded={menuOpen}
          aria-label="Settings and account"
          title="Settings & account"
        >
          <span className="rail-item-icon" aria-hidden="true">
            <NavSvg slug="settings" />
          </span>
          <span className="rail-item-label">More</span>
        </button>

        <div className="rail-utility">
          <ThemeToggle />
          <button
            type="button"
            className="avatar rail-avatar-btn"
            onClick={() => setMenuOpen((prev) => !prev)}
            aria-label={`Account: ${userDisplayName}`}
            title={`${userDisplayName} (${role})`}
          >
            {userInitial}
          </button>
        </div>

        {menuOpen && (
          <div className="rail-popover" role="menu" aria-label="Workspace settings and account">
            <div className="rail-popover-head">
              <strong>{userDisplayName}</strong>
              <span>{workspaceName} · {role}</span>
            </div>
            <div className="rail-popover-divider" />
            <div className="rail-popover-list">
              {secondaryLinks
                .filter((link) => !link.adminOnly || isAdmin)
                .map((link) => {
                  const href = `/w/${slug}/${link.slug}`;
                  const active = pathname === href || pathname.startsWith(`${href}/`);
                  return (
                    <Link
                      key={link.slug}
                      href={href}
                      role="menuitem"
                      className={`rail-popover-item${active ? " active" : ""}`}
                      onClick={() => setMenuOpen(false)}
                    >
                      <span aria-hidden="true">
                        <NavSvg slug={link.slug} />
                      </span>
                      <span>{link.label}</span>
                    </Link>
                  );
                })}
            </div>
            <div className="rail-popover-divider" />
            <button
              type="button"
              role="menuitem"
              className="rail-popover-item rail-popover-logout"
              onClick={() => void handleLogout()}
            >
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.85" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" />
                <polyline points="16 17 21 12 16 7" />
                <line x1="21" y1="12" x2="9" y2="12" />
              </svg>
              <span>Sign out</span>
            </button>
          </div>
        )}
      </div>
    </aside>
  );
}

export function MobileWorkspaceDrawer({
  slug,
  workspaceName,
  role,
  userDisplayName,
  isAdmin,
  pendingProposals,
  unreadMentions = 0,
  channels,
  onlineUserIds = [],
}: {
  slug: string;
  workspaceName: string;
  role: string;
  userDisplayName: string;
  isAdmin: boolean;
  pendingProposals: number;
  unreadMentions?: number;
  channels: Array<{
    id: string;
    name: string;
    slug: string;
    isPrivate: boolean;
    isDirect?: boolean;
    displayName?: string;
    otherUserId?: string;
    unreadCount?: number;
  }>;
  onlineUserIds?: string[];
}) {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const [channelsOpen, setChannelsOpen] = useState(true);
  const [dmsOpen, setDmsOpen] = useState(true);
  const drawerRef = useRef<HTMLElement | null>(null);
  const userInitial = userDisplayName.slice(0, 1).toUpperCase();
  const onlineSet = new Set(onlineUserIds);
  const roomChannels = channels.filter((c) => !c.isDirect);
  const directChannels = channels.filter((c) => c.isDirect);
  const close = () => setOpen(false);

  useFocusTrap(drawerRef, open, close);

  useEffect(() => {
    if (!open) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = prevOverflow;
    };
  }, [open]);

  return (
    <>
      <button
        type="button"
        className="mobile-menu-btn"
        onClick={() => setOpen(true)}
        aria-label="Open navigation menu"
        aria-expanded={open}
      >
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <line x1="4" y1="7" x2="20" y2="7" />
          <line x1="4" y1="12" x2="20" y2="12" />
          <line x1="4" y1="17" x2="20" y2="17" />
        </svg>
      </button>

      {open &&
        typeof document !== "undefined" &&
        createPortal(
          <>
            <div
              className="mobile-nav-backdrop"
              onClick={close}
              aria-hidden="true"
            />
            <aside
              ref={drawerRef}
              className="mobile-nav-drawer"
              role="dialog"
              aria-modal="true"
              aria-label="Workspace navigation"
            >
              <div className="mobile-nav-head">
                <Link
                  href={`/w/${slug}/overview`}
                  className="workspace-switcher"
                  onClick={close}
                >
                  <span className="workspace-switcher-left">
                    <MeridianIcon size={26} />
                    <span className="workspace-switcher-text" style={{ minWidth: 0 }}>
                      <strong>{workspaceName}</strong>
                      <span className="workspace-role-pill">{role}</span>
                    </span>
                  </span>
                </Link>
                <button
                  type="button"
                  className="rail-collapse-btn"
                  onClick={close}
                  aria-label="Close navigation menu"
                  style={{ width: 34, height: 34 }}
                >
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <line x1="18" y1="6" x2="6" y2="18" />
                    <line x1="6" y1="6" x2="18" y2="18" />
                  </svg>
                </button>
              </div>

              <div className="mobile-nav-scroll">
                <WorkspaceNav
                  slug={slug}
                  isAdmin={isAdmin}
                  pendingProposals={pendingProposals}
                  unreadMentions={unreadMentions}
                  onNavigate={close}
                />

                {roomChannels.length > 0 && (
                  <div className="mobile-nav-section">
                    <div className="channels-sidebar-head">
                      <button
                        type="button"
                        className="rail-group-toggle"
                        aria-expanded={channelsOpen}
                        onClick={() => setChannelsOpen((prev) => !prev)}
                      >
                        <svg
                          className={`rail-group-chevron${channelsOpen ? "" : " closed"}`}
                          width="10"
                          height="10"
                          viewBox="0 0 24 24"
                          fill="none"
                          stroke="currentColor"
                          strokeWidth="2.5"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          aria-hidden="true"
                        >
                          <polyline points="6 9 12 15 18 9" />
                        </svg>
                        Channels
                      </button>
                      <Link
                        href={`/w/${slug}/channels`}
                        onClick={close}
                        style={{ color: "var(--muted)", fontSize: 16, lineHeight: 1 }}
                        aria-label="All channels"
                      >
                        +
                      </Link>
                    </div>
                    {channelsOpen && (
                      <div className="channels-list">
                        {roomChannels.map((channel) => {
                          const href = `/w/${slug}/channels/${channel.slug}`;
                          const active = pathname === href;
                          const unread = channel.unreadCount ?? 0;
                          return (
                            <Link
                              key={channel.id}
                              href={href}
                              onClick={close}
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
                              {!active && unread > 0 && (
                                <span
                                  className="channel-unread-badge"
                                  aria-label={`${unread} unread`}
                                >
                                  {unread > 99 ? "99+" : unread}
                                </span>
                              )}
                            </Link>
                          );
                        })}
                      </div>
                    )}
                  </div>
                )}

                {directChannels.length > 0 && (
                  <div className="mobile-nav-section">
                    <div className="channels-sidebar-head">
                      <button
                        type="button"
                        className="rail-group-toggle"
                        aria-expanded={dmsOpen}
                        onClick={() => setDmsOpen((prev) => !prev)}
                      >
                        <svg
                          className={`rail-group-chevron${dmsOpen ? "" : " closed"}`}
                          width="10"
                          height="10"
                          viewBox="0 0 24 24"
                          fill="none"
                          stroke="currentColor"
                          strokeWidth="2.5"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          aria-hidden="true"
                        >
                          <polyline points="6 9 12 15 18 9" />
                        </svg>
                        Direct messages
                      </button>
                    </div>
                    {dmsOpen && (
                      <div className="channels-list">
                        {directChannels.map((dm) => {
                          const href = `/w/${slug}/channels/${dm.slug}`;
                          const active = pathname === href;
                          const isOnline = dm.otherUserId ? onlineSet.has(dm.otherUserId) : false;
                          const unread = dm.unreadCount ?? 0;
                          return (
                            <Link
                              key={dm.id}
                              href={href}
                              onClick={close}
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
                              {!active && unread > 0 && (
                                <span
                                  className="channel-unread-dot"
                                  aria-label={`${unread} unread`}
                                />
                              )}
                            </Link>
                          );
                        })}
                      </div>
                    )}
                  </div>
                )}
              </div>

              <div className="mobile-drawer-footer">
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
          </>,
          document.body,
        )}
    </>
  );
}
