export type KeysetCursor = {
  createdAt: string;
  id: string;
};

export function encodeKeysetCursor(createdAt: Date | string, id: string): string {
  const iso = createdAt instanceof Date ? createdAt.toISOString() : new Date(createdAt).toISOString();
  return Buffer.from(JSON.stringify({ createdAt: iso, id }), "utf8").toString("base64url");
}

export function decodeKeysetCursor(
  cursor: string | null | undefined,
): KeysetCursor | null {
  const trimmed = cursor?.trim();
  if (!trimmed) return null;
  try {
    const parsed = JSON.parse(
      Buffer.from(trimmed, "base64url").toString("utf8"),
    ) as unknown;
    if (
      typeof parsed !== "object" ||
      parsed === null ||
      typeof (parsed as Record<string, unknown>).createdAt !== "string" ||
      typeof (parsed as Record<string, unknown>).id !== "string"
    ) {
      return null;
    }
    const iso = (parsed as KeysetCursor).createdAt;
    const id = (parsed as KeysetCursor).id.trim();
    const date = new Date(iso);
    if (!id || Number.isNaN(date.getTime())) return null;
    return { createdAt: date.toISOString(), id };
  } catch {
    return null;
  }
}

export function parseLimitParam(
  raw: string | null | undefined,
  defaultLimit = 50,
  maxLimit = 100,
): number {
  if (!raw) return defaultLimit;
  const num = Number.parseInt(raw, 10);
  if (!Number.isFinite(num) || num <= 0) return defaultLimit;
  return Math.min(num, maxLimit);
}

/**
 * Builds a Prisma-compatible keyset filter for descending `(createdAt, id)` pagination (`before`)
 * or ascending `(createdAt, id)` pagination (`after`).
 */
export function buildKeysetFilter(
  cursor: KeysetCursor | null,
  direction: "before" | "after" = "before",
): Record<string, unknown> | undefined {
  if (!cursor) return undefined;
  const cursorDate = new Date(cursor.createdAt);
  if (direction === "before") {
    return {
      OR: [
        { createdAt: { lt: cursorDate } },
        { AND: [{ createdAt: cursorDate }, { id: { lt: cursor.id } }] },
      ],
    };
  }
  return {
    OR: [
      { createdAt: { gt: cursorDate } },
      { AND: [{ createdAt: cursorDate }, { id: { gt: cursor.id } }] },
    ],
  };
}

export function slicePaginatedDesc<T extends { createdAt: Date | string; id: string }>(
  rows: T[],
  limit: number,
): {
  items: T[];
  hasMore: boolean;
  nextCursor: string | null;
} {
  const hasMore = rows.length > limit;
  const items = hasMore ? rows.slice(0, limit) : rows;
  const last = items[items.length - 1];
  const nextCursor =
    hasMore && last ? encodeKeysetCursor(last.createdAt, last.id) : null;
  return { items, hasMore, nextCursor };
}
