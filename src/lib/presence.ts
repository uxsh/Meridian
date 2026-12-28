import IORedis from "ioredis";

const PRESENCE_TTL_SECONDS = 45;
const globalForPresence = globalThis as typeof globalThis & {
  meridianLocalPresence?: Map<string, number>;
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
): Promise<void> {
  const key = `${workspaceId}:${userId}`;
  const redis = getRedisClient();
  if (redis) {
    try {
      if (redis.status === "wait" || redis.status === "close" || redis.status === "end") {
        await redis.connect();
      }
      await redis.set(`presence:${key}`, "1", "EX", PRESENCE_TTL_SECONDS);
      return;
    } catch {
      globalForPresence.meridianPresenceRetryAfter = Date.now() + REDIS_RETRY_COOLDOWN_MS;
    }
  }
  getLocalMap().set(key, Date.now() + PRESENCE_TTL_SECONDS * 1000);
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
