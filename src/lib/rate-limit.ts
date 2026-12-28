import IORedis from "ioredis";

type Bucket = { count: number; resetAt: number };

const buckets = new Map<string, Bucket>();

const globalForRateLimit = globalThis as typeof globalThis & {
  meridianRateLimitRedis?: IORedis | null;
  meridianRateLimitRedisUrl?: string;
  meridianRateLimitRetryAfter?: number;
};

const RATE_LIMIT_RETRY_COOLDOWN_MS = 30_000;

function getRedisClient(): IORedis | null {
  const redisUrl = process.env.REDIS_URL?.trim();
  if (!redisUrl) return null;
  if ((globalForRateLimit.meridianRateLimitRetryAfter ?? 0) > Date.now()) {
    return null;
  }
  if (
    globalForRateLimit.meridianRateLimitRedis &&
    globalForRateLimit.meridianRateLimitRedisUrl === redisUrl &&
    globalForRateLimit.meridianRateLimitRedis.status !== "end"
  ) {
    return globalForRateLimit.meridianRateLimitRedis;
  }
  const client = new IORedis(redisUrl, {
    maxRetriesPerRequest: 1,
    enableOfflineQueue: false,
    lazyConnect: true,
    retryStrategy: () => null,
  });
  client.on("error", () => {
    globalForRateLimit.meridianRateLimitRetryAfter =
      Date.now() + RATE_LIMIT_RETRY_COOLDOWN_MS;
  });
  globalForRateLimit.meridianRateLimitRedis = client;
  globalForRateLimit.meridianRateLimitRedisUrl = redisUrl;
  return client;
}

export function checkWorkspaceLimit(
  workspaceId: string,
  action: string,
  limit = 20,
  windowMs = 60_000,
  now = Date.now(),
): boolean {
  const key = `${workspaceId}:${action}`;
  const bucket = buckets.get(key);
  if (!bucket || bucket.resetAt <= now) {
    buckets.set(key, { count: 1, resetAt: now + windowMs });
    return true;
  }
  if (bucket.count >= limit) return false;
  bucket.count += 1;
  return true;
}

/**
 * Distributed workspace rate limiter backed by Redis (INCR + PEXPIRE).
 * Gracefully falls back to the in-memory bucket when REDIS_URL is unset or unreachable.
 */
export async function checkWorkspaceLimitAsync(
  workspaceId: string,
  action: string,
  limit = 20,
  windowMs = 60_000,
  now = Date.now(),
): Promise<boolean> {
  const redis = getRedisClient();
  if (!redis) {
    return checkWorkspaceLimit(workspaceId, action, limit, windowMs, now);
  }
  const key = `ratelimit:${workspaceId}:${action}`;
  try {
    if (redis.status === "wait") await redis.connect();
    const count = await redis.incr(key);
    if (count === 1) {
      await redis.pexpire(key, windowMs);
    }
    return count <= limit;
  } catch {
    console.warn("Redis rate limiter unavailable; using process-local fallback");
    return checkWorkspaceLimit(workspaceId, action, limit, windowMs, now);
  }
}

export function __resetRateLimitBucketsForTest(): void {
  buckets.clear();
}
