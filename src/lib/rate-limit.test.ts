import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  __resetRateLimitBucketsForTest,
  checkWorkspaceLimit,
  checkWorkspaceLimitAsync,
} from "@/lib/rate-limit";

describe("workspace rate limiter", () => {
  beforeEach(() => {
    __resetRateLimitBucketsForTest();
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("enforces synchronous in-memory limits per workspace and action", () => {
    const now = 1_000;
    expect(checkWorkspaceLimit("ws-1", "scan", 2, 60_000, now)).toBe(true);
    expect(checkWorkspaceLimit("ws-1", "scan", 2, 60_000, now)).toBe(true);
    expect(checkWorkspaceLimit("ws-1", "scan", 2, 60_000, now)).toBe(false);
    expect(checkWorkspaceLimit("ws-2", "scan", 2, 60_000, now)).toBe(true);
    expect(checkWorkspaceLimit("ws-1", "scan", 2, 60_000, now + 60_001)).toBe(true);
  });

  it("falls back cleanly to in-memory limiter when REDIS_URL is unset", async () => {
    vi.stubEnv("REDIS_URL", "");
    expect(await checkWorkspaceLimitAsync("ws-async", "msg", 1, 60_000, 100)).toBe(true);
    expect(await checkWorkspaceLimitAsync("ws-async", "msg", 1, 60_000, 100)).toBe(false);
  });
});
