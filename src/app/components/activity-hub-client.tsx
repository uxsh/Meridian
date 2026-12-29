"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import type { FormEvent } from "react";
import { useSearchParams } from "next/navigation";
import { RichMessage } from "@/app/components/rich-message";
import { VirtualList } from "@/app/components/virtual-list";
import { formatDateTime } from "@/lib/format-date";

type Tab = "mentions" | "threads" | "saved" | "reminders";

type MentionRow = {
  id: string;
  readAt: string | null;
  createdAt: string;
  messageId: string;
  channelSlug: string;
  channelName: string;
  isDirect: boolean;
  authorName: string;
  body: string;
  parentId: string | null;
};

type ThreadRow = {
  parentId: string;
  channelSlug: string;
  channelName: string;
  isDirect: boolean;
  rootAuthorName: string;
  rootBody: string;
  latestAuthorName: string;
  latestBody: string;
  latestReplyAt: string;
  replyCount: number;
  unreadCount: number;
};

type SavedRow = {
  id: string;
  kind: "message" | "document";
  note: string;
  createdAt: string;
  message: {
    id: string;
    body: string;
    authorName: string;
    channelSlug: string;
    channelName: string;
    isDirect: boolean;
    createdAt: string;
  } | null;
  document: {
    id: string;
    title: string;
    kind: string;
    fileName: string | null;
    createdAt: string;
  } | null;
};

type ReminderRow = {
  id: string;
  text: string;
  dueAt: string;
  completedAt: string | null;
  isDue: boolean;
  channelId: string | null;
  messageId: string | null;
};

export function ActivityHubClient({ slug }: { slug: string }) {
  const searchParams = useSearchParams();
  const initialTab = (searchParams.get("tab") as Tab | null) ?? "mentions";
  const [tab, setTab] = useState<Tab>(
    ["mentions", "threads", "saved", "reminders"].includes(initialTab) ? initialTab : "mentions",
  );
  const [mentions, setMentions] = useState<MentionRow[]>([]);
  const [mentionsCursor, setMentionsCursor] = useState<string | null>(null);
  const [threads, setThreads] = useState<ThreadRow[]>([]);
  const [threadsCursor, setThreadsCursor] = useState<string | null>(null);
  const [loadingMore, setLoadingMore] = useState(false);
  const [saved, setSaved] = useState<SavedRow[]>([]);
  const [reminders, setReminders] = useState<ReminderRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [newRemText, setNewRemText] = useState("");
  const [newRemDue, setNewRemDue] = useState("");

  async function loadAll() {
    try {
      const [mRes, tRes, sRes, rRes] = await Promise.all([
        fetch(`/api/w/${slug}/mentions`),
        fetch(`/api/w/${slug}/threads`),
        fetch(`/api/w/${slug}/saved`),
        fetch(`/api/w/${slug}/reminders`),
      ]);
      if (mRes.ok) {
        const d = (await mRes.json()) as {
          mentions: MentionRow[];
          nextCursor?: string | null;
        };
        setMentions(d.mentions ?? []);
        setMentionsCursor(d.nextCursor ?? null);
      }
      if (tRes.ok) {
        const d = (await tRes.json()) as {
          threads: ThreadRow[];
          nextCursor?: string | null;
        };
        setThreads(d.threads ?? []);
        setThreadsCursor(d.nextCursor ?? null);
      }
      if (sRes.ok) {
        const d = (await sRes.json()) as { items: SavedRow[] };
        setSaved(d.items ?? []);
      }
      if (rRes.ok) {
        const d = (await rRes.json()) as { reminders: ReminderRow[] };
        setReminders(d.reminders ?? []);
      }
    } catch {
      setError("Could not load activity feed.");
    } finally {
      setLoading(false);
    }
  }

  async function loadMoreMentions() {
    if (!mentionsCursor || loadingMore) return;
    setLoadingMore(true);
    try {
      const res = await fetch(
        `/api/w/${slug}/mentions?cursor=${encodeURIComponent(mentionsCursor)}`,
      );
      if (!res.ok) return;
      const d = (await res.json()) as {
        mentions?: MentionRow[];
        nextCursor?: string | null;
      };
      if (d.mentions?.length) {
        setMentions((prev) => {
          const seen = new Set(prev.map((m) => m.id));
          return [...prev, ...d.mentions!.filter((m) => !seen.has(m.id))];
        });
      }
      setMentionsCursor(d.nextCursor ?? null);
    } finally {
      setLoadingMore(false);
    }
  }

  async function loadMoreThreads() {
    if (!threadsCursor || loadingMore) return;
    setLoadingMore(true);
    try {
      const res = await fetch(
        `/api/w/${slug}/threads?cursor=${encodeURIComponent(threadsCursor)}`,
      );
      if (!res.ok) return;
      const d = (await res.json()) as {
        threads?: ThreadRow[];
        nextCursor?: string | null;
      };
      if (d.threads?.length) {
        setThreads((prev) => {
          const seen = new Set(prev.map((t) => t.parentId));
          return [...prev, ...d.threads!.filter((t) => !seen.has(t.parentId))];
        });
      }
      setThreadsCursor(d.nextCursor ?? null);
    } finally {
      setLoadingMore(false);
    }
  }

  useEffect(() => {
    let cancelled = false;
    async function run() {
      try {
        const [mRes, tRes, sRes, rRes] = await Promise.all([
          fetch(`/api/w/${slug}/mentions`),
          fetch(`/api/w/${slug}/threads`),
          fetch(`/api/w/${slug}/saved`),
          fetch(`/api/w/${slug}/reminders`),
        ]);
        if (cancelled) return;
        if (mRes.ok) {
          const d = (await mRes.json()) as {
            mentions: MentionRow[];
            nextCursor?: string | null;
          };
          setMentions(d.mentions ?? []);
          setMentionsCursor(d.nextCursor ?? null);
        }
        if (tRes.ok) {
          const d = (await tRes.json()) as {
            threads: ThreadRow[];
            nextCursor?: string | null;
          };
          setThreads(d.threads ?? []);
          setThreadsCursor(d.nextCursor ?? null);
        }
        if (sRes.ok) {
          const d = (await sRes.json()) as { items: SavedRow[] };
          setSaved(d.items ?? []);
        }
        if (rRes.ok) {
          const d = (await rRes.json()) as { reminders: ReminderRow[] };
          setReminders(d.reminders ?? []);
        }
      } catch {
        if (!cancelled) setError("Could not load activity feed.");
      } finally {
        if (!cancelled) {
          setNewRemDue((prev) => {
            if (prev) return prev;
            const d = new Date(Date.now() + 60 * 60_000);
            return new Date(d.getTime() - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
          });
          setLoading(false);
        }
      }
    }
    void run();
    return () => {
      cancelled = true;
    };
  }, [slug]);

  async function markMentionRead(mentionId?: string) {
    await fetch(`/api/w/${slug}/mentions`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(mentionId ? { mentionId } : { markAll: true }),
    });
    const now = new Date().toISOString();
    setMentions((prev) =>
      prev.map((m) => (!mentionId || m.id === mentionId ? { ...m, readAt: m.readAt ?? now } : m)),
    );
  }

  async function removeSaved(item: SavedRow) {
    await fetch(`/api/w/${slug}/saved`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(
        item.kind === "message" && item.message
          ? { messageId: item.message.id }
          : { documentId: item.document?.id },
      ),
    });
    setSaved((prev) => prev.filter((row) => row.id !== item.id));
  }

  async function createReminder(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!newRemText.trim() || !newRemDue) return;
    const res = await fetch(`/api/w/${slug}/reminders`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        text: newRemText.trim(),
        dueAt: new Date(newRemDue).toISOString(),
      }),
    });
    if (res.ok) {
      setNewRemText("");
      void loadAll();
    }
  }

  async function updateReminder(id: string, action: "complete" | "snooze" | "delete") {
    if (action === "delete") {
      await fetch(`/api/w/${slug}/reminders`, {
        method: "DELETE",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ id }),
      });
      setReminders((prev) => prev.filter((r) => r.id !== id));
      return;
    }
    await fetch(`/api/w/${slug}/reminders`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ id, action, minutes: 30 }),
    });
    void loadAll();
  }

  const unreadMentionCount = mentions.filter((m) => !m.readAt).length;
  const unreadThreadCount = threads.filter((t) => t.unreadCount > 0).length;
  const dueReminderCount = reminders.filter((r) => r.isDue).length;

  return (
    <div className="stack">
      <div className="tab-strip" role="tablist" aria-label="Activity sections">
        <button
          type="button"
          role="tab"
          aria-selected={tab === "mentions"}
          className={`tab-btn${tab === "mentions" ? " active" : ""}`}
          onClick={() => setTab("mentions")}
        >
          Mentions {unreadMentionCount > 0 ? `(${unreadMentionCount})` : ""}
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === "threads"}
          className={`tab-btn${tab === "threads" ? " active" : ""}`}
          onClick={() => setTab("threads")}
        >
          Threads {unreadThreadCount > 0 ? `(${unreadThreadCount})` : ""}
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === "saved"}
          className={`tab-btn${tab === "saved" ? " active" : ""}`}
          onClick={() => setTab("saved")}
        >
          Saved ({saved.length})
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === "reminders"}
          className={`tab-btn${tab === "reminders" ? " active" : ""}`}
          onClick={() => setTab("reminders")}
        >
          Reminders {dueReminderCount > 0 ? `(${dueReminderCount} due)` : `(${reminders.filter((r) => !r.completedAt).length})`}
        </button>
      </div>

      {error && <p className="form-error" role="alert">{error}</p>}

      {loading ? (
        <div className="panel glass-card-strong stack" style={{ padding: 20, gap: 12 }} role="status" aria-label="Loading activity">
          <div className="skeleton-line" style={{ width: "42%" }} />
          <div className="skeleton-line" style={{ width: "88%" }} />
          <div className="skeleton-line" style={{ width: "74%" }} />
        </div>
      ) : tab === "mentions" ? (
        <section className="panel glass-card-strong">
          <div className="panel-head">
            <h2>Mentions</h2>
            {unreadMentionCount > 0 && (
              <button type="button" className="small-button" onClick={() => void markMentionRead()}>
                Mark all read
              </button>
            )}
          </div>
          {mentions.length === 0 ? (
            <div className="empty-state">No @mentions yet. Teammates can ping you in any channel.</div>
          ) : (
            <>
              <VirtualList
                className="doc-list"
                items={mentions}
                getKey={(m) => m.id}
                ariaLabel="Mentions list"
                renderItem={(m) => (
                  <article className="doc-item">
                    <div style={{ minWidth: 0, flex: 1 }}>
                      <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap", marginBottom: 4 }}>
                        <strong>{m.authorName}</strong>
                        <span className="tabular" style={{ fontSize: 12, color: "var(--muted)" }}>
                          {m.isDirect ? "DM" : `#${m.channelName}`}
                          {!m.readAt ? " · Unread" : ""}
                          {" · "}
                          {formatDateTime(m.createdAt)}
                        </span>
                      </div>
                      <RichMessage body={m.body} />
                    </div>
                    <div style={{ display: "flex", gap: 6, flexShrink: 0, flexWrap: "wrap" }}>
                      <Link
                        className="small-button"
                        href={`/w/${slug}/channels/${m.channelSlug}?msg=${encodeURIComponent(m.parentId ?? m.messageId)}`}
                        onClick={() => {
                          if (!m.readAt) void markMentionRead(m.id);
                        }}
                      >
                        Jump to chat
                      </Link>
                      {!m.readAt && (
                        <button type="button" className="small-button" onClick={() => void markMentionRead(m.id)}>
                          Mark read
                        </button>
                      )}
                    </div>
                  </article>
                )}
              />
              {mentionsCursor && (
                <div style={{ padding: 12, textAlign: "center", borderTop: "1px solid var(--line)" }}>
                  <button
                    type="button"
                    className="small-button"
                    disabled={loadingMore}
                    onClick={() => void loadMoreMentions()}
                  >
                    {loadingMore ? "Loading…" : "Load older mentions"}
                  </button>
                </div>
              )}
            </>
          )}
        </section>
      ) : tab === "threads" ? (
        <section className="panel glass-card-strong">
          <div className="panel-head">
            <h2>Threads</h2>
            <span className="tabular">{unreadThreadCount} unread</span>
          </div>
          {threads.length === 0 ? (
            <div className="empty-state">No active threads across your channels yet.</div>
          ) : (
            <>
              <VirtualList
                className="doc-list"
                items={threads}
                getKey={(t) => t.parentId}
                ariaLabel="Threads list"
                renderItem={(t) => (
                  <article className="doc-item">
                    <div style={{ minWidth: 0, flex: 1 }}>
                      <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap", marginBottom: 4 }}>
                        <span className="tabular" style={{ fontSize: 12, color: "var(--muted)" }}>
                          {t.isDirect ? "DM" : `#${t.channelName}`}
                          {t.unreadCount > 0 ? ` · ${t.unreadCount} new` : ""}
                          {` · ${t.replyCount} ${t.replyCount === 1 ? "reply" : "replies"}`}
                        </span>
                      </div>
                      <p style={{ margin: "0 0 4px", fontWeight: 600, color: "var(--ink)" }}>
                        {t.rootAuthorName}: {t.rootBody.slice(0, 140)}
                      </p>
                      <p style={{ margin: 0, fontSize: 12.5, color: "var(--muted)" }}>
                        Latest from {t.latestAuthorName}: {t.latestBody.slice(0, 120)}
                      </p>
                    </div>
                    <Link
                      className="small-button"
                      href={`/w/${slug}/channels/${t.channelSlug}?msg=${encodeURIComponent(t.parentId)}`}
                    >
                      Open thread
                    </Link>
                  </article>
                )}
              />
              {threadsCursor && (
                <div style={{ padding: 12, textAlign: "center", borderTop: "1px solid var(--line)" }}>
                  <button
                    type="button"
                    className="small-button"
                    disabled={loadingMore}
                    onClick={() => void loadMoreThreads()}
                  >
                    {loadingMore ? "Loading…" : "Load older threads"}
                  </button>
                </div>
              )}
            </>
          )}
        </section>
      ) : tab === "saved" ? (
        <section className="panel glass-card-strong">
          <div className="panel-head">
            <h2>Saved items</h2>
            <span className="tabular">{saved.length} bookmarked</span>
          </div>
          {saved.length === 0 ? (
            <div className="empty-state">No saved messages or documents yet. Click Save on any message or document.</div>
          ) : (
            <div className="doc-list">
              {saved.map((item) => (
                <article className="doc-item" key={item.id}>
                  <div style={{ minWidth: 0, flex: 1 }}>
                    {item.kind === "message" && item.message ? (
                      <>
                        <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap", marginBottom: 4 }}>
                          <strong>{item.message.authorName}</strong>
                          <span className="pill">
                            {item.message.isDirect ? "DM" : `#${item.message.channelName}`}
                          </span>
                        </div>
                        <RichMessage body={item.message.body} />
                      </>
                    ) : item.document ? (
                      <>
                        <h3>{item.document.title}</h3>
                        <p>{item.document.kind.replaceAll("_", " ").toLowerCase()}{item.document.fileName ? ` · ${item.document.fileName}` : ""}</p>
                      </>
                    ) : null}
                  </div>
                  <div style={{ display: "flex", gap: 6, flexShrink: 0 }}>
                    {item.kind === "message" && item.message ? (
                      <Link
                        className="small-button"
                        href={`/w/${slug}/channels/${item.message.channelSlug}?msg=${encodeURIComponent(item.message.id)}`}
                      >
                        Open
                      </Link>
                    ) : (
                      <Link className="small-button" href={`/w/${slug}/docs`}>
                        Docs
                      </Link>
                    )}
                    <button type="button" className="small-button reject" onClick={() => void removeSaved(item)}>
                      Remove
                    </button>
                  </div>
                </article>
              ))}
            </div>
          )}
        </section>
      ) : (
        <div className="stack">
          <form className="panel glass-card-strong stack" style={{ padding: 18 }} onSubmit={createReminder}>
            <h2 className="section-title" style={{ margin: 0 }}>Add reminder</h2>
            <p style={{ margin: 0, fontSize: 12.5, color: "var(--muted)" }}>
              Tip: you can also run <code className="inline-kbd">/remind 15m Check release notes</code> inside any channel composer.
            </p>
            <div className="form-row">
              <label className="field" style={{ margin: 0 }}>
                REMINDER
                <input
                  value={newRemText}
                  onChange={(e) => setNewRemText(e.currentTarget.value)}
                  required
                  maxLength={500}
                  placeholder="Follow up on launch checklist"
                />
              </label>
              <label className="field" style={{ margin: 0 }}>
                WHEN
                <input
                  type="datetime-local"
                  value={newRemDue}
                  onChange={(e) => setNewRemDue(e.currentTarget.value)}
                  required
                />
              </label>
            </div>
            <div>
              <button className="button button-primary" type="submit">
                Save reminder
              </button>
            </div>
          </form>

          <section className="panel glass-card-strong">
            <div className="panel-head">
              <h2>Your reminders</h2>
              <span className="tabular">{reminders.length} total</span>
            </div>
            {reminders.length === 0 ? (
              <div className="empty-state">No reminders scheduled.</div>
            ) : (
              <div className="doc-list">
                {reminders.map((rem) => (
                  <article className="doc-item" key={rem.id}>
                    <div style={{ minWidth: 0, flex: 1 }}>
                      <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                        <strong style={{ textDecoration: rem.completedAt ? "line-through" : undefined }}>
                          {rem.text}
                        </strong>
                        {rem.isDue && <span className="pill pill-risk">Due</span>}
                        {rem.completedAt && <span className="pill pill-approved">Done</span>}
                      </div>
                      <p style={{ margin: "2px 0 0", fontSize: 12, color: "var(--muted)" }}>
                        {formatDateTime(rem.dueAt)}
                      </p>
                    </div>
                    <div style={{ display: "flex", gap: 6, flexShrink: 0, flexWrap: "wrap" }}>
                      {!rem.completedAt && (
                        <>
                          <button type="button" className="small-button approve" onClick={() => void updateReminder(rem.id, "complete")}>
                            Done
                          </button>
                          <button type="button" className="small-button" onClick={() => void updateReminder(rem.id, "snooze")}>
                            +30m
                          </button>
                        </>
                      )}
                      <button type="button" className="small-button reject" onClick={() => void updateReminder(rem.id, "delete")}>
                        Delete
                      </button>
                    </div>
                  </article>
                ))}
              </div>
            )}
          </section>
        </div>
      )}
    </div>
  );
}
