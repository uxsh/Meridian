import { describe, expect, it } from "vitest";
import {
  buildKeysetFilter,
  decodeKeysetCursor,
  encodeKeysetCursor,
  parseLimitParam,
  slicePaginatedDesc,
} from "./pagination";

describe("Keyset pagination helpers", () => {
  it("encodes and decodes valid cursors and rejects corrupt values", () => {
    const date = new Date("2026-12-28T12:00:00.000Z");
    const token = encodeKeysetCursor(date, "msg_123");
    const decoded = decodeKeysetCursor(token);

    expect(decoded).toEqual({
      createdAt: "2026-12-28T12:00:00.000Z",
      id: "msg_123",
    });

    expect(decodeKeysetCursor("")).toBeNull();
    expect(decodeKeysetCursor("not-valid-base64")).toBeNull();
    expect(
      decodeKeysetCursor(Buffer.from(JSON.stringify({ id: "only-id" })).toString("base64url")),
    ).toBeNull();
  });

  it("clamps limit parameters safely", () => {
    expect(parseLimitParam(undefined, 50, 100)).toBe(50);
    expect(parseLimitParam("0", 50, 100)).toBe(50);
    expect(parseLimitParam("-5", 50, 100)).toBe(50);
    expect(parseLimitParam("25", 50, 100)).toBe(25);
    expect(parseLimitParam("500", 50, 100)).toBe(100);
  });

  it("builds tie-breaking keyset filters for before and after directions", () => {
    const cursor = { createdAt: "2026-12-28T12:00:00.000Z", id: "msg_050" };
    const before = buildKeysetFilter(cursor, "before") as Record<string, unknown>;
    const after = buildKeysetFilter(cursor, "after") as Record<string, unknown>;

    expect(before).toHaveProperty("OR");
    expect(after).toHaveProperty("OR");
    expect(buildKeysetFilter(null, "before")).toBeUndefined();
  });

  it("slices descending result pages cleanly without duplicates across equal timestamps", () => {
    const sameTs = "2026-12-28T12:00:00.000Z";
    const rows = [
      { id: "id_5", createdAt: sameTs },
      { id: "id_4", createdAt: sameTs },
      { id: "id_3", createdAt: sameTs },
    ];

    const page1 = slicePaginatedDesc(rows, 2);
    expect(page1.items.map((r) => r.id)).toEqual(["id_5", "id_4"]);
    expect(page1.hasMore).toBe(true);
    expect(page1.nextCursor).toBe(encodeKeysetCursor(sameTs, "id_4"));

    const tail = slicePaginatedDesc([rows[2]!], 2);
    expect(tail.items.map((r) => r.id)).toEqual(["id_3"]);
    expect(tail.hasMore).toBe(false);
    expect(tail.nextCursor).toBeNull();
  });
});
