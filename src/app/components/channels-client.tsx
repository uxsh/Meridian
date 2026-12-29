"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import type { FormEvent } from "react";
import { useRouter } from "next/navigation";
import { RichMessage, type CustomEmojiMap } from "@/app/components/rich-message";
import {
  EXTENDED_EMOJIS,
  type SerializedChannel,
  type SerializedChannelMember,
  type SerializedMessage,
  type SerializedReaction,
} from "@/lib/channels";
import { formatDate, formatDateTime, formatTime } from "@/lib/format-date";

type MessageItem = SerializedMessage & { optimistic?: boolean };

type WorkspaceMemberItem = {
  userId: string;
  displayName: string;
  email: string;
  role: string;
};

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
  const today = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  const target = Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate());
  const diffDays = Math.round((today - target) / (24 * 60 * 60 * 1_000));
  if (diffDays === 0) return "Today";
  if (diffDays === 1) return "Yesterday";
  return formatDate(date);
}

function formatShortTime(iso: string): string {
  return formatTime(iso);
}

function draftStorageKey(slug: string, channelSlug: string): string {
  return `meridian:draft:${slug}:${channelSlug}`;
}

function parseRemindCommand(raw: string): { dueAt: Date; text: string } | null {
  const match = /^\/remind\s+(\S+)\s+(.+)$/i.exec(raw.trim());
  if (!match) return null;
  const spec = match[1].toLowerCase();
  const text = match[2].trim();
  if (!text) return null;
  const now = Date.now();
  if (spec === "tomorrow") {
    return { dueAt: new Date(now + 24 * 60 * 60_000), text };
  }
  const rel = /^(\d+)([smhd])$/.exec(spec);
  if (!rel) return null;
  const amount = Number(rel[1]);
  const unit = rel[2];
  const ms =
    unit === "s"
      ? amount * 1_000
      : unit === "m"
        ? amount * 60_000
        : unit === "h"
          ? amount * 3_600_000
          : amount * 86_400_000;
  return { dueAt: new Date(now + ms), text };
}

export function ChannelsWorkspace({
  slug,
  currentUserId,
  currentUserName,
  isAdmin,
  canPost,
  initialChannels,
  activeChannel,
  activeChannelCreatedById = null,
  initialMessages,
  initialHasMore = false,
  initialNextCursor = null,
  workspaceMembers = [],
  initialOnlineUserIds = [],
}: {
  slug: string;
  currentUserId: string;
  currentUserName: string;
  isAdmin: boolean;
  canPost: boolean;
  initialChannels: SerializedChannel[];
  activeChannel: SerializedChannel | null;
  activeChannelCreatedById?: string | null;
  initialMessages: SerializedMessage[];
  initialHasMore?: boolean;
  initialNextCursor?: string | null;
  workspaceMembers?: WorkspaceMemberItem[];
  initialOnlineUserIds?: string[];
}) {
  const router = useRouter();
  const [channels, setChannels] = useState<SerializedChannel[]>(initialChannels);
  const [messages, setMessages] = useState<MessageItem[]>(initialMessages);
  const [hasMoreMessages, setHasMoreMessages] = useState<boolean>(initialHasMore);
  const [nextCursor, setNextCursor] = useState<string | null>(initialNextCursor);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [onlineUserIds, setOnlineUserIds] = useState<string[]>(initialOnlineUserIds);
  const [composerBody, setComposerBody] = useState(() => {
    if (typeof window === "undefined" || !activeChannel) return "";
    try {
      return window.localStorage.getItem(draftStorageKey(slug, activeChannel.slug)) ?? "";
    } catch {
      return "";
    }
  });
  const [sendError, setSendError] = useState("");
  const [mentionQuery, setMentionQuery] = useState<string | null>(null);
  const [mentionIndex, setMentionIndex] = useState(0);
  const [streamStatus, setStreamStatus] = useState<"connecting" | "live" | "offline">("connecting");

  const [channelsOpen, setChannelsOpen] = useState(true);
  const [dmsOpen, setDmsOpen] = useState(true);
  const [jumpsOpen, setJumpsOpen] = useState(true);

  const [showCreateModal, setShowCreateModal] = useState(false);
  const [newChannelName, setNewChannelName] = useState("");
  const [newChannelDesc, setNewChannelDesc] = useState("");
  const [newChannelPrivate, setNewChannelPrivate] = useState(false);
  const [newChannelMemberIds, setNewChannelMemberIds] = useState<string[]>([]);
  const [createError, setCreateError] = useState("");
  const [creatingChannel, setCreatingChannel] = useState(false);

  const [showDmModal, setShowDmModal] = useState(false);
  const [dmSelectedMemberIds, setDmSelectedMemberIds] = useState<string[]>([]);
  const [dmError, setDmError] = useState("");
  const [creatingDm, setCreatingDm] = useState(false);

  const [showMembersModal, setShowMembersModal] = useState(false);
  const [activeMembers, setActiveMembers] = useState<SerializedChannelMember[]>(
    activeChannel?.members ?? [],
  );
  const [memberActionError, setMemberActionError] = useState("");
  const [memberBusyId, setMemberBusyId] = useState<string | null>(null);

  const [showPinsModal, setShowPinsModal] = useState(false);
  const [pinsDrawerTab, setPinsDrawerTab] = useState<"pins" | "canvas" | "settings">("pins");
  const [channelTopic, setChannelTopic] = useState(activeChannel?.topic ?? "");
  const [channelCanvas, setChannelCanvas] = useState(activeChannel?.canvas ?? "");
  const [channelIsAnnouncement, setChannelIsAnnouncement] = useState(Boolean(activeChannel?.isAnnouncement));
  const [channelReadOnlyViewers, setChannelReadOnlyViewers] = useState(
    activeChannel?.readOnlyForViewers !== false,
  );
  const [channelRetentionDays, setChannelRetentionDays] = useState(
    activeChannel?.retentionDays ? String(activeChannel.retentionDays) : "",
  );
  const [channelArchived, setChannelArchived] = useState(Boolean(activeChannel?.archivedAt));
  const [drawerNotice, setDrawerNotice] = useState("");
  const [reactionPickerId, setReactionPickerId] = useState<string | null>(null);
  const [mobileChannelsOpen, setMobileChannelsOpen] = useState(false);

  const [customEmojis, setCustomEmojis] = useState<
    Array<{ id: string; shortcode: string; dataUrl: string }>
  >([]);
  const [emojiShortcode, setEmojiShortcode] = useState("");
  const [emojiFile, setEmojiFile] = useState<File | null>(null);

  const [typingUsers, setTypingUsers] = useState<Map<string, { name: string; until: number }>>(
    () => new Map(),
  );
  const lastTypingPingRef = useRef(0);

  const [dueReminders, setDueReminders] = useState<Array<{ id: string; text: string }>>([]);
  const [highlightedMsgId, setHighlightedMsgId] = useState<string | null>(null);
  const [noticeToast, setNoticeToast] = useState("");

  const [notifPerm, setNotifPerm] = useState<NotificationPermission | "unsupported">(() => {
    if (typeof window === "undefined" || !("Notification" in window)) return "unsupported";
    return window.Notification.permission;
  });

  const [forwardMsg, setForwardMsg] = useState<MessageItem | null>(null);
  const [forwardTargetSlug, setForwardTargetSlug] = useState("");
  const [forwardNote, setForwardNote] = useState("");

  const [taskMsg, setTaskMsg] = useState<MessageItem | null>(null);
  const [taskTitle, setTaskTitle] = useState("");
  const [taskDesc, setTaskDesc] = useState("");

  const [showSchedulePicker, setShowSchedulePicker] = useState(false);
  const [scheduleAt, setScheduleAt] = useState("");
  const [scheduledMessages, setScheduledMessages] = useState<MessageItem[]>([]);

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
  const lastMessageIdRef = useRef<string | null>(
    initialMessages[initialMessages.length - 1]?.id ?? null,
  );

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

  // Refresh online presence periodically without blocking rendering.
  useEffect(() => {
    const refresh = () => {
      void fetch(`/api/w/${slug}/presence`)
        .then((res) => (res.ok ? res.json() : null))
        .then((data: { onlineUserIds?: string[] } | null) => {
          if (data?.onlineUserIds) setOnlineUserIds(data.onlineUserIds);
        })
        .catch(() => {});
    };
    const timer = setInterval(refresh, 30_000);
    return () => clearInterval(timer);
  }, [slug]);

  // Load custom emojis and scheduled messages once per channel.
  useEffect(() => {
    void fetch(`/api/w/${slug}/emojis`)
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { emojis?: Array<{ id: string; shortcode: string; dataUrl: string }> } | null) => {
        if (data?.emojis) setCustomEmojis(data.emojis);
      })
      .catch(() => {});
    if (!activeChannel) return;
    void fetch(`/api/w/${slug}/channels/${activeChannel.slug}/messages?scheduled=1`)
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { messages?: MessageItem[] } | null) => {
        if (data?.messages) setScheduledMessages(data.messages);
      })
      .catch(() => {});
  }, [slug, activeChannel]);

  // Deep-link ?msg=<id> scroll and highlight.
  useEffect(() => {
    if (typeof window === "undefined") return;
    const msgId = new URLSearchParams(window.location.search).get("msg");
    if (!msgId) return;
    const start = setTimeout(() => {
      setHighlightedMsgId(msgId);
      const el = document.getElementById(`msg-${msgId}`);
      if (el) {
        el.scrollIntoView({ behavior: "smooth", block: "center" });
      }
    }, 0);
    const clear = setTimeout(() => setHighlightedMsgId(null), 4000);
    return () => {
      clearTimeout(start);
      clearTimeout(clear);
    };
  }, [activeChannel?.slug, messages.length]);

  // Keyboard shortcut: Escape closes drawers/modals.
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") {
        setShowPinsModal(false);
        setForwardMsg(null);
        setTaskMsg(null);
        setReactionPickerId(null);
        setActiveThreadRoot(null);
        setMobileChannelsOpen(false);
        setShowSchedulePicker(false);
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  // Update document.title unread tab badge.
  useEffect(() => {
    if (typeof document === "undefined") return;
    const totalUnread = channels.reduce(
      (sum, ch) => sum + (ch.id === activeChannel?.id ? 0 : (ch.unreadCount ?? 0)),
      0,
    );
    document.title = totalUnread > 0 ? `(${totalUnread}) Meridian` : "Meridian";
    return () => {
      document.title = "Meridian";
    };
  }, [channels, activeChannel?.id]);

  // Prune stale typing indicators.
  useEffect(() => {
    if (typingUsers.size === 0) return;
    const timer = setInterval(() => {
      const now = Date.now();
      setTypingUsers((prev) => {
        const next = new Map(prev);
        let changed = false;
        for (const [uid, info] of next.entries()) {
          if (info.until <= now) {
            next.delete(uid);
            changed = true;
          }
        }
        return changed ? next : prev;
      });
    }, 1000);
    return () => clearInterval(timer);
  }, [typingUsers.size]);

  useEffect(() => {
    const newestId = messages[messages.length - 1]?.id ?? null;
    if (newestId && newestId !== lastMessageIdRef.current) {
      lastMessageIdRef.current = newestId;
      feedEndRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
    }
  }, [messages]);

  async function handleLoadOlderMessages() {
    if (!activeChannel || !nextCursor || loadingOlder) return;
    setLoadingOlder(true);
    try {
      const response = await fetch(
        `/api/w/${slug}/channels/${activeChannel.slug}/messages?cursor=${encodeURIComponent(nextCursor)}&limit=50`,
      );
      if (!response.ok) return;
      const data = (await response.json()) as {
        messages?: MessageItem[];
        hasMore?: boolean;
        nextCursor?: string | null;
      };
      const older = data.messages ?? [];
      if (older.length > 0) {
        setMessages((current) => {
          const seen = new Set(current.map((item) => item.id));
          const uniqueOlder = older.filter((item) => !seen.has(item.id));
          return [...uniqueOlder, ...current];
        });
      }
      setHasMoreMessages(Boolean(data.hasMore));
      setNextCursor(data.nextCursor ?? null);
    } finally {
      setLoadingOlder(false);
    }
  }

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
              if (
                typeof window !== "undefined" &&
                "Notification" in window &&
                window.Notification.permission === "granted" &&
                document.hidden
              ) {
                new window.Notification(`New message from ${incoming.authorName}`, {
                  body: incoming.body.slice(0, 120),
                });
              }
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

      source.addEventListener("reaction_updated", (event) => {
        try {
          const update = JSON.parse(event.data) as {
            messageId: string;
            channelId: string;
            reactions: SerializedReaction[];
          };
          if (update.channelId !== channelId) return;
          setMessages((current) =>
            current.map((item) =>
              item.id === update.messageId ? { ...item, reactions: update.reactions } : item,
            ),
          );
          setActiveThreadRoot((current) =>
            current?.id === update.messageId
              ? { ...current, reactions: update.reactions }
              : current,
          );
          setThreadReplies((current) =>
            current.map((item) =>
              item.id === update.messageId ? { ...item, reactions: update.reactions } : item,
            ),
          );
        } catch {
          // Ignore malformed event payloads safely.
        }
      });

      source.addEventListener("pin_updated", (event) => {
        try {
          const update = JSON.parse(event.data) as {
            messageId: string;
            channelId: string;
            pinnedAt: string | null;
            pinnedById: string | null;
          };
          if (update.channelId !== channelId) return;
          setMessages((current) =>
            current.map((item) =>
              item.id === update.messageId
                ? { ...item, pinnedAt: update.pinnedAt, pinnedById: update.pinnedById }
                : item,
            ),
          );
          setActiveThreadRoot((current) =>
            current?.id === update.messageId
              ? { ...current, pinnedAt: update.pinnedAt, pinnedById: update.pinnedById }
              : current,
          );
        } catch {
          // Ignore malformed event payloads safely.
        }
      });

      source.addEventListener("typing", (event) => {
        try {
          const payload = JSON.parse(event.data) as {
            channelId: string;
            userId: string;
            displayName: string;
          };
          if (payload.channelId !== channelId || payload.userId === currentUserId) return;
          setTypingUsers((prev) => {
            const next = new Map(prev);
            next.set(payload.userId, { name: payload.displayName, until: Date.now() + 4500 });
            return next;
          });
        } catch {
          // Ignore malformed event.
        }
      });

      source.addEventListener("reminder", (event) => {
        try {
          const rem = JSON.parse(event.data) as { id: string; text: string };
          setDueReminders((prev) =>
            prev.some((r) => r.id === rem.id) ? prev : [...prev, rem],
          );
          if (
            typeof window !== "undefined" &&
            "Notification" in window &&
            window.Notification.permission === "granted"
          ) {
            new window.Notification("Meridian Reminder", { body: rem.text });
          }
        } catch {
          // Ignore malformed event.
        }
      });

      source.addEventListener("channel_updated", (event) => {
        try {
          const upd = JSON.parse(event.data) as {
            channelId: string;
            topic?: string;
            archivedAt?: string | null;
            isAnnouncement?: boolean;
            readOnlyForViewers?: boolean;
          };
          if (upd.channelId === channelId) {
            if (upd.topic !== undefined) setChannelTopic(upd.topic);
            if (upd.archivedAt !== undefined) setChannelArchived(Boolean(upd.archivedAt));
            if (upd.isAnnouncement !== undefined) setChannelIsAnnouncement(upd.isAnnouncement);
            if (upd.readOnlyForViewers !== undefined) setChannelReadOnlyViewers(upd.readOnlyForViewers);
          }
        } catch {
          // Ignore malformed event.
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
          memberIds: newChannelPrivate ? newChannelMemberIds : undefined,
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
      setNewChannelMemberIds([]);
      setShowCreateModal(false);
      router.push(`/w/${slug}/channels/${data.channel.slug}`);
      router.refresh();
    } catch {
      setCreateError("Network error while creating channel.");
    } finally {
      setCreatingChannel(false);
    }
  }

  async function handleStartDm(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (dmSelectedMemberIds.length === 0) {
      setDmError("Choose at least one teammate.");
      return;
    }
    setCreatingDm(true);
    setDmError("");
    try {
      const response = await fetch(`/api/w/${slug}/channels/direct`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ memberIds: dmSelectedMemberIds }),
      });
      const data = (await response.json()) as {
        channel?: SerializedChannel;
        error?: string;
      };
      if (!response.ok || !data.channel) {
        setDmError(data.error ?? "Could not start direct message.");
        return;
      }
      setChannels((current) =>
        current.some((ch) => ch.id === data.channel!.id)
          ? current
          : [...current, data.channel!],
      );
      setDmSelectedMemberIds([]);
      setShowDmModal(false);
      router.push(`/w/${slug}/channels/${data.channel.slug}`);
      router.refresh();
    } catch {
      setDmError("Network error while starting direct message.");
    } finally {
      setCreatingDm(false);
    }
  }

  async function handleToggleReaction(message: MessageItem, emoji: string) {
    if (!activeChannel || message.optimistic) return;
    setReactionPickerId(null);
    try {
      const response = await fetch(
        `/api/w/${slug}/channels/${activeChannel.slug}/messages/${message.id}/reactions`,
        {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ emoji }),
        },
      );
      const data = (await response.json()) as {
        reactions?: SerializedReaction[];
        error?: string;
      };
      if (!response.ok || !data.reactions) {
        setSendError(data.error ?? "Could not update reaction.");
        return;
      }
      setMessages((current) =>
        current.map((item) =>
          item.id === message.id ? { ...item, reactions: data.reactions } : item,
        ),
      );
      setActiveThreadRoot((current) =>
        current?.id === message.id ? { ...current, reactions: data.reactions } : current,
      );
      setThreadReplies((current) =>
        current.map((item) =>
          item.id === message.id ? { ...item, reactions: data.reactions } : item,
        ),
      );
    } catch {
      setSendError("Network error while updating reaction.");
    }
  }

  async function handleTogglePin(message: MessageItem) {
    if (!activeChannel || message.optimistic || !canPost) return;
    try {
      const response = await fetch(
        `/api/w/${slug}/channels/${activeChannel.slug}/messages/${message.id}/pin`,
        { method: "POST" },
      );
      const data = (await response.json()) as {
        pinnedAt?: string | null;
        pinnedById?: string | null;
        error?: string;
      };
      if (!response.ok) {
        setSendError(data.error ?? "Could not update pin.");
        return;
      }
      setMessages((current) =>
        current.map((item) =>
          item.id === message.id
            ? {
                ...item,
                pinnedAt: data.pinnedAt ?? null,
                pinnedById: data.pinnedById ?? null,
              }
            : item,
        ),
      );
    } catch {
      setSendError("Network error while updating pin.");
    }
  }

  async function handleAddChannelMember(userId: string) {
    if (!activeChannel) return;
    setMemberBusyId(userId);
    setMemberActionError("");
    try {
      const response = await fetch(
        `/api/w/${slug}/channels/${activeChannel.slug}/members`,
        {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ userId }),
        },
      );
      const data = (await response.json()) as {
        member?: SerializedChannelMember;
        error?: string;
      };
      if (!response.ok || !data.member) {
        setMemberActionError(data.error ?? "Could not add member.");
        return;
      }
      setActiveMembers((current) =>
        current.some((m) => m.userId === data.member!.userId)
          ? current
          : [...current, data.member!],
      );
      router.refresh();
    } catch {
      setMemberActionError("Network error while adding member.");
    } finally {
      setMemberBusyId(null);
    }
  }

  async function handleRemoveChannelMember(userId: string) {
    if (!activeChannel) return;
    setMemberBusyId(userId);
    setMemberActionError("");
    try {
      const response = await fetch(
        `/api/w/${slug}/channels/${activeChannel.slug}/members`,
        {
          method: "DELETE",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ userId }),
        },
      );
      const data = (await response.json()) as { error?: string };
      if (!response.ok) {
        setMemberActionError(data.error ?? "Could not remove member.");
        return;
      }
      setActiveMembers((current) => current.filter((m) => m.userId !== userId));
      if (userId === currentUserId) {
        setShowMembersModal(false);
        router.push(`/w/${slug}/channels`);
      }
      router.refresh();
    } catch {
      setMemberActionError("Network error while removing member.");
    } finally {
      setMemberBusyId(null);
    }
  }

  function flashToast(msg: string) {
    setNoticeToast(msg);
    setTimeout(() => setNoticeToast((prev) => (prev === msg ? "" : prev)), 3000);
  }

  function pingTyping() {
    if (!activeChannel) return;
    const now = Date.now();
    if (now - lastTypingPingRef.current < 3000) return;
    lastTypingPingRef.current = now;
    void fetch(`/api/w/${slug}/channels/${activeChannel.slug}/typing`, {
      method: "POST",
    }).catch(() => {});
  }

  async function handleToggleSaveMessage(message: MessageItem) {
    const res = await fetch(`/api/w/${slug}/saved`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ messageId: message.id }),
    });
    if (!res.ok) return;
    const data = (await res.json()) as { saved: boolean };
    setMessages((prev) =>
      prev.map((m) => (m.id === message.id ? { ...m, saved: data.saved } : m)),
    );
    flashToast(data.saved ? "Saved to bookmarks." : "Removed from bookmarks.");
  }

  function handleCopyPermalink(message: MessageItem) {
    if (!activeChannel || typeof window === "undefined") return;
    const url = `${window.location.origin}/w/${slug}/channels/${activeChannel.slug}?msg=${encodeURIComponent(message.id)}`;
    void navigator.clipboard?.writeText(url);
    flashToast("Message link copied.");
  }

  async function handleForwardSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!activeChannel || !forwardMsg || !forwardTargetSlug) return;
    const res = await fetch(
      `/api/w/${slug}/channels/${activeChannel.slug}/messages/${forwardMsg.id}/forward`,
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ targetChannelSlug: forwardTargetSlug, note: forwardNote.trim() || undefined }),
      },
    );
    if (!res.ok) {
      const d = (await res.json()) as { error?: string };
      setSendError(d.error ?? "Could not forward message.");
      return;
    }
    setForwardMsg(null);
    setForwardNote("");
    flashToast(`Forwarded to #${forwardTargetSlug}.`);
  }

  async function handleCreateTaskFromMsg(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!taskTitle.trim()) return;
    const res = await fetch(`/api/w/${slug}/tasks`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ title: taskTitle.trim(), description: taskDesc.trim() }),
    });
    if (!res.ok) {
      const d = (await res.json()) as { error?: string };
      setSendError(d.error ?? "Could not create task.");
      return;
    }
    setTaskMsg(null);
    setTaskTitle("");
    setTaskDesc("");
    flashToast("Task created on the board.");
  }

  async function handleSaveChannelMeta(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!activeChannel) return;
    setDrawerNotice("");
    const res = await fetch(`/api/w/${slug}/channels/${activeChannel.slug}`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        topic: channelTopic.trim(),
        canvas: channelCanvas,
        ...(canManageChannelMembers
          ? {
              isAnnouncement: channelIsAnnouncement,
              readOnlyForViewers: channelReadOnlyViewers,
              retentionDays: channelRetentionDays.trim() ? Number(channelRetentionDays) : null,
              archived: channelArchived,
            }
          : {}),
      }),
    });
    if (!res.ok) {
      const d = (await res.json()) as { error?: string };
      setDrawerNotice(d.error ?? "Could not save channel settings.");
      return;
    }
    setDrawerNotice("Saved.");
    router.refresh();
  }

  async function handleUploadCustomEmoji(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!emojiFile || !emojiShortcode.trim()) return;
    const fd = new FormData();
    fd.append("shortcode", emojiShortcode.trim().toLowerCase());
    fd.append("file", emojiFile);
    const res = await fetch(`/api/w/${slug}/emojis`, { method: "POST", body: fd });
    const d = (await res.json()) as { emoji?: { id: string; shortcode: string; dataUrl: string }; error?: string };
    if (!res.ok || !d.emoji) {
      setSendError(d.error ?? "Could not upload emoji.");
      return;
    }
    setCustomEmojis((prev) => [...prev, d.emoji!]);
    setEmojiShortcode("");
    setEmojiFile(null);
    flashToast(`Added :${d.emoji.shortcode}:`);
  }

  async function enableDesktopNotifications() {
    if (typeof window === "undefined" || !("Notification" in window)) return;
    const perm = await window.Notification.requestPermission();
    setNotifPerm(perm);
    if (perm === "granted") flashToast("Desktop notifications enabled.");
  }

  async function handleSendMessage(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!activeChannel || !canPost) return;
    const text = composerBody.trim();
    if (!text) return;

    // /remind <time> <text> slash command
    const remind = parseRemindCommand(text);
    if (remind) {
      setComposerBody("");
      const res = await fetch(`/api/w/${slug}/reminders`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          text: remind.text,
          dueAt: remind.dueAt.toISOString(),
          channelId: activeChannel.id,
        }),
      });
      if (res.ok) {
        flashToast(`Reminder set for ${remind.dueAt.toLocaleTimeString()}.`);
      } else {
        setSendError("Could not save reminder.");
      }
      return;
    }

    const deliverAtIso =
      showSchedulePicker && scheduleAt ? new Date(scheduleAt).toISOString() : undefined;
    const isScheduled = Boolean(deliverAtIso && new Date(deliverAtIso).getTime() > Date.now() + 5_000);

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
    if (!isScheduled) {
      setMessages((current) => [...current, optimistic]);
    }

    try {
      const response = await fetch(
        `/api/w/${slug}/channels/${activeChannel.slug}/messages`,
        {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            body: text,
            ...(isScheduled ? { deliverAt: deliverAtIso } : {}),
          }),
        },
      );
      const data = (await response.json()) as {
        message?: SerializedMessage;
        scheduled?: boolean;
        error?: string;
      };
      if (!response.ok || !data.message) {
        if (!isScheduled) setMessages((current) => current.filter((item) => item.id !== tempId));
        setComposerBody(text);
        setSendError(data.error ?? "Could not send message.");
        return;
      }
      if (data.scheduled) {
        setScheduledMessages((prev) => [...prev, data.message!]);
        setShowSchedulePicker(false);
        setScheduleAt("");
        flashToast(`Scheduled for ${new Date(deliverAtIso!).toLocaleString()}.`);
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
      if (!isScheduled) setMessages((current) => current.filter((item) => item.id !== tempId));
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
        `/api/w/${slug}/channels/${activeChannel.slug}/messages/${root.id}/summarize?stream=1`,
        {
          method: "POST",
          headers: { accept: "text/event-stream, application/json" },
        },
      );

      if (!response.ok) {
        const data = (await response.json().catch(() => ({}))) as { error?: string };
        setThreadError(data.error ?? "Could not summarize thread.");
        return;
      }

      const contentType = response.headers.get("content-type") ?? "";
      if (contentType.includes("text/event-stream") && response.body) {
        const reader = response.body.getReader();
        const decoder = new TextDecoder();
        let buffer = "";
        let streamedText = "";

        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          const frames = buffer.split("\n\n");
          buffer = frames.pop() ?? "";

          for (const frame of frames) {
            const eventLine = frame.split("\n").find((l) => l.startsWith("event:"));
            const dataLine = frame.split("\n").find((l) => l.startsWith("data:"));
            if (!dataLine) continue;
            const eventName = eventLine?.slice("event:".length).trim() ?? "message";
            const payload = JSON.parse(dataLine.slice("data:".length).trim()) as {
              delta?: string;
              summary?: string;
              provider?: string;
              model?: string;
              usageEstimated?: boolean;
              error?: string;
            };

            if (eventName === "delta" && typeof payload.delta === "string") {
              streamedText += payload.delta;
              setThreadSummary((prev) => ({
                text: streamedText,
                provider: prev?.provider ?? "STREAMING",
                model: prev?.model ?? "live",
                usageEstimated: prev?.usageEstimated,
              }));
            } else if (eventName === "done") {
              setThreadSummary({
                text: payload.summary ?? streamedText,
                provider: payload.provider ?? "FALLBACK",
                model: payload.model ?? "deterministic-v1",
                usageEstimated: payload.usageEstimated,
              });
            } else if (eventName === "error") {
              setThreadError(payload.error ?? "Streaming summary failed.");
            }
          }
        }
        return;
      }

      const data = (await response.json()) as {
        summary?: string;
        provider?: string;
        model?: string;
        usageEstimated?: boolean;
        error?: string;
      };
      if (!data.summary) {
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

  async function handleDraftProposal(target?: MessageItem, multiStep = false) {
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
        {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ multiStep }),
        },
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
  const onlineSet = new Set(onlineUserIds);
  const roomChannels = channels.filter((c) => !c.isDirect);
  const directChannels = channels.filter((c) => c.isDirect);
  const pinnedMessages = messages.filter((m) => Boolean(m.pinnedAt));
  const otherWorkspaceMembers = workspaceMembers.filter((m) => m.userId !== currentUserId);
  const canManageChannelMembers =
    isAdmin || (activeChannelCreatedById !== null && activeChannelCreatedById === currentUserId);
  const activeChannelTitle = activeChannel
    ? activeChannel.isDirect
      ? (activeChannel.displayName ?? activeChannel.name)
      : `#${activeChannel.name}`
    : "";

  const customEmojiMap: CustomEmojiMap = Object.fromEntries(
    customEmojis.map((e) => [e.shortcode, e.dataUrl]),
  );
  const effectiveCanPost = canPost && !channelArchived;
  const activeTypingNames = [...typingUsers.values()].map((t) => t.name);

  return (
    <div className={`channels-layout${hasThread ? " has-thread" : ""}${mobileChannelsOpen ? " mobile-channels-open" : ""}`}>
      {/* Left Pane: Channel & DM Rail */}
      <aside className={`channels-sidebar glass-rail${mobileChannelsOpen ? " open" : ""}`} aria-label="Channels and direct messages">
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
              {roomChannels.length === 0 ? (
                <p style={{ padding: "6px", color: "var(--muted)", fontSize: 13 }}>
                  No channels yet.
                </p>
              ) : (
                roomChannels.map((channel) => {
                  const isActive = activeChannel?.id === channel.id;
                  const unread = isActive ? 0 : (channel.unreadCount ?? 0);
                  return (
                    <Link
                      key={channel.id}
                      href={`/w/${slug}/channels/${channel.slug}`}
                      className={`channel-link${isActive ? " active" : ""}${unread > 0 ? " unread" : ""}`}
                    >
                      <span className="channel-link-name">
                        {channel.isPrivate ? (
                          <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" style={{ opacity: 0.78, flexShrink: 0 }}>
                            <rect x="3" y="11" width="18" height="11" rx="2" />
                            <path d="M7 11V7a5 5 0 0 1 10 0v4" />
                          </svg>
                        ) : (
                          <span aria-hidden="true">#</span>
                        )}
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
              onClick={() => setDmsOpen((open) => !open)}
              aria-expanded={dmsOpen}
            >
              <span aria-hidden="true">{dmsOpen ? "▾" : "▸"}</span>
              <span>Direct messages</span>
            </button>
            {otherWorkspaceMembers.length > 0 && (
              <button
                className="small-button"
                type="button"
                style={{ padding: "4px 8px" }}
                onClick={() => {
                  setDmError("");
                  setDmSelectedMemberIds([]);
                  setShowDmModal(true);
                }}
              >
                + DM
              </button>
            )}
          </div>
          {dmsOpen && (
            <div className="channels-list">
              {directChannels.length === 0 ? (
                <p style={{ padding: "6px", color: "var(--muted)", fontSize: 12.5 }}>
                  No direct messages yet.
                </p>
              ) : (
                directChannels.map((dm) => {
                  const isActive = activeChannel?.id === dm.id;
                  const unread = isActive ? 0 : (dm.unreadCount ?? 0);
                  const others = (dm.members ?? []).filter((m) => m.userId !== currentUserId);
                  const isOnline = others.some((m) => onlineSet.has(m.userId));
                  return (
                    <Link
                      key={dm.id}
                      href={`/w/${slug}/channels/${dm.slug}`}
                      className={`channel-link${isActive ? " active" : ""}${unread > 0 ? " unread" : ""}`}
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
                      {unread > 0 ? (
                        <span className="unread-badge" aria-label={`${unread} unread`}>
                          {unread}
                        </span>
                      ) : (
                        <span className="channel-badge">{dm.messageCount}</span>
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
                <span className="channel-link-name">↳ Inbox</span>
              </Link>
              <Link className="channel-link" href={`/w/${slug}/board`}>
                <span className="channel-link-name">▦ Board</span>
              </Link>
              <Link className="channel-link" href={`/w/${slug}/docs`}>
                <span className="channel-link-name">▤ Docs</span>
              </Link>
              <Link className="channel-link" href={`/w/${slug}/audit`}>
                <span className="channel-link-name">◷ Activity</span>
              </Link>
            </div>
          )}
        </div>

        <div style={{ marginTop: "auto", padding: "10px 6px 0", borderTop: "1px solid var(--line)" }}>
          <p style={{ margin: 0, color: "var(--muted)", fontSize: 12, lineHeight: 1.5 }}>
            Press <kbd className="inline-kbd">⌘K</kbd> to jump or search.
          </p>
        </div>
      </aside>

      {/* Center Pane: Message Stream */}
      <section className="channels-main">
        {!activeChannel ? (
          <div className="empty-state" style={{ margin: "auto" }}>
            <h2 className="section-title" style={{ marginBottom: 8 }}>Start a team channel</h2>
            <p style={{ maxWidth: 420, margin: "0 auto 18px" }}>
              Keep project discussions searchable and convert any thread into a reviewable draft in Inbox.
            </p>
            {canPost && (
              <button
                className="button button-primary"
                type="button"
                onClick={() => setShowCreateModal(true)}
              >
                Create channel
              </button>
            )}
          </div>
        ) : (
          <>
            <header className="channel-header glass-header">
              <div style={{ minWidth: 0, display: "flex", alignItems: "center", gap: 10 }}>
                <button
                  type="button"
                  className="small-button mobile-channels-toggle"
                  onClick={() => setMobileChannelsOpen((prev) => !prev)}
                  aria-label="Toggle channel list"
                >
                  Channels
                </button>
                <div style={{ minWidth: 0 }}>
                  <h1 style={{ display: "inline-flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
                    {activeChannel.isPrivate && !activeChannel.isDirect && (
                      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-label="Private channel">
                        <rect x="3" y="11" width="18" height="11" rx="2" />
                        <path d="M7 11V7a5 5 0 0 1 10 0v4" />
                      </svg>
                    )}
                    <span>{activeChannelTitle}</span>
                    {channelArchived && <span className="pill">Archived</span>}
                    {channelIsAnnouncement && <span className="pill pill-sapphire">Announcements</span>}
                  </h1>
                  <p style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                    {channelTopic ||
                      (activeChannel.isDirect
                        ? "Private direct message."
                        : activeChannel.description || (activeChannel.isPrivate ? "Private team channel." : "Shared team channel."))}
                  </p>
                </div>
              </div>
              <div className="channel-header-actions">
                <button
                  type="button"
                  className="small-button"
                  onClick={() => {
                    setPinsDrawerTab("pins");
                    setShowPinsModal(true);
                  }}
                  title="Open pins, canvas, and channel settings"
                >
                  Pins &amp; Canvas ({pinnedMessages.length})
                </button>
                {notifPerm === "default" && (
                  <button
                    type="button"
                    className="small-button"
                    onClick={() => void enableDesktopNotifications()}
                    title="Enable browser desktop notifications"
                  >
                    Alerts
                  </button>
                )}
                {activeChannel.isPrivate && !activeChannel.isDirect && (
                  <button
                    type="button"
                    className="small-button"
                    onClick={() => {
                      setMemberActionError("");
                      setShowMembersModal(true);
                    }}
                    title="Manage channel members"
                  >
                    Members ({activeMembers.length})
                  </button>
                )}
                <span className="live-indicator glass-pill" title="Event-driven Server-Sent Events">
                  <i className={`live-dot${streamStatus === "offline" ? " offline" : ""}`} />
                  {streamStatus === "live" ? "Live" : streamStatus === "connecting" ? "Connecting" : "Reconnecting"}
                </span>
              </div>
            </header>

            {dueReminders.length > 0 && (
              <div className="reminder-banner" role="status">
                <span>
                  <strong>Reminder:</strong> {dueReminders[0].text}
                </span>
                <button
                  type="button"
                  className="small-button"
                  onClick={() => {
                    const remId = dueReminders[0].id;
                    void fetch(`/api/w/${slug}/reminders`, {
                      method: "PATCH",
                      headers: { "content-type": "application/json" },
                      body: JSON.stringify({ id: remId, action: "complete" }),
                    });
                    setDueReminders((prev) => prev.filter((r) => r.id !== remId));
                  }}
                >
                  Dismiss
                </button>
              </div>
            )}

            {noticeToast && (
              <div className="reminder-banner toast" role="status">
                <span>{noticeToast}</span>
              </div>
            )}

            {channelArchived && (
              <div className="callout" role="status" style={{ margin: "0 2px" }}>
                This channel is archived and read-only. Admins or moderators can unarchive it in Pins &amp; Canvas → Settings.
              </div>
            )}

            <div className="message-feed" aria-label="Channel messages">
              {hasMoreMessages && nextCursor && (
                <div style={{ display: "flex", justifyContent: "center", padding: "8px 0 4px" }}>
                  <button
                    type="button"
                    className="small-button"
                    disabled={loadingOlder}
                    onClick={() => void handleLoadOlderMessages()}
                  >
                    {loadingOlder ? "Loading older messages…" : "Load older messages"}
                  </button>
                </div>
              )}
              {messages.length === 0 ? (
                <div className="empty-state">
                  No messages in {activeChannelTitle} yet. Start the conversation below.
                </div>
              ) : (
                messages.map((message, index) => {
                  const prev = index > 0 ? messages[index - 1] : null;
                  const currentDate = new Date(message.createdAt);
                  const prevDate = prev ? new Date(prev.createdAt) : null;
                  const showDateDivider =
                    !prevDate ||
                    currentDate.toISOString().slice(0, 10) !== prevDate.toISOString().slice(0, 10);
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
                          <span suppressHydrationWarning>{formatDateLabel(currentDate)}</span>
                        </div>
                      )}
                      <article
                        id={`msg-${message.id}`}
                        className={`message-row${isGrouped ? " grouped" : ""}${message.optimistic ? " pending" : ""}${activeThreadRoot?.id === message.id ? " thread-active" : ""}${highlightedMsgId === message.id ? " msg-highlighted" : ""}`}
                      >
                        {isGrouped ? (
                          <time className="grouped-time" title={formatDateTime(currentDate)}>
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
                              <time title={formatDateTime(currentDate)}>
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
                            <div>
                              {message.pinnedAt && (
                                <div style={{ fontSize: 11, color: "var(--accent-bright)", fontWeight: 600, marginBottom: 2 }}>
                                  Pinned
                                </div>
                              )}
                              {message.forwardedAuthorName && (
                                <div className="forwarded-meta">
                                  Forwarded from <strong>{message.forwardedAuthorName}</strong>
                                  {message.forwardedChannelName ? ` in ${message.forwardedChannelName}` : ""}
                                </div>
                              )}
                              <RichMessage body={message.body} customEmojis={customEmojiMap} />
                              {message.editedAt && (
                                <span className="edited-tag"> (edited)</span>
                              )}
                            </div>
                          )}

                          {((message.reactions?.length ?? 0) > 0 || message.replyCount > 0) && (
                            <div className="message-actions">
                              {(message.reactions ?? []).map((reaction) => (
                                <button
                                  key={reaction.emoji}
                                  type="button"
                                  className={`thread-trigger tabular${reaction.reactedByMe ? " has-replies" : ""}`}
                                  onClick={() => void handleToggleReaction(message, reaction.emoji)}
                                  title={reaction.reactedByMe ? "Remove reaction" : "Add reaction"}
                                  style={{ padding: "2px 8px", fontSize: 12 }}
                                >
                                  {reaction.emoji} {reaction.count}
                                </button>
                              ))}
                              {message.replyCount > 0 && (
                                <button
                                  type="button"
                                  className="thread-trigger has-replies"
                                  disabled={message.optimistic}
                                  onClick={() => void openThread(message)}
                                >
                                  {message.replyCount}{" "}
                                  {message.replyCount === 1 ? "reply" : "replies"} · Open thread
                                </button>
                              )}
                            </div>
                          )}

                          {reactionPickerId === message.id && (
                            <div
                              className="emoji-picker-popover"
                              role="toolbar"
                              aria-label="Pick reaction"
                            >
                              <div className="emoji-grid">
                                {EXTENDED_EMOJIS.map((emoji) => (
                                  <button
                                    key={emoji}
                                    type="button"
                                    className="emoji-btn"
                                    onClick={() => void handleToggleReaction(message, emoji)}
                                  >
                                    {emoji}
                                  </button>
                                ))}
                                {customEmojis.map((ce) => (
                                  <button
                                    key={ce.id}
                                    type="button"
                                    className="emoji-btn"
                                    title={`:${ce.shortcode}:`}
                                    onClick={() => void handleToggleReaction(message, `:${ce.shortcode}:`)}
                                  >
                                    <img src={ce.dataUrl} alt={`:${ce.shortcode}:`} className="custom-emoji-img" />
                                  </button>
                                ))}
                              </div>
                              {canPost && (
                                <form className="emoji-upload-row" onSubmit={handleUploadCustomEmoji}>
                                  <input
                                    value={emojiShortcode}
                                    onChange={(e) => setEmojiShortcode(e.currentTarget.value)}
                                    placeholder="shortcode"
                                    maxLength={30}
                                    aria-label="Emoji shortcode"
                                  />
                                  <input
                                    type="file"
                                    accept=".png,.jpg,.jpeg,.webp"
                                    onChange={(e) => setEmojiFile(e.currentTarget.files?.[0] ?? null)}
                                    aria-label="Emoji image"
                                  />
                                  <button type="submit" className="small-button" disabled={!emojiFile || !emojiShortcode.trim()}>
                                    Add
                                  </button>
                                </form>
                              )}
                            </div>
                          )}
                        </div>

                        {!message.optimistic && !isEditing && (
                          <div className="message-hover-bar" role="toolbar" aria-label="Message actions">
                            <button
                              type="button"
                              onClick={() =>
                                setReactionPickerId((current) =>
                                  current === message.id ? null : message.id,
                                )
                              }
                              title="Add reaction"
                            >
                              React
                            </button>
                            <button
                              type="button"
                              onClick={() => void openThread(message)}
                              title="Reply in thread"
                            >
                              Reply
                            </button>
                            {canPost && (
                              <button
                                type="button"
                                onClick={() => void handleTogglePin(message)}
                                title={message.pinnedAt ? "Unpin message" : "Pin message"}
                              >
                                {message.pinnedAt ? "Unpin" : "Pin"}
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => void handleSummarizeThread(message)}
                              title="Summarize thread"
                            >
                              Summarize
                            </button>
                            <button
                              type="button"
                              onClick={() => void handleToggleSaveMessage(message)}
                              title={message.saved ? "Remove bookmark" : "Save message"}
                            >
                              {message.saved ? "Saved" : "Save"}
                            </button>
                            <button
                              type="button"
                              onClick={() => handleCopyPermalink(message)}
                              title="Copy message permalink"
                            >
                              Link
                            </button>
                            {effectiveCanPost && (
                              <>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setForwardMsg(message);
                                    setForwardTargetSlug(
                                      channels.find((c) => c.id !== activeChannel.id)?.slug ?? activeChannel.slug,
                                    );
                                  }}
                                  title="Forward message to another channel"
                                >
                                  Forward
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setTaskMsg(message);
                                    setTaskTitle(message.body.slice(0, 90));
                                    setTaskDesc(`From #${activeChannel.name} (${message.authorName}):\n${message.body}`);
                                  }}
                                  title="Create task from message"
                                >
                                  Task
                                </button>
                                <button
                                  type="button"
                                  onClick={() => void handleDraftProposal(message)}
                                  title="Draft proposal from thread"
                                >
                                  Draft
                                </button>
                              </>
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

            {activeTypingNames.length > 0 && (
              <div className="typing-indicator" aria-live="polite">
                {activeTypingNames.join(", ")} {activeTypingNames.length === 1 ? "is" : "are"} typing…
              </div>
            )}

            {effectiveCanPost ? (() => {
              const mentionMatches =
                mentionQuery === null
                  ? []
                  : workspaceMembers
                      .filter((m) =>
                        m.displayName.toLowerCase().includes(mentionQuery.toLowerCase()),
                      )
                      .slice(0, 6);

              function applyMention(displayName: string) {
                setComposerBody((prev) =>
                  prev.replace(/(^|\s)@[^\s@]*$/, `$1@${displayName} `),
                );
                setMentionQuery(null);
                setMentionIndex(0);
              }

              return (
              <div className="composer-wrap">
                {mentionMatches.length > 0 && (
                  <div className="mention-popover" role="listbox" aria-label="Mention suggestions">
                    {mentionMatches.map((member, idx) => (
                      <button
                        key={member.userId}
                        type="button"
                        role="option"
                        aria-selected={idx === mentionIndex}
                        className={`mention-option${idx === mentionIndex ? " active" : ""}`}
                        onMouseDown={(event) => {
                          event.preventDefault();
                          applyMention(member.displayName);
                        }}
                      >
                        <span className="assignee-initials" aria-hidden="true">
                          {member.displayName.slice(0, 2).toUpperCase()}
                        </span>
                        <span>@{member.displayName}</span>
                      </button>
                    ))}
                  </div>
                )}
              <form className="composer glass-pill" onSubmit={handleSendMessage}>
                {showSchedulePicker && (
                  <div className="schedule-row">
                    <label style={{ fontSize: 12, color: "var(--muted)" }}>
                      Send later:
                    </label>
                    <input
                      type="datetime-local"
                      value={scheduleAt}
                      onChange={(e) => setScheduleAt(e.currentTarget.value)}
                    />
                    <button
                      type="button"
                      className="small-button"
                      onClick={() => {
                        setShowSchedulePicker(false);
                        setScheduleAt("");
                      }}
                    >
                      Clear
                    </button>
                  </div>
                )}
                {scheduledMessages.length > 0 && (
                  <div style={{ fontSize: 11.5, color: "var(--accent-bright)", padding: "0 2px" }}>
                    {scheduledMessages.length} scheduled {scheduledMessages.length === 1 ? "message" : "messages"} queued
                  </div>
                )}
                <div className="composer-row">
                  <textarea
                    value={composerBody}
                    onChange={(event) => {
                      const val = event.currentTarget.value;
                      setComposerBody(val);
                      const match = /(?:^|\s)@([^\s@]*)$/.exec(val);
                      if (match && workspaceMembers.length > 0) {
                        setMentionQuery(match[1]);
                        setMentionIndex(0);
                      } else {
                        setMentionQuery(null);
                      }
                      if (val.trim()) pingTyping();
                    }}
                    placeholder={`Message ${activeChannelTitle}… (@mention, /remind 15m Note, > quote)`}
                    aria-label={`Message ${activeChannelTitle}`}
                    rows={1}
                    maxLength={8000}
                    onKeyDown={(event) => {
                      if (mentionMatches.length > 0) {
                        if (event.key === "ArrowDown") {
                          event.preventDefault();
                          setMentionIndex((prev) => (prev + 1) % mentionMatches.length);
                          return;
                        }
                        if (event.key === "ArrowUp") {
                          event.preventDefault();
                          setMentionIndex((prev) => (prev - 1 + mentionMatches.length) % mentionMatches.length);
                          return;
                        }
                        if (event.key === "Tab" || event.key === "Enter") {
                          event.preventDefault();
                          const chosen = mentionMatches[Math.min(mentionIndex, mentionMatches.length - 1)];
                          if (chosen) applyMention(chosen.displayName);
                          return;
                        }
                        if (event.key === "Escape") {
                          event.preventDefault();
                          setMentionQuery(null);
                          return;
                        }
                      }
                      if (event.key === "Enter" && !event.shiftKey) {
                        event.preventDefault();
                        event.currentTarget.form?.requestSubmit();
                      } else if (event.key === "ArrowUp" && !composerBody.trim()) {
                        const lastMine = [...messages]
                          .reverse()
                          .find((m) => !m.optimistic && m.authorId === currentUserId);
                        if (lastMine) {
                          event.preventDefault();
                          setEditingMessageId(lastMine.id);
                          setEditingBody(lastMine.body);
                        }
                      }
                    }}
                  />
                  <button
                    type="button"
                    className="small-button"
                    onClick={() => setShowSchedulePicker((prev) => !prev)}
                    title="Schedule message"
                    style={{ minHeight: 34 }}
                  >
                    Later
                  </button>
                  <button
                    className="button button-primary"
                    type="submit"
                    disabled={!composerBody.trim()}
                    aria-label="Send message"
                    style={{ minHeight: 34, padding: "0 14px" }}
                  >
                    {showSchedulePicker && scheduleAt ? "Schedule" : "↑"}
                  </button>
                </div>
                {(sendError || composerBody.length > 0) && (
                  <div className="composer-footer">
                    <span>Enter send · @ mention · ↑ edit last · /remind 10m text · **bold** · &gt; quote</span>
                    {sendError && (
                      <span className="form-error" role="alert">
                        {sendError}
                      </span>
                    )}
                  </div>
                )}
              </form>
              </div>
              );
            })() : (
              <div className="composer glass-pill">
                <p style={{ margin: 0, color: "var(--muted)", fontSize: 13 }}>
                  {channelArchived
                    ? "This channel is archived and read-only."
                    : "You have read-only access to channel messages. You can still summarize threads."}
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
                <>
                  <button
                    type="button"
                    className="small-button approve"
                    disabled={drafting}
                    onClick={() => void handleDraftProposal(undefined, false)}
                  >
                    {drafting ? "Drafting…" : "Draft proposal from thread"}
                  </button>
                  <button
                    type="button"
                    className="small-button"
                    disabled={drafting}
                    onClick={() => void handleDraftProposal(undefined, true)}
                  >
                    Draft multi-step plan
                  </button>
                </>
              )}
            </div>

            <div className="thread-scroll">
              {threadSummary && (
                <div className="callout summary-stream-box" role="status">
                  <p className="inspector-label">
                    Summary · {threadSummary.provider === "POLLINATIONS" ? "Pollinations.ai" : threadSummary.provider === "FALLBACK" ? "Built-in backup" : threadSummary.provider} ({threadSummary.model})
                  </p>
                  <p style={{ margin: 0, whiteSpace: "pre-wrap" }}>{threadSummary.text}</p>
                </div>
              )}

              {draftResult && (
                <div className="proposal-status-card" role="status">
                  <div className="proposal-status-head">
                    <strong>{draftResult.type.replaceAll("_", " ").toLowerCase().replace(/^\w/, (c) => c.toUpperCase())}</strong>
                    <span className="inbox-status-text pending">{draftResult.status.toLowerCase()}</span>
                  </div>
                  <p>
                    Drafted with{" "}
                    <strong>
                      {draftResult.engineUsed === "POLLINATIONS"
                        ? "Pollinations.ai"
                        : draftResult.engineUsed === "FALLBACK"
                          ? "built-in backup"
                          : draftResult.engineUsed}
                    </strong>
                    . Waiting for review.
                  </p>
                  <Link href={`/w/${slug}/inbox`} className="proposal-status-link">
                    Open in Inbox →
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
                    <time>{formatDateTime(activeThreadRoot.createdAt)}</time>
                  </div>
                  <RichMessage body={activeThreadRoot.body} />
                  {activeThreadRoot.editedAt && (
                    <span className="edited-tag"> (edited)</span>
                  )}
                </div>
              </article>

              {loadingThread ? (
                <div className="stack" style={{ padding: "14px 10px", gap: 10 }} role="status" aria-label="Loading replies">
                  <div className="skeleton-line" style={{ width: "68%" }} />
                  <div className="skeleton-line" style={{ width: "92%" }} />
                  <div className="skeleton-line" style={{ width: "54%" }} />
                </div>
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
                      <RichMessage body={reply.body} />
                      {reply.editedAt && (
                        <span className="edited-tag"> (edited)</span>
                      )}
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
                placeholder="What this channel is for"
              />
            </label>
            <label style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 13, cursor: "pointer" }}>
              <input
                type="checkbox"
                checked={newChannelPrivate}
                onChange={(event) => setNewChannelPrivate(event.currentTarget.checked)}
              />
              <span>Private channel (only invited members can see it)</span>
            </label>
            {newChannelPrivate && otherWorkspaceMembers.length > 0 && (
              <div className="stack" style={{ gap: 6 }}>
                <span style={{ fontSize: 11, fontWeight: 600, color: "var(--muted)", letterSpacing: ".06em" }}>
                  INVITE MEMBERS
                </span>
                {otherWorkspaceMembers.map((member) => {
                  const checked = newChannelMemberIds.includes(member.userId);
                  return (
                    <label
                      key={member.userId}
                      style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 13, cursor: "pointer" }}
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={(event) => {
                          const isChecked = event.currentTarget.checked;
                          setNewChannelMemberIds((current) =>
                            isChecked
                              ? [...new Set([...current, member.userId])]
                              : current.filter((id) => id !== member.userId),
                          );
                        }}
                      />
                      <span>{member.displayName}</span>
                      <span style={{ color: "var(--muted)", fontSize: 12 }}>{member.email}</span>
                    </label>
                  );
                })}
              </div>
            )}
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

      {showDmModal && (
        <div
          className="modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label="New direct message"
          onClick={(event) => {
            if (event.target === event.currentTarget) setShowDmModal(false);
          }}
        >
          <form className="modal-card glass-modal stack" onSubmit={handleStartDm}>
            <div>
              <h2>New direct message</h2>
              <p>Select one or more teammates to start a private conversation.</p>
            </div>
            <div className="stack" style={{ gap: 8 }}>
              {otherWorkspaceMembers.map((member) => {
                const checked = dmSelectedMemberIds.includes(member.userId);
                const isOnline = onlineSet.has(member.userId);
                return (
                  <label
                    key={member.userId}
                    style={{ display: "flex", alignItems: "center", gap: 10, fontSize: 13.5, cursor: "pointer" }}
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={(event) => {
                        const isChecked = event.currentTarget.checked;
                        setDmSelectedMemberIds((current) =>
                          isChecked
                            ? [...new Set([...current, member.userId])]
                            : current.filter((id) => id !== member.userId),
                        );
                      }}
                    />
                    <span
                      style={{
                        width: 7,
                        height: 7,
                        borderRadius: "50%",
                        background: isOnline ? "var(--status-approved)" : "var(--muted)",
                        opacity: isOnline ? 1 : 0.45,
                      }}
                    />
                    <strong>{member.displayName}</strong>
                    <span style={{ color: "var(--muted)", fontSize: 12 }}>{member.email}</span>
                  </label>
                );
              })}
            </div>
            {dmError && (
              <p className="form-error" role="alert" style={{ margin: 0 }}>
                {dmError}
              </p>
            )}
            <div className="inbox-actions" style={{ justifyContent: "flex-end" }}>
              <button className="small-button" type="button" onClick={() => setShowDmModal(false)}>
                Cancel
              </button>
              <button
                className="button button-primary"
                type="submit"
                disabled={creatingDm || dmSelectedMemberIds.length === 0}
              >
                {creatingDm ? "Opening…" : "Open DM"}
              </button>
            </div>
          </form>
        </div>
      )}

      {showMembersModal && activeChannel && (
        <div
          className="modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label="Channel members"
          onClick={(event) => {
            if (event.target === event.currentTarget) setShowMembersModal(false);
          }}
        >
          <div className="modal-card glass-modal stack">
            <div>
              <h2>Members in #{activeChannel.name}</h2>
              <p>Only listed members can read or search messages in this private channel.</p>
            </div>
            <div className="stack" style={{ gap: 8 }}>
              {activeMembers.map((member) => {
                const isSelf = member.userId === currentUserId;
                const canRemove = isSelf || canManageChannelMembers;
                const isOnline = onlineSet.has(member.userId);
                return (
                  <div
                    key={member.userId}
                    style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10 }}
                  >
                    <div style={{ display: "flex", alignItems: "center", gap: 8, minWidth: 0 }}>
                      <span
                        style={{
                          width: 7,
                          height: 7,
                          borderRadius: "50%",
                          background: isOnline ? "var(--status-approved)" : "var(--muted)",
                          opacity: isOnline ? 1 : 0.45,
                        }}
                      />
                      <div>
                        <strong style={{ fontSize: 13.5 }}>{member.displayName}</strong>
                        <div style={{ color: "var(--muted)", fontSize: 12 }}>{member.email}</div>
                      </div>
                    </div>
                    {canRemove && (
                      <button
                        type="button"
                        className="small-button reject"
                        disabled={memberBusyId === member.userId}
                        onClick={() => void handleRemoveChannelMember(member.userId)}
                      >
                        {isSelf ? "Leave" : "Remove"}
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
            {canManageChannelMembers &&
              workspaceMembers.some((wm) => !activeMembers.some((am) => am.userId === wm.userId)) && (
                <div className="stack" style={{ gap: 8, paddingTop: 10, borderTop: "1px solid var(--glass-border-subtle)" }}>
                  <span style={{ fontSize: 11, fontWeight: 600, color: "var(--muted)", letterSpacing: ".06em" }}>
                    ADD TO CHANNEL
                  </span>
                  {workspaceMembers
                    .filter((wm) => !activeMembers.some((am) => am.userId === wm.userId))
                    .map((wm) => (
                      <div
                        key={wm.userId}
                        style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10 }}
                      >
                        <div>
                          <strong style={{ fontSize: 13.5 }}>{wm.displayName}</strong>
                          <div style={{ color: "var(--muted)", fontSize: 12 }}>{wm.email}</div>
                        </div>
                        <button
                          type="button"
                          className="small-button approve"
                          disabled={memberBusyId === wm.userId}
                          onClick={() => void handleAddChannelMember(wm.userId)}
                        >
                          Add
                        </button>
                      </div>
                    ))}
                </div>
              )}
            {memberActionError && (
              <p className="form-error" role="alert" style={{ margin: 0 }}>
                {memberActionError}
              </p>
            )}
            <div className="inbox-actions" style={{ justifyContent: "flex-end" }}>
              <button className="small-button" type="button" onClick={() => setShowMembersModal(false)}>
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      {showPinsModal && activeChannel && (
        <div
          className="drawer-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label="Pins, canvas, and channel settings"
          onClick={(event) => {
            if (event.target === event.currentTarget) setShowPinsModal(false);
          }}
        >
          <aside className="slide-drawer glass-drawer stack">
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
              <div>
                <h2 style={{ margin: 0 }}>{activeChannelTitle}</h2>
                <p style={{ margin: "2px 0 0", color: "var(--muted)", fontSize: 12 }}>Pins, canvas &amp; channel rules</p>
              </div>
              <button className="small-button" type="button" onClick={() => setShowPinsModal(false)}>Close</button>
            </div>

            <div className="tab-strip" role="tablist">
              <button type="button" role="tab" aria-selected={pinsDrawerTab === "pins"} className={`tab-btn${pinsDrawerTab === "pins" ? " active" : ""}`} onClick={() => setPinsDrawerTab("pins")}>
                Pins ({pinnedMessages.length})
              </button>
              <button type="button" role="tab" aria-selected={pinsDrawerTab === "canvas"} className={`tab-btn${pinsDrawerTab === "canvas" ? " active" : ""}`} onClick={() => setPinsDrawerTab("canvas")}>
                Canvas
              </button>
              <button type="button" role="tab" aria-selected={pinsDrawerTab === "settings"} className={`tab-btn${pinsDrawerTab === "settings" ? " active" : ""}`} onClick={() => setPinsDrawerTab("settings")}>
                Settings
              </button>
            </div>

            {pinsDrawerTab === "pins" ? (
              pinnedMessages.length === 0 ? (
                <p className="empty-state" style={{ padding: "18px 0" }}>
                  No pinned messages yet. Hover any message and click Pin.
                </p>
              ) : (
                <div className="stack" style={{ gap: 10, overflowY: "auto", flex: 1 }}>
                  {pinnedMessages.map((pm) => (
                    <article key={pm.id} style={{ padding: 12, borderRadius: 14, border: "1px solid var(--glass-border-subtle)", background: "var(--glass-surface-strong)" }}>
                      <div className="message-meta" style={{ justifyContent: "space-between", marginBottom: 4 }}>
                        <span>
                          <strong>{pm.authorName}</strong>{" "}
                          <time>{formatDateTime(pm.createdAt)}</time>
                        </span>
                        {effectiveCanPost && (
                          <button type="button" className="small-button" style={{ padding: "2px 8px", fontSize: 11 }} onClick={() => void handleTogglePin(pm)}>
                            Unpin
                          </button>
                        )}
                      </div>
                      <RichMessage body={pm.body} customEmojis={customEmojiMap} />
                    </article>
                  ))}
                </div>
              )
            ) : pinsDrawerTab === "canvas" ? (
              <form className="stack" style={{ flex: 1, overflowY: "auto" }} onSubmit={handleSaveChannelMeta}>
                <label className="field" style={{ margin: 0 }}>
                  TOPIC
                  <input value={channelTopic} onChange={(e) => setChannelTopic(e.currentTarget.value)} maxLength={240} placeholder="Short channel focus…" disabled={!canPost} />
                </label>
                <label className="field" style={{ margin: 0 }}>
                  CHANNEL CANVAS (MARKDOWN)
                  <textarea value={channelCanvas} onChange={(e) => setChannelCanvas(e.currentTarget.value)} rows={8} maxLength={50000} placeholder="Keep shared links, specs, or runbooks pinned here…" disabled={!canPost} />
                </label>
                {channelCanvas.trim() && (
                  <div style={{ padding: 12, borderRadius: 12, border: "1px solid var(--glass-border-subtle)", background: "var(--glass-input-bg)" }}>
                    <RichMessage body={channelCanvas} customEmojis={customEmojiMap} />
                  </div>
                )}
                {drawerNotice && <p className="success-message" style={{ margin: 0 }}>{drawerNotice}</p>}
                {canPost && (
                  <button type="submit" className="button button-primary">Save topic &amp; canvas</button>
                )}
              </form>
            ) : (
              <form className="stack" style={{ flex: 1, overflowY: "auto" }} onSubmit={handleSaveChannelMeta}>
                <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                  <a className="small-button" href={`/api/w/${slug}/export?scope=channel&channel=${encodeURIComponent(activeChannel.slug)}&format=csv`}>
                    Export CSV
                  </a>
                  <a className="small-button" href={`/api/w/${slug}/export?scope=channel&channel=${encodeURIComponent(activeChannel.slug)}&format=md`}>
                    Export Markdown
                  </a>
                </div>
                {canManageChannelMembers && (
                  <>
                    <label style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 13 }}>
                      <input type="checkbox" checked={channelIsAnnouncement} onChange={(e) => setChannelIsAnnouncement(e.currentTarget.checked)} />
                      <span>Announcement channel (only Admins &amp; moderators post)</span>
                    </label>
                    <label style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 13 }}>
                      <input type="checkbox" checked={channelReadOnlyViewers} onChange={(e) => setChannelReadOnlyViewers(e.currentTarget.checked)} />
                      <span>Read-only for Viewers</span>
                    </label>
                    <label style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 13 }}>
                      <input type="checkbox" checked={channelArchived} onChange={(e) => setChannelArchived(e.currentTarget.checked)} />
                      <span>Archive channel (read-only history)</span>
                    </label>
                    <label className="field" style={{ margin: 0 }}>
                      RETENTION DAYS (BLANK = WORKSPACE DEFAULT)
                      <input type="number" min={1} max={3650} value={channelRetentionDays} onChange={(e) => setChannelRetentionDays(e.currentTarget.value)} placeholder="Unlimited" />
                    </label>
                    {drawerNotice && <p className="success-message" style={{ margin: 0 }}>{drawerNotice}</p>}
                    <button type="submit" className="button button-primary">Save channel rules</button>
                  </>
                )}
              </form>
            )}
          </aside>
        </div>
      )}

      {forwardMsg && activeChannel && (
        <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label="Forward message" onClick={(e) => { if (e.target === e.currentTarget) setForwardMsg(null); }}>
          <form className="modal-card glass-modal stack" onSubmit={handleForwardSubmit}>
            <div>
              <h2>Forward message</h2>
              <p>Share a quoted copy with attribution into another channel or DM.</p>
            </div>
            <label className="field" style={{ margin: 0 }}>
              DESTINATION
              <select value={forwardTargetSlug} onChange={(e) => setForwardTargetSlug(e.currentTarget.value)} required>
                {channels.map((ch) => (
                  <option key={ch.id} value={ch.slug}>
                    {ch.isDirect ? (ch.displayName ?? ch.name) : `#${ch.name}`}
                  </option>
                ))}
              </select>
            </label>
            <label className="field" style={{ margin: 0 }}>
              OPTIONAL NOTE
              <textarea value={forwardNote} onChange={(e) => setForwardNote(e.currentTarget.value)} rows={2} maxLength={2000} placeholder="Add context for the destination channel…" />
            </label>
            <div className="inbox-actions" style={{ justifyContent: "flex-end" }}>
              <button type="button" className="small-button" onClick={() => setForwardMsg(null)}>Cancel</button>
              <button type="submit" className="button button-primary">Forward</button>
            </div>
          </form>
        </div>
      )}

      {taskMsg && activeChannel && (
        <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label="Create task from message" onClick={(e) => { if (e.target === e.currentTarget) setTaskMsg(null); }}>
          <form className="modal-card glass-modal stack" onSubmit={handleCreateTaskFromMsg}>
            <div>
              <h2>Create task from message</h2>
              <p>Add this message directly to the workspace task board.</p>
            </div>
            <label className="field" style={{ margin: 0 }}>
              TITLE
              <input value={taskTitle} onChange={(e) => setTaskTitle(e.currentTarget.value)} required maxLength={180} />
            </label>
            <label className="field" style={{ margin: 0 }}>
              DESCRIPTION
              <textarea value={taskDesc} onChange={(e) => setTaskDesc(e.currentTarget.value)} rows={3} maxLength={4000} />
            </label>
            <div className="inbox-actions" style={{ justifyContent: "flex-end" }}>
              <button type="button" className="small-button" onClick={() => setTaskMsg(null)}>Cancel</button>
              <button type="submit" className="button button-primary">Create task</button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
