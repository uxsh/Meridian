export function slugifyChannelName(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 64);
}

export type SerializedMessage = {
  id: string;
  channelId: string;
  workspaceId: string;
  authorId: string;
  authorName: string;
  parentId: string | null;
  body: string;
  replyCount: number;
  editedAt?: string | null;
  deletedAt?: string | null;
  createdAt: string;
  updatedAt: string;
};

export type SerializedChannel = {
  id: string;
  name: string;
  slug: string;
  description: string;
  isPrivate: boolean;
  createdAt: string;
  messageCount: number;
  unreadCount?: number;
};

export function formatThreadPrompt(
  channelName: string,
  messages: Array<{ authorName: string; body: string }>,
): string {
  const transcript = messages
    .map((message) => `${message.authorName}: ${message.body}`)
    .join("\n");
  return `Channel #${channelName} thread discussion:\n${transcript}\n\nPropose the single clearest next step as a reviewable proposal.`;
}
