import IORedis from "ioredis";

const PRESENCE_TTL_SECONDS = 45;

export type PresenceLeaseMeta = {
  channelId?: string | null;
  documentId?: string | null;
  cursorPos?: number | null;
  displayName?: string | null;
};

export type DocumentPresenceEntry = {
  userId: string;
  displayName: string | null;
  cursorPos: number | null;
  expiresAt: number;
};

const globalForPresence = globalThis as typeof globalThis & {
  meridianLocalPresence?: Map<string, number>;
  meridianLocalDocPresence?: Map<string, DocumentPresenceEntry>;
  meridianPresenceRedis?: IORedis | null;
  meridianPresenceRedisUrl?: string;
  meridianPresenceRetryAfter?: number;
};

const REDIS_RETRY_COOLDOWN_MS = 30_000;

function getLocalMap(): Map<string, number> {
  if (!globalForPresence.meridianLocalPresence) {
    globalForPresence.meridianLocalPresence = new Map();
  }
  return globalForPresence.meridianLocalPresence;
}

function getLocalDocMap(): Map<string, DocumentPresenceEntry> {
  if (!globalForPresence.meridianLocalDocPresence) {
    globalForPresence.meridianLocalDocPresence = new Map();
  }
  return globalForPresence.meridianLocalDocPresence;
}

function getRedisClient(): IORedis | null {
  const redisUrl = process.env.REDIS_URL?.trim();
  if (!redisUrl) return null;
  if ((globalForPresence.meridianPresenceRetryAfter ?? 0) > Date.now()) {
    return null;
  }
  if (
    globalForPresence.meridianPresenceRedis &&
    globalForPresence.meridianPresenceRedisUrl === redisUrl &&
    globalForPresence.meridianPresenceRedis.status !== "end"
  ) {
    return globalForPresence.meridianPresenceRedis;
  }
  const client = new IORedis(redisUrl, {
    maxRetriesPerRequest: 1,
    enableOfflineQueue: false,
    lazyConnect: true,
    retryStrategy: () => null,
  });
  client.on("error", () => {
    globalForPresence.meridianPresenceRetryAfter = Date.now() + REDIS_RETRY_COOLDOWN_MS;
  });
  globalForPresence.meridianPresenceRedis = client;
  globalForPresence.meridianPresenceRedisUrl = redisUrl;
  return client;
}

export async function touchPresence(
  workspaceId: string,
  userId: string,
  meta?: PresenceLeaseMeta,
): Promise<void> {
  const key = `${workspaceId}:${userId}`;
  const docKey = meta?.documentId
    ? `${workspaceId}:doc:${meta.documentId}:${userId}`
    : null;
  const docPayload = docKey
    ? JSON.stringify({
        userId,
        displayName: meta?.displayName ?? null,
        cursorPos: meta?.cursorPos ?? null,
        expiresAt: Date.now() + PRESENCE_TTL_SECONDS * 1000,
      })
    : null;

  const redis = getRedisClient();
  if (redis) {
    try {
      if (redis.status === "wait" || redis.status === "close" || redis.status === "end") {
        await redis.connect();
      }
      await redis.set(`presence:${key}`, "1", "EX", PRESENCE_TTL_SECONDS);
      if (docKey && docPayload) {
        await redis.set(`doc_presence:${docKey}`, docPayload, "EX", PRESENCE_TTL_SECONDS);
      }
      return;
    } catch {
      globalForPresence.meridianPresenceRetryAfter = Date.now() + REDIS_RETRY_COOLDOWN_MS;
    }
  }
  const expiresAt = Date.now() + PRESENCE_TTL_SECONDS * 1000;
  getLocalMap().set(key, expiresAt);
  if (docKey) {
    getLocalDocMap().set(docKey, {
      userId,
      displayName: meta?.displayName ?? null,
      cursorPos: meta?.cursorPos ?? null,
      expiresAt,
    });
  }
}

export async function listOnlineUserIds(workspaceId: string): Promise<string[]> {
  const prefix = `presence:${workspaceId}:`;
  const redis = getRedisClient();
  if (redis) {
    try {
      if (redis.status === "wait" || redis.status === "close" || redis.status === "end") {
        await redis.connect();
      }
      const keys = await redis.keys(`${prefix}*`);
      return keys.map((key) => key.slice(prefix.length));
    } catch {
      globalForPresence.meridianPresenceRetryAfter = Date.now() + REDIS_RETRY_COOLDOWN_MS;
    }
  }
  const now = Date.now();
  const local = getLocalMap();
  const localPrefix = `${workspaceId}:`;
  const online: string[] = [];
  for (const [key, expiresAt] of local.entries()) {
    if (expiresAt <= now) {
      local.delete(key);
      continue;
    }
    if (key.startsWith(localPrefix)) {
      online.push(key.slice(localPrefix.length));
    }
  }
  return online;
}

export async function listDocumentPresence(
  workspaceId: string,
  documentId: string,
): Promise<DocumentPresenceEntry[]> {
  const prefix = `doc_presence:${workspaceId}:doc:${documentId}:`;
  const redis = getRedisClient();
  if (redis) {
    try {
      if (redis.status === "wait" || redis.status === "close" || redis.status === "end") {
        await redis.connect();
      }
      const keys = await redis.keys(`${prefix}*`);
      if (keys.length === 0) return [];
      const values = await redis.mget(...keys);
      const out: DocumentPresenceEntry[] = [];
      for (const raw of values) {
        if (!raw) continue;
        try {
          out.push(JSON.parse(raw) as DocumentPresenceEntry);
        } catch {
          // Ignore malformed entry
        }
      }
      return out;
    } catch {
      globalForPresence.meridianPresenceRetryAfter = Date.now() + REDIS_RETRY_COOLDOWN_MS;
    }
  }

  const now = Date.now();
  const local = getLocalDocMap();
  const localPrefix = `${workspaceId}:doc:${documentId}:`;
  const entries: DocumentPresenceEntry[] = [];
  for (const [key, entry] of local.entries()) {
    if (entry.expiresAt <= now) {
      local.delete(key);
      continue;
    }
    if (key.startsWith(localPrefix)) {
      entries.push(entry);
    }
  }
  return entries;
}
