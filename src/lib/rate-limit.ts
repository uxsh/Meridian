type Bucket = { count: number; resetAt: number };

const buckets = new Map<string, Bucket>();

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
