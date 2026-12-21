import IORedis from "ioredis";

const localPresence = new Map<string, number>();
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
      await redis.set(`presence:${key}`, "1", "EX", 45);
      return;
    } catch {
      console.warn("Redis presence unavailable; using process-local fallback");
    }
  }
  localPresence.set(key, Date.now() + 45_000);
}
