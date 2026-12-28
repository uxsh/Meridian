export function slugifyChannelName(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 64);
}

export type SerializedReaction = {
  emoji: string;
  count: number;
  reactedByMe: boolean;
};

export type SerializedMessage = {
  id: string;
  channelId: string;
  workspaceId: string;
  authorId: string;
  authorName: string;
  parentId: string | null;
  body: string;
  forwardedFromId?: string | null;
  forwardedAuthorName?: string | null;
  forwardedChannelName?: string | null;
  deliverAt?: string | null;
  deliveredAt?: string | null;
  replyCount: number;
  pinnedAt?: string | null;
  pinnedById?: string | null;
  saved?: boolean;
  reactions?: SerializedReaction[];
  editedAt?: string | null;
  deletedAt?: string | null;
  createdAt: string;
  updatedAt: string;
};

export type SerializedChannelMember = {
  userId: string;
  displayName: string;
  email: string;
  isModerator?: boolean;
};

export type SerializedChannel = {
  id: string;
  name: string;
  slug: string;
  description: string;
  topic?: string;
  canvas?: string;
  isPrivate: boolean;
  isDirect?: boolean;
  isAnnouncement?: boolean;
  readOnlyForViewers?: boolean;
  retentionDays?: number | null;
  archivedAt?: string | null;
  displayName?: string;
  memberIds?: string[];
  members?: SerializedChannelMember[];
  createdAt: string;
  messageCount: number;
  unreadCount?: number;
};

export const QUICK_REACTIONS = ["👍", "❤️", "🎉", "👀", "✅", "🚀"] as const;

export const EXTENDED_EMOJIS = [
  "👍", "👎", "❤️", "🔥", "🎉", "🚀", "👀", "✅",
  "✨", "💡", "🙌", "👏", "😄", "😅", "🤔", "😮",
  "🎯", "📌", "🛠️", "⚠️", "🐛", "🔒", "📅", "⏰",
  "💬", "📎", "📝", "🧪", "🚢", "⭐", "💯", "🙏",
] as const;

export function aggregateReactions(
  rows: Array<{ emoji: string; userId: string }>,
  currentUserId: string,
): SerializedReaction[] {
  const map = new Map<string, { count: number; reactedByMe: boolean }>();
  for (const row of rows) {
    const existing = map.get(row.emoji) ?? { count: 0, reactedByMe: false };
    existing.count += 1;
    if (row.userId === currentUserId) existing.reactedByMe = true;
    map.set(row.emoji, existing);
  }
  return [...map.entries()].map(([emoji, meta]) => ({
    emoji,
    count: meta.count,
    reactedByMe: meta.reactedByMe,
  }));
}

export function channelDisplayName(
  channel: {
    name: string;
    isDirect?: boolean;
    members?: Array<{ userId: string; displayName: string }>;
  },
  currentUserId: string,
): string {
  if (!channel.isDirect) return channel.name;
  const others = (channel.members ?? []).filter((m) => m.userId !== currentUserId);
  if (others.length === 0) return channel.name;
  return others.map((m) => m.displayName).join(", ");
}

export function formatThreadPrompt(
  channelName: string,
  messages: Array<{ authorName: string; body: string }>,
): string {
  const transcript = messages
    .map((message) => `${message.authorName}: ${message.body}`)
    .join("\n");
  return `Channel #${channelName} thread discussion:\n${transcript}\n\nPropose the single clearest next step as a reviewable proposal.`;
}

export function parseSearchQuery(raw: string): {
  text: string;
  inChannel?: string;
  fromUser?: string;
  kind?: "message" | "doc" | "saved";
} {
  let inChannel: string | undefined;
  let fromUser: string | undefined;
  let kind: "message" | "doc" | "saved" | undefined;
  const remaining: string[] = [];

  for (const token of raw.trim().split(/\s+/)) {
    const lower = token.toLowerCase();
    if (lower.startsWith("in:") && token.length > 3) {
      inChannel = token.slice(3).replace(/^#/, "").toLowerCase();
    } else if (lower.startsWith("from:") && token.length > 5) {
      fromUser = token.slice(5).replace(/^@/, "").toLowerCase();
    } else if (lower === "kind:message" || lower === "kind:chat") {
      kind = "message";
    } else if (lower === "kind:doc" || lower === "kind:document") {
      kind = "doc";
    } else if (lower === "kind:saved" || lower === "is:saved") {
      kind = "saved";
    } else if (token) {
      remaining.push(token);
    }
  }

  return {
    text: remaining.join(" ").trim(),
    inChannel,
    fromUser,
    kind,
  };
}
