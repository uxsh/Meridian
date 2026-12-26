"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import type { FormEvent } from "react";
import { useRouter } from "next/navigation";
import type { SerializedChannel, SerializedMessage } from "@/lib/channels";

type MessageItem = SerializedMessage & { optimistic?: boolean };

export function ChannelsWorkspace({
  slug,
  currentUserId,
  currentUserName,
  canPost,
  initialChannels,
  activeChannel,
  initialMessages,
}: {
  slug: string;
  currentUserId: string;
  currentUserName: string;
  canPost: boolean;
  initialChannels: SerializedChannel[];
  activeChannel: SerializedChannel | null;
  initialMessages: SerializedMessage[];
}) {
  const router = useRouter();
  const [channels, setChannels] = useState<SerializedChannel[]>(initialChannels);
  const [messages, setMessages] = useState<MessageItem[]>(initialMessages);
  const [composerBody, setComposerBody] = useState("");
  const [sendError, setSendError] = useState("");
  const [streamStatus, setStreamStatus] = useState<"connecting" | "live" | "offline">("connecting");

  const [showCreateModal, setShowCreateModal] = useState(false);
  const [newChannelName, setNewChannelName] = useState("");
  const [newChannelDesc, setNewChannelDesc] = useState("");
  const [newChannelPrivate, setNewChannelPrivate] = useState(false);
  const [createError, setCreateError] = useState("");
  const [creatingChannel, setCreatingChannel] = useState(false);

  const [activeThreadRoot, setActiveThreadRoot] = useState<MessageItem | null>(null);
  const [threadReplies, setThreadReplies] = useState<MessageItem[]>([]);
  const [loadingThread, setLoadingThread] = useState(false);
  const [replyBody, setReplyBody] = useState("");
  const [threadSummary, setThreadSummary] = useState<{
    text: string;
    provider: string;
    model: string;
  } | null>(null);
  const [summarizing, setSummarizing] = useState(false);
  const [drafting, setDrafting] = useState(false);
  const [draftResult, setDraftResult] = useState<{
    id: string;
    engineUsed: string;
    model: string;
  } | null>(null);
  const [threadError, setThreadError] = useState("");

  const activeThreadRef = useRef<string | null>(null);
  const seenReplyIdsRef = useRef<Set<string>>(new Set());
  const feedEndRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    activeThreadRef.current = activeThreadRoot?.id ?? null;
  }, [activeThreadRoot]);

  useEffect(() => {
    feedEndRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [messages.length]);

  useEffect(() => {
    if (!activeChannel) return;
    const channelId = activeChannel.id;
    let source: EventSource | null = null;
    try {
      source = new EventSource(`/api/w/${slug}/events`);
      source.onopen = () => setStreamStatus("live");
      source.onerror = () => setStreamStatus("offline");
      source.addEventListener("message", (event) => {
        try {
          const incoming = JSON.parse(event.data) as SerializedMessage;
          if (incoming.channelId !== channelId) return;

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
    } catch {
      queueMicrotask(() => setStreamStatus("offline"));
    }
    return () => {
      source?.close();
    };
  }, [slug, activeChannel]);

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

  async function handleSummarizeThread() {
    if (!activeChannel || !activeThreadRoot) return;
    setSummarizing(true);
    setThreadError("");
    setThreadSummary(null);
    try {
      const response = await fetch(
        `/api/w/${slug}/channels/${activeChannel.slug}/messages/${activeThreadRoot.id}/summarize`,
        { method: "POST" },
      );
      const data = (await response.json()) as {
        summary?: string;
        provider?: string;
        model?: string;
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
      });
    } catch {
      setThreadError("Could not reach thread summarization endpoint.");
    } finally {
      setSummarizing(false);
    }
  }

  async function handleDraftProposal() {
    if (!activeChannel || !activeThreadRoot || !canPost) return;
    setDrafting(true);
    setThreadError("");
    setDraftResult(null);
    try {
      const response = await fetch(
        `/api/w/${slug}/channels/${activeChannel.slug}/messages/${activeThreadRoot.id}/draft-proposal`,
        { method: "POST" },
      );
      const data = (await response.json()) as {
        proposal?: { id: string; engineUsed: string; model: string };
        error?: string;
      };
      if (!response.ok || !data.proposal) {
        setThreadError(data.error ?? "Could not draft proposal from thread.");
        return;
      }
      setDraftResult(data.proposal);
    } catch {
      setThreadError("Could not reach proposal drafting endpoint.");
    } finally {
      setDrafting(false);
    }
  }

  return (
    <div className="channels-layout">
      <aside className="channels-sidebar" aria-label="Channels">
        <div className="channels-sidebar-head">
          <h2>Channels</h2>
          {canPost && (
            <button
              className="small-button"
              type="button"
              style={{ padding: "5px 9px" }}
              onClick={() => setShowCreateModal(true)}
            >
              + New
            </button>
          )}
        </div>
        <div className="channels-list">
          {channels.length === 0 ? (
            <p style={{ padding: "8px 6px", color: "var(--muted)", fontSize: 13 }}>
              No channels yet.
            </p>
          ) : (
            channels.map((channel) => {
              const isActive = activeChannel?.id === channel.id;
              return (
                <Link
                  key={channel.id}
                  href={`/w/${slug}/channels/${channel.slug}`}
                  className={`channel-link${isActive ? " active" : ""}`}
                >
                  <span className="channel-link-name">
                    <span aria-hidden="true">{channel.isPrivate ? "🔒" : "#"}</span>
                    <span>{channel.name}</span>
                  </span>
                  <span className="channel-badge">{channel.messageCount}</span>
                </Link>
              );
            })
          )}
        </div>
        <div style={{ marginTop: "auto", padding: "10px 6px 0", borderTop: "1px solid var(--line)" }}>
          <p style={{ margin: 0, color: "var(--muted)", fontSize: 12, lineHeight: 1.5 }}>
            Unlimited message history stored in PostgreSQL. No 90-day cutoff.
          </p>
        </div>
      </aside>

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
            <header className="channel-header">
              <div>
                <h1>
                  {activeChannel.isPrivate ? "🔒 " : "#"}
                  {activeChannel.name}
                </h1>
                <p>
                  {activeChannel.description || "Shared workspace discussion with unlimited history."}
                </p>
              </div>
              <span className="live-indicator" title="Server-Sent Events live connection">
                <i className={`live-dot${streamStatus === "offline" ? " offline" : ""}`} />
                {streamStatus === "live" ? "Live SSE" : streamStatus === "connecting" ? "Connecting" : "Reconnecting"}
              </span>
            </header>

            <div className="message-feed" aria-label="Channel messages">
              {messages.length === 0 ? (
                <div className="empty-state">
                  No messages in #{activeChannel.name} yet. Start the conversation below.
                </div>
              ) : (
                messages.map((message) => (
                  <article
                    key={message.id}
                    className={`message-row${message.optimistic ? " pending" : ""}`}
                  >
                    <div className="avatar">
                      {message.authorName.slice(0, 1).toUpperCase()}
                    </div>
                    <div>
                      <div className="message-meta">
                        <strong>{message.authorName}</strong>
                        <time>
                          {message.optimistic
                            ? "Sending…"
                            : new Date(message.createdAt).toLocaleString()}
                        </time>
                      </div>
                      <p className="message-body">{message.body}</p>
                      <div className="message-actions">
                        <button
                          type="button"
                          className={`thread-trigger${message.replyCount > 0 ? " has-replies" : ""}`}
                          disabled={message.optimistic}
                          onClick={() => void openThread(message)}
                        >
                          {message.replyCount > 0
                            ? `${message.replyCount} ${message.replyCount === 1 ? "reply" : "replies"} · Open thread`
                            : "Reply in thread"}
                        </button>
                      </div>
                    </div>
                  </article>
                ))
              )}
              <div ref={feedEndRef} />
            </div>

            {canPost ? (
              <form className="composer" onSubmit={handleSendMessage}>
                <div className="composer-row">
                  <textarea
                    value={composerBody}
                    onChange={(event) => setComposerBody(event.currentTarget.value)}
                    placeholder={`Message #${activeChannel.name}…`}
                    aria-label={`Message #${activeChannel.name}`}
                    rows={2}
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
                  >
                    Send
                  </button>
                </div>
                {sendError && <p className="form-error" role="alert" style={{ margin: 0 }}>{sendError}</p>}
              </form>
            ) : (
              <div className="composer">
                <p style={{ margin: 0, color: "var(--muted)", fontSize: 13 }}>
                  Viewers have read-only access to channel messages. You can still summarize threads.
                </p>
              </div>
            )}
          </>
        )}
      </section>

      {activeThreadRoot && activeChannel && (
        <div
          className="thread-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label="Thread replies"
          onClick={(event) => {
            if (event.target === event.currentTarget) setActiveThreadRoot(null);
          }}
        >
          <div className="thread-drawer">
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
                  <p style={{ margin: "0 0 6px", fontSize: 11, fontWeight: 700, letterSpacing: ".06em", textTransform: "uppercase", color: "var(--accent)" }}>
                    Summary · {threadSummary.provider} ({threadSummary.model})
                  </p>
                  <p style={{ margin: 0, whiteSpace: "pre-wrap" }}>{threadSummary.text}</p>
                </div>
              )}

              {draftResult && (
                <div className="callout" role="status">
                  <p style={{ margin: 0 }}>
                    Pending proposal created via <strong>{draftResult.engineUsed}</strong> ({draftResult.model}).{" "}
                    <Link
                      href={`/w/${slug}/inbox`}
                      style={{ color: "var(--accent)", fontWeight: 650, textDecoration: "underline", textUnderlineOffset: 3 }}
                    >
                      Review in Agent inbox →
                    </Link>
                  </p>
                </div>
              )}

              {threadError && (
                <p className="form-error" role="alert" style={{ margin: 0 }}>
                  {threadError}
                </p>
              )}

              <article className="message-row" style={{ borderBottom: "1px solid var(--line)", borderRadius: 0, paddingBottom: 14 }}>
                <div className="avatar">
                  {activeThreadRoot.authorName.slice(0, 1).toUpperCase()}
                </div>
                <div>
                  <div className="message-meta">
                    <strong>{activeThreadRoot.authorName}</strong>
                    <time>{new Date(activeThreadRoot.createdAt).toLocaleString()}</time>
                  </div>
                  <p className="message-body">{activeThreadRoot.body}</p>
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
                            : new Date(reply.createdAt).toLocaleString()}
                        </time>
                      </div>
                      <p className="message-body">{reply.body}</p>
                    </div>
                  </article>
                ))
              )}
            </div>

            {canPost && (
              <form className="composer" style={{ padding: "12px 18px" }} onSubmit={handleSendReply}>
                <div className="composer-row">
                  <textarea
                    value={replyBody}
                    onChange={(event) => setReplyBody(event.currentTarget.value)}
                    placeholder="Reply to thread…"
                    aria-label="Reply to thread"
                    rows={2}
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
                  >
                    Reply
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>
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
          <form className="modal-card stack" onSubmit={handleCreateChannel}>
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
            {createError && <p className="form-error" role="alert" style={{ margin: 0 }}>{createError}</p>}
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
