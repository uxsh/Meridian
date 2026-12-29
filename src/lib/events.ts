import { EventEmitter } from "node:events";
import IORedis from "ioredis";
import type { SerializedMessage } from "@/lib/channels";

export type WorkspaceEventPayload = {
  id: string;
  action: string;
  createdAt: string;
  channelId?: string;
  message?: SerializedMessage;
  deletedMessage?: {
    id: string;
    channelId: string;
    parentId: string | null;
  };
  reactionUpdate?: {
    messageId: string;
    channelId: string;
    reactions: Array<{ emoji: string; userId: string }>;
  };
  pinUpdate?: {
    messageId: string;
    channelId: string;
    pinnedAt: string | null;
    pinnedById: string | null;
  };
  typing?: {
    channelId: string;
    userId: string;
    displayName: string;
  };
  reminder?: {
    id: string;
    userId: string;
    text: string;
    channelId: string | null;
    messageId: string | null;
    dueAt: string;
  };
  channelUpdate?: {
    channelId: string;
    slug: string;
    topic?: string;
    archivedAt?: string | null;
    isAnnouncement?: boolean;
    readOnlyForViewers?: boolean;
  };
  documentUpdate?: {
    documentId: string;
    docVersion: number;
    updateBase64: string;
    content: string;
    actorId: string;
  };
  documentScan?: {
    documentId: string;
    scanStatus: string;
    thumbnailKey: string | null;
  };
};

type EventListener = (event: WorkspaceEventPayload) => void;

const globalForEvents = globalThis as typeof globalThis & {
  meridianEventBus?: EventEmitter;
  meridianPubRedis?: IORedis | null;
  meridianSubRedis?: IORedis | null;
  meridianRedisChannelCounts?: Map<string, number>;
  meridianSubListenerAttached?: boolean;
  meridianEventsRetryAfter?: number;
};

const EVENTS_RETRY_COOLDOWN_MS = 30_000;

function getBus(): EventEmitter {
  if (!globalForEvents.meridianEventBus) {
    const bus = new EventEmitter();
    bus.setMaxListeners(200);
    globalForEvents.meridianEventBus = bus;
  }
  return globalForEvents.meridianEventBus;
}

function channelName(workspaceId: string): string {
  return `meridian:ws:${workspaceId}`;
}

function getPubClient(): IORedis | null {
  const redisUrl = process.env.REDIS_URL?.trim();
  if (!redisUrl) return null;
  if ((globalForEvents.meridianEventsRetryAfter ?? 0) > Date.now()) return null;
  if (!globalForEvents.meridianPubRedis || globalForEvents.meridianPubRedis.status === "end") {
    const client = new IORedis(redisUrl, {
      maxRetriesPerRequest: 1,
      enableOfflineQueue: false,
      lazyConnect: true,
      retryStrategy: () => null,
    });
    client.on("error", () => {
      globalForEvents.meridianEventsRetryAfter = Date.now() + EVENTS_RETRY_COOLDOWN_MS;
    });
    globalForEvents.meridianPubRedis = client;
  }
  return globalForEvents.meridianPubRedis;
}

function getSubClient(): IORedis | null {
  const redisUrl = process.env.REDIS_URL?.trim();
  if (!redisUrl) return null;
  if ((globalForEvents.meridianEventsRetryAfter ?? 0) > Date.now()) return null;
  if (!globalForEvents.meridianSubRedis || globalForEvents.meridianSubRedis.status === "end") {
    const client = new IORedis(redisUrl, {
      maxRetriesPerRequest: 1,
      enableOfflineQueue: false,
      lazyConnect: true,
      retryStrategy: () => null,
    });
    client.on("error", () => {
      globalForEvents.meridianEventsRetryAfter = Date.now() + EVENTS_RETRY_COOLDOWN_MS;
    });
    globalForEvents.meridianSubRedis = client;
    globalForEvents.meridianSubListenerAttached = false;
  }
  const sub = globalForEvents.meridianSubRedis;
  if (!globalForEvents.meridianSubListenerAttached) {
    sub.on("message", (channel, raw) => {
      try {
        const payload = JSON.parse(raw) as WorkspaceEventPayload;
        getBus().emit(channel, payload);
      } catch {
        // Ignore malformed pub/sub messages.
      }
    });
    globalForEvents.meridianSubListenerAttached = true;
  }
  return sub;
}

function getChannelCounts(): Map<string, number> {
  if (!globalForEvents.meridianRedisChannelCounts) {
    globalForEvents.meridianRedisChannelCounts = new Map();
  }
  return globalForEvents.meridianRedisChannelCounts;
}

export async function publishWorkspaceEvent(
  workspaceId: string,
  event: WorkspaceEventPayload,
): Promise<void> {
  const channel = channelName(workspaceId);
  const pub = getPubClient();
  if (pub) {
    try {
      if (pub.status === "wait") await pub.connect();
      await pub.publish(channel, JSON.stringify(event));
      return;
    } catch {
      console.warn("Redis pub/sub unavailable; delivering event in-process");
    }
  }
  getBus().emit(channel, event);
}

export function subscribeWorkspaceEvents(
  workspaceId: string,
  listener: EventListener,
): () => void {
  const channel = channelName(workspaceId);
  const bus = getBus();
  bus.on(channel, listener);

  const sub = getSubClient();
  let usedRedis = false;
  if (sub) {
    usedRedis = true;
    const counts = getChannelCounts();
    const prev = counts.get(channel) ?? 0;
    counts.set(channel, prev + 1);
    if (prev === 0) {
      void (async () => {
        try {
          if (sub.status === "wait") await sub.connect();
          await sub.subscribe(channel);
        } catch {
          console.warn("Redis subscribe unavailable; using in-process SSE bus");
        }
      })();
    }
  }

  let unsubscribed = false;
  return () => {
    if (unsubscribed) return;
    unsubscribed = true;
    bus.off(channel, listener);
    if (usedRedis && sub) {
      const counts = getChannelCounts();
      const next = (counts.get(channel) ?? 1) - 1;
      if (next <= 0) {
        counts.delete(channel);
        void sub.unsubscribe(channel).catch(() => {});
      } else {
        counts.set(channel, next);
      }
    }
  };
}
