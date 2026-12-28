"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useRouter } from "next/navigation";
import { useFocusTrap } from "@/app/components/use-focus-trap";

type ChannelLink = {
  id: string;
  name: string;
  slug: string;
  isPrivate: boolean;
  isDirect?: boolean;
  displayName?: string;
};

type SearchHit = {
  chunkId: string;
  documentId: string;
  messageId?: string;
  channelSlug?: string;
  channelName?: string;
  authorName?: string;
  title: string;
  kind: string;
  quote: string;
};

type PaletteEntry = {
  id: string;
  group: string;
  label: string;
  subtitle?: string;
  href: string;
  badge?: string;
};

export function CommandPalette({
  slug,
  isAdmin,
  channels,
}: {
  slug: string;
  isAdmin: boolean;
  channels: ChannelLink[];
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [searchResults, setSearchResults] = useState<SearchHit[]>([]);
  const [searching, setSearching] = useState(false);
  const [selectedIndex, setSelectedIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const paletteCardRef = useRef<HTMLDivElement | null>(null);

  useFocusTrap(paletteCardRef, open, () => setOpen(false));

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        setOpen((prev) => !prev);
      } else if (event.key === "Escape") {
        setOpen(false);
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  useEffect(() => {
    if (!open) return;
    const focusTimer = setTimeout(() => inputRef.current?.focus(), 20);
    return () => clearTimeout(focusTimer);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const trimmed = query.trim();
    if (trimmed.length < 2) {
      const clearTimer = setTimeout(() => {
        setSearchResults([]);
        setSearching(false);
      }, 0);
      return () => clearTimeout(clearTimer);
    }

    const controller = new AbortController();
    const timer = setTimeout(() => {
      setSearching(true);
      void (async () => {
        try {
          const response = await fetch(
            `/api/w/${slug}/search?q=${encodeURIComponent(trimmed)}`,
            { signal: controller.signal },
          );
          if (!response.ok) return;
          const data = (await response.json()) as { results?: SearchHit[] };
          setSearchResults(data.results ?? []);
          setSelectedIndex(0);
        } catch {
          // Ignore aborted/transient search requests.
        } finally {
          setSearching(false);
        }
      })();
    }, 200);

    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [open, query, slug]);

  const entries = useMemo<PaletteEntry[]>(() => {
    const trimmed = query.trim().toLowerCase();
    const navItems: PaletteEntry[] = [
      { id: "nav-overview", group: "Views", label: "Overview", href: `/w/${slug}/overview` },
      { id: "nav-channels", group: "Views", label: "Channels", href: `/w/${slug}/channels` },
      { id: "nav-activity", group: "Views", label: "Mentions & Saved", subtitle: "Unread mentions, threads, bookmarks, and reminders", href: `/w/${slug}/activity` },
      { id: "nav-saved", group: "Views", label: "Saved items", subtitle: "Bookmarked messages and docs", href: `/w/${slug}/activity?tab=saved` },
      { id: "nav-threads", group: "Views", label: "Unread threads", subtitle: "Recent replies across channels", href: `/w/${slug}/activity?tab=threads` },
      { id: "nav-board", group: "Views", label: "Board", href: `/w/${slug}/board` },
      { id: "nav-inbox", group: "Views", label: "Inbox", href: `/w/${slug}/inbox` },
      { id: "nav-docs", group: "Views", label: "Docs", href: `/w/${slug}/docs` },
      { id: "nav-audit", group: "Views", label: "Activity", href: `/w/${slug}/audit` },
      { id: "nav-members", group: "Views", label: "Members", subtitle: "Directory, roles, and export", href: `/w/${slug}/settings/members` },
      { id: "nav-security", group: "Views", label: "Security", subtitle: "2FA, invites, webhooks, bot tokens, sessions", href: `/w/${slug}/settings/security` },
    ];
    if (isAdmin) {
      navItems.push({
        id: "nav-settings-ai",
        group: "Views",
        label: "AI Settings",
        subtitle: "Provider key and usage",
        href: `/w/${slug}/settings/ai`,
      });
    }

    const channelItems: PaletteEntry[] = channels.map((channel) => ({
      id: `ch-${channel.id}`,
      group: channel.isDirect ? "Direct messages" : "Channels",
      label: channel.isDirect
        ? (channel.displayName ?? channel.name)
        : channel.isPrivate
          ? `🔒 ${channel.name}`
          : `#${channel.name}`,
      href: `/w/${slug}/channels/${channel.slug}`,
    }));

    const filteredStatic = [...channelItems, ...navItems].filter((item) => {
      if (!trimmed) return true;
      return (
        item.label.toLowerCase().includes(trimmed) ||
        (item.subtitle?.toLowerCase().includes(trimmed) ?? false)
      );
    });

    const hitItems: PaletteEntry[] = searchResults.map((hit) => ({
      id: `hit-${hit.kind}-${hit.chunkId}`,
      group: hit.kind === "MESSAGE" ? "Messages" : "Documents",
      label: hit.title,
      subtitle: hit.quote,
      badge: hit.kind === "MESSAGE" ? "CHAT" : hit.kind.replaceAll("_", " "),
      href:
        hit.kind === "MESSAGE" && hit.channelSlug
          ? `/w/${slug}/channels/${hit.channelSlug}${hit.messageId ? `?msg=${encodeURIComponent(hit.messageId)}` : ""}`
          : `/w/${slug}/docs`,
    }));

    return [...filteredStatic, ...hitItems];
  }, [channels, isAdmin, query, searchResults, slug]);

  const activeIndex = entries.length > 0 ? Math.min(selectedIndex, entries.length - 1) : 0;

  function selectEntry(entry: PaletteEntry) {
    setOpen(false);
    setQuery("");
    setSearchResults([]);
    router.push(entry.href);
  }

  return (
    <>
      <button
        type="button"
        className="palette-trigger"
        onClick={() => setOpen(true)}
        aria-label="Open quick switcher"
      >
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <circle cx="11" cy="11" r="7" />
          <line x1="21" y1="21" x2="16.65" y2="16.65" />
        </svg>
        <span>Jump to…</span>
        <kbd>⌘K</kbd>
      </button>

      {open &&
        typeof document !== "undefined" &&
        createPortal(
          <div
            className="modal-backdrop"
            role="dialog"
            aria-modal="true"
            aria-label="Quick switcher and workspace search"
            onClick={(event) => {
              if (event.target === event.currentTarget) setOpen(false);
            }}
          >
          <div ref={paletteCardRef} className="palette-card">
            <div className="palette-input-wrap">
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" style={{ color: "var(--muted)", flexShrink: 0 }}>
                <circle cx="11" cy="11" r="7" />
                <line x1="21" y1="21" x2="16.65" y2="16.65" />
              </svg>
              <input
                ref={inputRef}
                value={query}
                onChange={(event) => {
                  setQuery(event.currentTarget.value);
                  setSelectedIndex(0);
                }}
                onKeyDown={(event) => {
                  if (event.key === "ArrowDown") {
                    event.preventDefault();
                    setSelectedIndex((prev) =>
                      entries.length === 0 ? 0 : (prev + 1) % entries.length,
                    );
                  } else if (event.key === "ArrowUp") {
                    event.preventDefault();
                    setSelectedIndex((prev) =>
                      entries.length === 0
                        ? 0
                        : (prev - 1 + entries.length) % entries.length,
                    );
                  } else if (event.key === "Enter" && entries[activeIndex]) {
                    event.preventDefault();
                    selectEntry(entries[activeIndex]);
                  }
                }}
                placeholder="Jump or search (try in:#general, from:alex, kind:doc)…"
                aria-label="Search workspace"
              />
              <kbd>Esc</kbd>
            </div>
            <div style={{ padding: "6px 18px", borderBottom: "1px solid var(--glass-border-subtle)", color: "var(--muted)", fontSize: 11.5 }}>
              Filters: <code className="inline-kbd">in:#general</code> <code className="inline-kbd">from:alex</code> <code className="inline-kbd">kind:message</code> <code className="inline-kbd">kind:doc</code> <code className="inline-kbd">kind:saved</code>
            </div>

            <div className="palette-results" role="listbox">
              {searching && (
                <p className="palette-empty">Searching documents and messages…</p>
              )}
              {!searching && entries.length === 0 && (
                <p className="palette-empty">No matches for &ldquo;{query}&rdquo;.</p>
              )}
              {entries.map((entry, index) => (
                <button
                  key={entry.id}
                  type="button"
                  role="option"
                  aria-selected={index === activeIndex}
                  className={`palette-item${index === activeIndex ? " active" : ""}`}
                  onMouseEnter={() => setSelectedIndex(index)}
                  onClick={() => selectEntry(entry)}
                >
                  <div style={{ minWidth: 0 }}>
                    <div className="palette-item-top">
                      <strong>{entry.label}</strong>
                      <span className="palette-group">{entry.badge ?? entry.group}</span>
                    </div>
                    {entry.subtitle && (
                      <p className="palette-subtitle">{entry.subtitle}</p>
                    )}
                  </div>
                </button>
              ))}
            </div>
          </div>
        </div>,
          document.body,
        )}
    </>
  );
}
