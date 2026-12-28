import IORedis from "ioredis";

const PRESENCE_TTL_SECONDS = 45;
const globalForPresence = globalThis as typeof globalThis & {
  meridianLocalPresence?: Map<string, number>;
};

function getLocalMap(): Map<string, number> {
  if (!globalForPresence.meridianLocalPresence) {
    globalForPresence.meridianLocalPresence = new Map();
  }
  return globalForPresence.meridianLocalPresence;
}

const redis = process.env.REDIS_URL
  ? new IORedis(process.env.REDIS_URL, {
      maxRetriesPerRequest: 1,
      lazyConnect: true,
    })
  : null;

export async function touchPresence(
  workspaceId: string,
  userId: string,
): Promise<void> {
  const key = `${workspaceId}:${userId}`;
  if (redis) {
    try {
      if (redis.status === "wait") await redis.connect();
      await redis.set(`presence:${key}`, "1", "EX", PRESENCE_TTL_SECONDS);
      return;
    } catch {
      console.warn("Redis presence unavailable; using process-local fallback");
    }
  }
  getLocalMap().set(key, Date.now() + PRESENCE_TTL_SECONDS * 1000);
}

export async function listOnlineUserIds(workspaceId: string): Promise<string[]> {
  const prefix = `presence:${workspaceId}:`;
  if (redis) {
    try {
      if (redis.status === "wait") await redis.connect();
      const keys = await redis.keys(`${prefix}*`);
      return keys.map((key) => key.slice(prefix.length));
    } catch {
      // Fall back to process-local map.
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
