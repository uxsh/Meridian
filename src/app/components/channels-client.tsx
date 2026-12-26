"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import type { FormEvent } from "react";
import { useRouter } from "next/navigation";
import type { SerializedChannel, SerializedMessage } from "@/lib/channels";

type MessageItem = SerializedMessage & { optimistic?: boolean };

type ProposalDraftCard = {
  id: string;
  type: string;
  status: string;
  engineUsed: string;
  model: string;
};

const FIVE_MINUTES_MS = 5 * 60 * 1_000;

function formatDateLabel(date: Date): string {
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const target = new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
  const diffDays = Math.round((today - target) / (24 * 60 * 60 * 1_000));
  if (diffDays === 0) return "Today";
  if (diffDays === 1) return "Yesterday";
  return new Intl.DateTimeFormat("en", {
    month: "short",
    day: "numeric",
    year: "numeric",
  }).format(date);
}

function formatShortTime(iso: string): string {
  return new Intl.DateTimeFormat("en", {
    hour: "numeric",
    minute: "2-digit",
  }).format(new Date(iso));
}

function draftStorageKey(slug: string, channelSlug: string): string {
  return `meridian:draft:${slug}:${channelSlug}`;
}

export function ChannelsWorkspace({
  slug,
  currentUserId,
  currentUserName,
  isAdmin,
  canPost,
  initialChannels,
  activeChannel,
  initialMessages,
}: {
  slug: string;
  currentUserId: string;
  currentUserName: string;
  isAdmin: boolean;
  canPost: boolean;
  initialChannels: SerializedChannel[];
  activeChannel: SerializedChannel | null;
  initialMessages: SerializedMessage[];
}) {
  const router = useRouter();
  const [channels, setChannels] = useState<SerializedChannel[]>(initialChannels);
  const [messages, setMessages] = useState<MessageItem[]>(initialMessages);
  const [composerBody, setComposerBody] = useState(() => {
    if (typeof window === "undefined" || !activeChannel) return "";
    try {
      return window.localStorage.getItem(draftStorageKey(slug, activeChannel.slug)) ?? "";
    } catch {
      return "";
    }
  });
  const [sendError, setSendError] = useState("");
  const [streamStatus, setStreamStatus] = useState<"connecting" | "live" | "offline">("connecting");

  const [channelsOpen, setChannelsOpen] = useState(true);
  const [jumpsOpen, setJumpsOpen] = useState(true);

  const [showCreateModal, setShowCreateModal] = useState(false);
  const [newChannelName, setNewChannelName] = useState("");
  const [newChannelDesc, setNewChannelDesc] = useState("");
  const [newChannelPrivate, setNewChannelPrivate] = useState(false);
  const [createError, setCreateError] = useState("");
  const [creatingChannel, setCreatingChannel] = useState(false);

  const [editingMessageId, setEditingMessageId] = useState<string | null>(null);
  const [editingBody, setEditingBody] = useState("");
  const [editingBusy, setEditingBusy] = useState(false);

  const [activeThreadRoot, setActiveThreadRoot] = useState<MessageItem | null>(null);
  const [threadReplies, setThreadReplies] = useState<MessageItem[]>([]);
  const [loadingThread, setLoadingThread] = useState(false);
  const [replyBody, setReplyBody] = useState("");
  const [threadSummary, setThreadSummary] = useState<{
    text: string;
    provider: string;
    model: string;
    usageEstimated?: boolean;
  } | null>(null);
  const [summarizing, setSummarizing] = useState(false);
  const [drafting, setDrafting] = useState(false);
  const [draftResult, setDraftResult] = useState<ProposalDraftCard | null>(null);
  const [threadError, setThreadError] = useState("");

  const activeThreadRef = useRef<string | null>(null);
  const seenReplyIdsRef = useRef<Set<string>>(new Set());
  const feedEndRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    activeThreadRef.current = activeThreadRoot?.id ?? null;
  }, [activeThreadRoot]);

  // Persist composer draft per channel in localStorage.
  useEffect(() => {
    if (!activeChannel || typeof window === "undefined") return;
    try {
      const key = draftStorageKey(slug, activeChannel.slug);
      if (composerBody) {
        window.localStorage.setItem(key, composerBody);
      } else {
        window.localStorage.removeItem(key);
      }
    } catch {
      // Ignore storage quota/privacy mode failures.
    }
  }, [slug, activeChannel, composerBody]);

  // Mark active channel as read on open.
  useEffect(() => {
    if (!activeChannel) return;
    void fetch(`/api/w/${slug}/channels/${activeChannel.slug}/read`, {
      method: "POST",
    }).catch(() => {});
  }, [slug, activeChannel]);

  useEffect(() => {
    feedEndRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [messages.length]);

  useEffect(() => {
    if (!activeChannel) return;
    const channelId = activeChannel.id;
    const channelSlug = activeChannel.slug;
    let source: EventSource | null = null;
    try {
      source = new EventSource(`/api/w/${slug}/events`);
      source.onopen = () => setStreamStatus("live");
      source.onerror = () => setStreamStatus("offline");

      source.addEventListener("message", (event) => {
        try {
          const incoming = JSON.parse(event.data) as SerializedMessage;
          if (incoming.channelId !== channelId) {
            if (!incoming.parentId && incoming.authorId !== currentUserId) {
              setChannels((current) =>
                current.map((ch) =>
                  ch.id === incoming.channelId
                    ? { ...ch, unreadCount: (ch.unreadCount ?? 0) + 1 }
                    : ch,
                ),
              );
            }
            return;
          }

          if (!incoming.parentId) {
            setMessages((current) => {
              if (current.some((item) => item.id === incoming.id)) return current;
              const withoutMatchingOptimistic = current.filter(
                (item) =>
                  !(
                    item.optimistic &&
                    item.authorId === incoming.authorId &&
                    item.body === incoming.body
                  ),
              );
              return [...withoutMatchingOptimistic, incoming];
            });
            void fetch(`/api/w/${slug}/channels/${channelSlug}/read`, {
              method: "POST",
            }).catch(() => {});
          } else {
            const parentId = incoming.parentId;
            if (!seenReplyIdsRef.current.has(incoming.id)) {
              seenReplyIdsRef.current.add(incoming.id);
              setMessages((current) =>
                current.map((item) =>
                  item.id === parentId
                    ? { ...item, replyCount: item.replyCount + 1 }
                    : item,
                ),
              );
            }
            if (activeThreadRef.current === parentId) {
              setThreadReplies((current) => {
                if (current.some((item) => item.id === incoming.id)) return current;
                const withoutMatchingOptimistic = current.filter(
                  (item) =>
                    !(
                      item.optimistic &&
                      item.authorId === incoming.authorId &&
                      item.body === incoming.body
                    ),
                );
                return [...withoutMatchingOptimistic, incoming];
              });
            }
          }
        } catch {
          // Ignore malformed event payloads safely.
        }
      });

      source.addEventListener("message_updated", (event) => {
        try {
          const updated = JSON.parse(event.data) as SerializedMessage;
          if (updated.channelId !== channelId) return;
          if (!updated.parentId) {
            setMessages((current) =>
              current.map((item) => (item.id === updated.id ? { ...item, ...updated } : item)),
            );
            setActiveThreadRoot((current) =>
              current?.id === updated.id ? { ...current, ...updated } : current,
            );
          } else {
            setThreadReplies((current) =>
              current.map((item) => (item.id === updated.id ? { ...item, ...updated } : item)),
            );
          }
        } catch {
          // Ignore malformed event payloads safely.
        }
      });

      source.addEventListener("message_deleted", (event) => {
        try {
          const deleted = JSON.parse(event.data) as {
            id: string;
            channelId: string;
            parentId: string | null;
          };
          if (deleted.channelId !== channelId) return;
          if (!deleted.parentId) {
            setMessages((current) => current.filter((item) => item.id !== deleted.id));
            setActiveThreadRoot((current) => (current?.id === deleted.id ? null : current));
          } else {
            setThreadReplies((current) => current.filter((item) => item.id !== deleted.id));
            setMessages((current) =>
              current.map((item) =>
                item.id === deleted.parentId
                  ? { ...item, replyCount: Math.max(0, item.replyCount - 1) }
                  : item,
              ),
            );
          }
        } catch {
          // Ignore malformed event payloads safely.
        }
      });
    } catch {
      queueMicrotask(() => setStreamStatus("offline"));
    }
    return () => {
      source?.close();
    };
  }, [slug, activeChannel, currentUserId]);

  async function handleCreateChannel(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setCreatingChannel(true);
    setCreateError("");
    try {
      const response = await fetch(`/api/w/${slug}/channels`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          name: newChannelName,
          description: newChannelDesc,
          isPrivate: newChannelPrivate,
        }),
      });
      const data = (await response.json()) as {
        channel?: SerializedChannel;
        error?: string;
      };
      if (!response.ok || !data.channel) {
        setCreateError(data.error ?? "Could not create channel.");
        return;
      }
      setChannels((current) => [...current, data.channel!]);
      setNewChannelName("");
      setNewChannelDesc("");
      setNewChannelPrivate(false);
      setShowCreateModal(false);
      router.push(`/w/${slug}/channels/${data.channel.slug}`);
      router.refresh();
    } catch {
      setCreateError("Network error while creating channel.");
    } finally {
      setCreatingChannel(false);
    }
  }

  async function handleSendMessage(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!activeChannel || !canPost) return;
    const text = composerBody.trim();
    if (!text) return;

    const tempId = `temp-${crypto.randomUUID()}`;
    const nowIso = new Date().toISOString();
    const optimistic: MessageItem = {
      id: tempId,
      channelId: activeChannel.id,
      workspaceId: "",
      authorId: currentUserId,
      authorName: currentUserName,
      parentId: null,
      body: text,
      replyCount: 0,
      editedAt: null,
      createdAt: nowIso,
      updatedAt: nowIso,
      optimistic: true,
    };

    setComposerBody("");
    setSendError("");
    setMessages((current) => [...current, optimistic]);

    try {
      const response = await fetch(
        `/api/w/${slug}/channels/${activeChannel.slug}/messages`,
        {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ body: text }),
        },
      );
      const data = (await response.json()) as {
        message?: SerializedMessage;
        error?: string;
      };
      if (!response.ok || !data.message) {
        setMessages((current) => current.filter((item) => item.id !== tempId));
        setComposerBody(text);
        setSendError(data.error ?? "Could not send message.");
        return;
      }
      const saved = data.message;
      setMessages((current) => {
        if (current.some((item) => item.id === saved.id)) {
          return current.filter((item) => item.id !== tempId);
        }
        return current.map((item) => (item.id === tempId ? saved : item));
      });
    } catch {
      setMessages((current) => current.filter((item) => item.id !== tempId));
      setComposerBody(text);
      setSendError("Network error while sending message.");
    }
  }

  async function handleSaveEdit(messageId: string) {
    if (!activeChannel || !editingBody.trim()) return;
    setEditingBusy(true);
    setSendError("");
    try {
      const response = await fetch(
        `/api/w/${slug}/channels/${activeChannel.slug}/messages/${messageId}`,
        {
          method: "PATCH",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ body: editingBody.trim() }),
        },
      );
      const data = (await response.json()) as {
        message?: SerializedMessage;
        error?: string;
      };
      if (!response.ok || !data.message) {
        setSendError(data.error ?? "Could not update message.");
        return;
      }
      const updated = data.message;
      setMessages((current) =>
        current.map((item) => (item.id === updated.id ? { ...item, ...updated } : item)),
      );
      setThreadReplies((current) =>
        current.map((item) => (item.id === updated.id ? { ...item, ...updated } : item)),
      );
      setActiveThreadRoot((current) =>
        current?.id === updated.id ? { ...current, ...updated } : current,
      );
      setEditingMessageId(null);
      setEditingBody("");
    } catch {
      setSendError("Network error while updating message.");
    } finally {
      setEditingBusy(false);
    }
  }

  async function handleDeleteMessage(message: MessageItem) {
    if (!activeChannel || message.optimistic) return;
    setSendError("");
    try {
      const response = await fetch(
        `/api/w/${slug}/channels/${activeChannel.slug}/messages/${message.id}`,
        { method: "DELETE" },
      );
      if (!response.ok) {
        setSendError("Could not delete message.");
        return;
      }
      if (!message.parentId) {
        setMessages((current) => current.filter((item) => item.id !== message.id));
        if (activeThreadRoot?.id === message.id) setActiveThreadRoot(null);
      } else {
        setThreadReplies((current) => current.filter((item) => item.id !== message.id));
        setMessages((current) =>
          current.map((item) =>
            item.id === message.parentId
              ? { ...item, replyCount: Math.max(0, item.replyCount - 1) }
              : item,
          ),
        );
      }
    } catch {
      setSendError("Network error while deleting message.");
    }
  }

  async function openThread(message: MessageItem) {
    if (!activeChannel || message.optimistic) return;
    setActiveThreadRoot(message);
    setThreadReplies([]);
    setThreadSummary(null);
    setDraftResult(null);
    setThreadError("");
    setLoadingThread(true);
    try {
      const response = await fetch(
        `/api/w/${slug}/channels/${activeChannel.slug}/messages?parentId=${encodeURIComponent(message.id)}`,
      );
      const data = (await response.json()) as {
        root?: SerializedMessage;
        replies?: SerializedMessage[];
        error?: string;
      };
      if (!response.ok || !data.replies) {
        setThreadError(data.error ?? "Could not load thread replies.");
        return;
      }
      if (data.root) setActiveThreadRoot(data.root);
      for (const reply of data.replies) {
        seenReplyIdsRef.current.add(reply.id);
      }
      setThreadReplies(data.replies);
    } catch {
      setThreadError("Could not load thread replies.");
    } finally {
      setLoadingThread(false);
    }
  }

  async function handleSendReply(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!activeChannel || !activeThreadRoot || !canPost) return;
    const text = replyBody.trim();
    if (!text) return;

    const tempId = `temp-reply-${crypto.randomUUID()}`;
    const nowIso = new Date().toISOString();
    const optimistic: MessageItem = {
      id: tempId,
      channelId: activeChannel.id,
      workspaceId: "",
      authorId: currentUserId,
      authorName: currentUserName,
      parentId: activeThreadRoot.id,
      body: text,
      replyCount: 0,
      editedAt: null,
      createdAt: nowIso,
      updatedAt: nowIso,
      optimistic: true,
    };

    setReplyBody("");
    setThreadError("");
    setThreadReplies((current) => [...current, optimistic]);

    try {
      const response = await fetch(
        `/api/w/${slug}/channels/${activeChannel.slug}/messages`,
        {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ body: text, parentId: activeThreadRoot.id }),
        },
      );
      const data = (await response.json()) as {
        message?: SerializedMessage;
        error?: string;
      };
      if (!response.ok || !data.message) {
        setThreadReplies((current) => current.filter((item) => item.id !== tempId));
        setReplyBody(text);
        setThreadError(data.error ?? "Could not send reply.");
        return;
      }
      const saved = data.message;
      const isNewReply = !seenReplyIdsRef.current.has(saved.id);
      seenReplyIdsRef.current.add(saved.id);
      setThreadReplies((current) => {
        if (current.some((item) => item.id === saved.id)) {
          return current.filter((item) => item.id !== tempId);
        }
        return current.map((item) => (item.id === tempId ? saved : item));
      });
      if (isNewReply) {
        setMessages((current) =>
          current.map((item) =>
            item.id === activeThreadRoot.id
              ? { ...item, replyCount: item.replyCount + 1 }
              : item,
          ),
        );
      }
    } catch {
      setThreadReplies((current) => current.filter((item) => item.id !== tempId));
      setReplyBody(text);
      setThreadError("Network error while sending reply.");
    }
  }

  async function handleSummarizeThread(target?: MessageItem) {
    const root = target ?? activeThreadRoot;
    if (!activeChannel || !root) return;
    if (target && target.id !== activeThreadRoot?.id) {
      await openThread(target);
    }
    setSummarizing(true);
    setThreadError("");
    setThreadSummary(null);
    try {
      const response = await fetch(
        `/api/w/${slug}/channels/${activeChannel.slug}/messages/${root.id}/summarize`,
        { method: "POST" },
      );
      const data = (await response.json()) as {
        summary?: string;
        provider?: string;
        model?: string;
        usageEstimated?: boolean;
        error?: string;
      };
      if (!response.ok || !data.summary) {
        setThreadError(data.error ?? "Could not summarize thread.");
        return;
      }
      setThreadSummary({
        text: data.summary,
        provider: data.provider ?? "FALLBACK",
        model: data.model ?? "deterministic-v1",
        usageEstimated: data.usageEstimated,
      });
    } catch {
      setThreadError("Could not reach thread summarization endpoint.");
    } finally {
      setSummarizing(false);
    }
  }

  async function handleDraftProposal(target?: MessageItem) {
    const root = target ?? activeThreadRoot;
    if (!activeChannel || !root || !canPost) return;
    if (target && target.id !== activeThreadRoot?.id) {
      await openThread(target);
    }
    setDrafting(true);
    setThreadError("");
    setDraftResult(null);
    try {
      const response = await fetch(
        `/api/w/${slug}/channels/${activeChannel.slug}/messages/${root.id}/draft-proposal`,
        { method: "POST" },
      );
      const data = (await response.json()) as {
        proposal?: {
          id: string;
          status?: string;
          payload?: { type?: string };
          engineUsed: string;
          model: string;
        };
        error?: string;
      };
      if (!response.ok || !data.proposal) {
        setThreadError(data.error ?? "Could not draft proposal from thread.");
        return;
      }
      setDraftResult({
        id: data.proposal.id,
        type: data.proposal.payload?.type ?? "CREATE_TASK",
        status: data.proposal.status ?? "PENDING",
        engineUsed: data.proposal.engineUsed,
        model: data.proposal.model,
      });
    } catch {
      setThreadError("Could not reach proposal drafting endpoint.");
    } finally {
      setDrafting(false);
    }
  }

  const hasThread = Boolean(activeThreadRoot && activeChannel);

  return (
    <div className={`channels-layout${hasThread ? " has-thread" : ""}`}>
      {/* Left Pane: Channel Rail */}
      <aside className="channels-sidebar glass-rail" aria-label="Channels">
        <div className="rail-section">
          <div className="channels-sidebar-head">
            <button
              type="button"
              className="section-collapse-btn"
              onClick={() => setChannelsOpen((open) => !open)}
              aria-expanded={channelsOpen}
            >
              <span aria-hidden="true">{channelsOpen ? "▾" : "▸"}</span>
              <span>Channels</span>
            </button>
            {canPost && (
              <button
                className="small-button"
                type="button"
                style={{ padding: "4px 8px" }}
                onClick={() => setShowCreateModal(true)}
              >
                + New
              </button>
            )}
          </div>
          {channelsOpen && (
            <div className="channels-list">
              {channels.length === 0 ? (
                <p style={{ padding: "6px", color: "var(--muted)", fontSize: 13 }}>
                  No channels yet.
                </p>
              ) : (
                channels.map((channel) => {
                  const isActive = activeChannel?.id === channel.id;
                  const unread = isActive ? 0 : (channel.unreadCount ?? 0);
                  return (
                    <Link
                      key={channel.id}
                      href={`/w/${slug}/channels/${channel.slug}`}
                      className={`channel-link${isActive ? " active" : ""}${unread > 0 ? " unread" : ""}`}
                    >
                      <span className="channel-link-name">
                        <span aria-hidden="true">{channel.isPrivate ? "🔒" : "#"}</span>
                        <span>{channel.name}</span>
                      </span>
                      {unread > 0 ? (
                        <span className="unread-badge" aria-label={`${unread} unread`}>
                          {unread}
                        </span>
                      ) : (
                        <span className="channel-badge">{channel.messageCount}</span>
                      )}
                    </Link>
                  );
                })
              )}
            </div>
          )}
        </div>

        <div className="rail-section">
          <div className="channels-sidebar-head">
            <button
              type="button"
              className="section-collapse-btn"
              onClick={() => setJumpsOpen((open) => !open)}
              aria-expanded={jumpsOpen}
            >
              <span aria-hidden="true">{jumpsOpen ? "▾" : "▸"}</span>
              <span>Quick jumps</span>
            </button>
          </div>
          {jumpsOpen && (
            <div className="channels-list">
              <Link className="channel-link" href={`/w/${slug}/inbox`}>
                <span className="channel-link-name">↳ Agent inbox</span>
              </Link>
              <Link className="channel-link" href={`/w/${slug}/board`}>
                <span className="channel-link-name">▦ Task board</span>
              </Link>
              <Link className="channel-link" href={`/w/${slug}/docs`}>
                <span className="channel-link-name">▤ Documents</span>
              </Link>
              <Link className="channel-link" href={`/w/${slug}/audit`}>
                <span className="channel-link-name">◷ Audit log</span>
              </Link>
            </div>
          )}
        </div>

        <div style={{ marginTop: "auto", padding: "10px 6px 0", borderTop: "1px solid var(--line)" }}>
          <p style={{ margin: 0, color: "var(--muted)", fontSize: 12, lineHeight: 1.5 }}>
            Unlimited PostgreSQL history. Press <kbd className="inline-kbd">⌘K</kbd> to jump or search messages.
          </p>
        </div>
      </aside>

      {/* Center Pane: Message Stream */}
      <section className="channels-main">
        {!activeChannel ? (
          <div className="empty-state" style={{ margin: "auto" }}>
            <h2 className="section-title" style={{ marginBottom: 8 }}>Start a team channel</h2>
            <p style={{ maxWidth: 420, margin: "0 auto 18px" }}>
              Keep project discussions searchable forever and convert any thread into a reviewable proposal in the Agent inbox.
            </p>
            {canPost && (
              <button
                className="button button-primary"
                type="button"
                onClick={() => setShowCreateModal(true)}
              >
                Create Channel
              </button>
            )}
          </div>
        ) : (
          <>
            <header className="channel-header glass-header">
              <div style={{ minWidth: 0 }}>
                <h1>
                  {activeChannel.isPrivate ? "🔒 " : "#"}
                  {activeChannel.name}
                </h1>
                <p>
                  {activeChannel.description || "Shared workspace discussion with unlimited history."}
                </p>
              </div>
              <span className="live-indicator glass-pill" title="Event-driven Server-Sent Events">
                <i className={`live-dot${streamStatus === "offline" ? " offline" : ""}`} />
                {streamStatus === "live" ? "Live" : streamStatus === "connecting" ? "Connecting" : "Reconnecting"}
              </span>
            </header>

            <div className="message-feed" aria-label="Channel messages">
              {messages.length === 0 ? (
                <div className="empty-state">
                  No messages in #{activeChannel.name} yet. Start the conversation below.
                </div>
              ) : (
                messages.map((message, index) => {
                  const prev = index > 0 ? messages[index - 1] : null;
                  const currentDate = new Date(message.createdAt);
                  const prevDate = prev ? new Date(prev.createdAt) : null;
                  const showDateDivider =
                    !prevDate ||
                    currentDate.toDateString() !== prevDate.toDateString();
                  const isGrouped =
                    !showDateDivider &&
                    prev !== null &&
                    prev.authorId === message.authorId &&
                    currentDate.getTime() - prevDate!.getTime() <= FIVE_MINUTES_MS;
                  const canModify =
                    !message.optimistic &&
                    (message.authorId === currentUserId || isAdmin);
                  const isEditing = editingMessageId === message.id;

                  return (
                    <div key={message.id}>
                      {showDateDivider && (
                        <div className="date-divider">
                          <span>{formatDateLabel(currentDate)}</span>
                        </div>
                      )}
                      <article
                        className={`message-row${isGrouped ? " grouped" : ""}${message.optimistic ? " pending" : ""}${activeThreadRoot?.id === message.id ? " thread-active" : ""}`}
                      >
                        {isGrouped ? (
                          <time className="grouped-time" title={currentDate.toLocaleString()}>
                            {formatShortTime(message.createdAt)}
                          </time>
                        ) : (
                          <div className="avatar">
                            {message.authorName.slice(0, 1).toUpperCase()}
                          </div>
                        )}

                        <div style={{ minWidth: 0 }}>
                          {!isGrouped && (
                            <div className="message-meta">
                              <strong>{message.authorName}</strong>
                              <time title={currentDate.toLocaleString()}>
                                {message.optimistic
                                  ? "Sending…"
                                  : formatShortTime(message.createdAt)}
                              </time>
                            </div>
                          )}

                          {isEditing ? (
                            <div className="stack" style={{ gap: 6, marginTop: 4 }}>
                              <textarea
                                className="inline-edit-input"
                                value={editingBody}
                                onChange={(event) => setEditingBody(event.currentTarget.value)}
                                rows={2}
                                maxLength={8000}
                              />
                              <div className="inbox-actions">
                                <button
                                  type="button"
                                  className="small-button approve"
                                  disabled={editingBusy || !editingBody.trim()}
                                  onClick={() => void handleSaveEdit(message.id)}
                                >
                                  Save
                                </button>
                                <button
                                  type="button"
                                  className="small-button"
                                  disabled={editingBusy}
                                  onClick={() => {
                                    setEditingMessageId(null);
                                    setEditingBody("");
                                  }}
                                >
                                  Cancel
                                </button>
                              </div>
                            </div>
                          ) : (
                            <p className="message-body">
                              {message.body}
                              {message.editedAt && (
                                <span className="edited-tag"> (edited)</span>
                              )}
                            </p>
                          )}

                          {message.replyCount > 0 && (
                            <div className="message-actions">
                              <button
                                type="button"
                                className="thread-trigger has-replies"
                                disabled={message.optimistic}
                                onClick={() => void openThread(message)}
                              >
                                {message.replyCount}{" "}
                                {message.replyCount === 1 ? "reply" : "replies"} · Open thread
                              </button>
                            </div>
                          )}
                        </div>

                        {!message.optimistic && !isEditing && (
                          <div className="message-hover-bar" role="toolbar" aria-label="Message actions">
                            <button
                              type="button"
                              onClick={() => void openThread(message)}
                              title="Reply in thread"
                            >
                              Reply
                            </button>
                            <button
                              type="button"
                              onClick={() => void handleSummarizeThread(message)}
                              title="Summarize thread"
                            >
                              Summarize
                            </button>
                            {canPost && (
                              <button
                                type="button"
                                onClick={() => void handleDraftProposal(message)}
                                title="Draft proposal from thread"
                              >
                                Draft
                              </button>
                            )}
                            {canModify && (
                              <>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setEditingMessageId(message.id);
                                    setEditingBody(message.body);
                                  }}
                                  title="Edit message"
                                >
                                  Edit
                                </button>
                                <button
                                  type="button"
                                  className="danger-action"
                                  onClick={() => void handleDeleteMessage(message)}
                                  title="Delete message"
                                >
                                  Delete
                                </button>
                              </>
                            )}
                          </div>
                        )}
                      </article>
                    </div>
                  );
                })
              )}
              <div ref={feedEndRef} />
            </div>

            {canPost ? (
              <form className="composer glass-pill" onSubmit={handleSendMessage}>
                <div className="composer-row">
                  <textarea
                    value={composerBody}
                    onChange={(event) => setComposerBody(event.currentTarget.value)}
                    placeholder={`Message #${activeChannel.name}…`}
                    aria-label={`Message #${activeChannel.name}`}
                    rows={1}
                    maxLength={8000}
                    onKeyDown={(event) => {
                      if (event.key === "Enter" && !event.shiftKey) {
                        event.preventDefault();
                        event.currentTarget.form?.requestSubmit();
                      }
                    }}
                  />
                  <button
                    className="button button-primary"
                    type="submit"
                    disabled={!composerBody.trim()}
                    aria-label="Send message"
                    style={{ minHeight: 34, padding: "0 14px" }}
                  >
                    ↑
                  </button>
                </div>
                {(sendError || composerBody.length > 0) && (
                  <div className="composer-footer">
                    <span>Enter to send · Shift+Enter for newline</span>
                    {sendError && (
                      <span className="form-error" role="alert">
                        {sendError}
                      </span>
                    )}
                  </div>
                )}
              </form>
            ) : (
              <div className="composer glass-pill">
                <p style={{ margin: 0, color: "var(--muted)", fontSize: 13 }}>
                  Viewers have read-only access to channel messages. You can still summarize threads.
                </p>
              </div>
            )}
          </>
        )}
      </section>

      {/* Right Pane: Docked Thread + AI Inspector on desktop, drawer on mobile */}
      {hasThread && activeThreadRoot && activeChannel && (
        <aside className="thread-pane glass-drawer" aria-label="Thread and AI inspector">
          <div className="thread-pane-shell">
            <div className="thread-drawer-head">
              <div>
                <h2>Thread</h2>
                <span style={{ color: "var(--muted)", fontSize: 12 }}>
                  #{activeChannel.name}
                </span>
              </div>
              <button
                type="button"
                className="small-button"
                onClick={() => setActiveThreadRoot(null)}
              >
                Close
              </button>
            </div>

            <div className="thread-ai-bar">
              <button
                type="button"
                className="small-button"
                disabled={summarizing}
                onClick={() => void handleSummarizeThread()}
              >
                {summarizing ? "Summarizing…" : "Summarize thread"}
              </button>
              {canPost && (
                <button
                  type="button"
                  className="small-button approve"
                  disabled={drafting}
                  onClick={() => void handleDraftProposal()}
                >
                  {drafting ? "Drafting…" : "Draft proposal from thread"}
                </button>
              )}
            </div>

            <div className="thread-scroll">
              {threadSummary && (
                <div className="callout" role="status">
                  <p className="inspector-label">
                    Summary · {threadSummary.provider} ({threadSummary.model})
                    {threadSummary.usageEstimated ? " · est. tokens" : ""}
                  </p>
                  <p style={{ margin: 0, whiteSpace: "pre-wrap" }}>{threadSummary.text}</p>
                </div>
              )}

              {draftResult && (
                <div className="proposal-status-card" role="status">
                  <div className="proposal-status-head">
                    <strong>{draftResult.type.replaceAll("_", " ")}</strong>
                    <span className="pill pill-risk">{draftResult.status}</span>
                  </div>
                  <p>
                    Drafted via <strong>{draftResult.engineUsed}</strong> ({draftResult.model}). Awaiting human approval.
                  </p>
                  <Link href={`/w/${slug}/inbox`} className="proposal-status-link">
                    Open in Agent inbox →
                  </Link>
                </div>
              )}

              {threadError && (
                <p className="form-error" role="alert" style={{ margin: 0 }}>
                  {threadError}
                </p>
              )}

              <article
                className="message-row"
                style={{
                  borderBottom: "1px solid var(--line)",
                  borderRadius: 0,
                  paddingBottom: 14,
                }}
              >
                <div className="avatar">
                  {activeThreadRoot.authorName.slice(0, 1).toUpperCase()}
                </div>
                <div>
                  <div className="message-meta">
                    <strong>{activeThreadRoot.authorName}</strong>
                    <time>{new Date(activeThreadRoot.createdAt).toLocaleString()}</time>
                  </div>
                  <p className="message-body">
                    {activeThreadRoot.body}
                    {activeThreadRoot.editedAt && (
                      <span className="edited-tag"> (edited)</span>
                    )}
                  </p>
                </div>
              </article>

              {loadingThread ? (
                <div className="empty-state" style={{ padding: 24 }}>Loading replies…</div>
              ) : threadReplies.length === 0 ? (
                <p style={{ padding: "12px 10px", color: "var(--muted)", fontSize: 13 }}>
                  No replies yet. Start the thread below.
                </p>
              ) : (
                threadReplies.map((reply) => (
                  <article
                    key={reply.id}
                    className={`message-row${reply.optimistic ? " pending" : ""}`}
                  >
                    <div className="avatar">
                      {reply.authorName.slice(0, 1).toUpperCase()}
                    </div>
                    <div>
                      <div className="message-meta">
                        <strong>{reply.authorName}</strong>
                        <time>
                          {reply.optimistic
                            ? "Sending…"
                            : formatShortTime(reply.createdAt)}
                        </time>
                      </div>
                      <p className="message-body">
                        {reply.body}
                        {reply.editedAt && (
                          <span className="edited-tag"> (edited)</span>
                        )}
                      </p>
                    </div>
                  </article>
                ))
              )}
            </div>

            {canPost && (
              <div style={{ padding: "8px 12px 12px" }}>
                <form className="composer glass-pill" onSubmit={handleSendReply}>
                  <div className="composer-row">
                    <textarea
                      value={replyBody}
                      onChange={(event) => setReplyBody(event.currentTarget.value)}
                      placeholder="Reply to thread…"
                      aria-label="Reply to thread"
                      rows={1}
                      maxLength={8000}
                      onKeyDown={(event) => {
                        if (event.key === "Enter" && !event.shiftKey) {
                          event.preventDefault();
                          event.currentTarget.form?.requestSubmit();
                        }
                      }}
                    />
                    <button
                      className="button button-primary"
                      type="submit"
                      disabled={!replyBody.trim()}
                      aria-label="Send reply"
                      style={{ minHeight: 32, padding: "0 12px" }}
                    >
                      ↑
                    </button>
                  </div>
                </form>
              </div>
            )}
          </div>
        </aside>
      )}

      {showCreateModal && (
        <div
          className="modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label="Create channel"
          onClick={(event) => {
            if (event.target === event.currentTarget) setShowCreateModal(false);
          }}
        >
          <form className="modal-card glass-modal stack" onSubmit={handleCreateChannel}>
            <div>
              <h2>Create channel</h2>
              <p>Organize work around focused, searchable team discussions.</p>
            </div>
            <label className="field" style={{ margin: 0 }}>
              CHANNEL NAME
              <input
                value={newChannelName}
                onChange={(event) => setNewChannelName(event.currentTarget.value)}
                required
                minLength={2}
                maxLength={64}
                placeholder="launch-ops"
              />
            </label>
            <label className="field" style={{ margin: 0 }}>
              DESCRIPTION (OPTIONAL)
              <input
                value={newChannelDesc}
                onChange={(event) => setNewChannelDesc(event.currentTarget.value)}
                maxLength={300}
                placeholder="Coordinate rollout tasks and partner handoffs"
              />
            </label>
            <label style={{ display: "inline-flex", alignItems: "center", gap: 8, fontSize: 13 }}>
              <input
                type="checkbox"
                checked={newChannelPrivate}
                onChange={(event) => setNewChannelPrivate(event.currentTarget.checked)}
              />
              Mark as private channel
            </label>
            {createError && (
              <p className="form-error" role="alert" style={{ margin: 0 }}>
                {createError}
              </p>
            )}
            <div className="inbox-actions" style={{ justifyContent: "flex-end" }}>
              <button
                className="small-button"
                type="button"
                onClick={() => setShowCreateModal(false)}
              >
                Cancel
              </button>
              <button
                className="button button-primary"
                type="submit"
                disabled={creatingChannel}
              >
                {creatingChannel ? "Creating…" : "Create Channel"}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
