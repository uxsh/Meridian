import { afterEach, describe, expect, it, vi } from "vitest";
import { GET } from "@/app/api/health/route";
import { prisma } from "@/lib/prisma";

describe("GET /api/health", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it("reports healthy sandbox status with encryption and realtime capabilities", async () => {
    vi.stubEnv("DEMO_MODE", "true");
    vi.stubEnv("REDIS_URL", "");
    vi.stubEnv("REALTIME_WS_ENABLED", "false");

    const res = await GET(new Request("http://localhost:3000/api/health"));
    expect(res.status).toBe(200);
    const json = (await res.json()) as {
      ok: boolean;
      mode: string;
      checks: {
        database: { ok: boolean; status: string };
        redis: { ok: boolean; status: string };
        worker: { ok: boolean; status: string };
      };
      capabilities: {
        realtime: { websocketGateway: boolean; sseHttpFallback: boolean };
        encryption: { activeKeyVersion: number; previousKeysCount: number };
      };
    };
    expect(json.ok).toBe(true);
    expect(json.mode).toBe("sandbox");
    expect(json.checks.database.status).toBe("sandbox");
    expect(json.capabilities.realtime.sseHttpFallback).toBe(true);
    expect(json.capabilities.encryption.activeKeyVersion).toBeGreaterThanOrEqual(1);
  });

  it("returns 503 when database check fails in non-demo mode", async () => {
    vi.stubEnv("DEMO_MODE", "false");
    vi.stubEnv("DATABASE_URL", "postgresql://postgres:postgres@127.0.0.1:5432/meridian");
    vi.stubEnv("REDIS_URL", "");

    const prismaWithRaw = prisma as unknown as { $queryRaw?: unknown };
    const original = prismaWithRaw.$queryRaw;
    prismaWithRaw.$queryRaw = vi.fn().mockRejectedValueOnce(new Error("connection refused"));

    try {
      const res = await GET(new Request("http://localhost:3000/api/health"));
      expect(res.status).toBe(503);
      const json = (await res.json()) as { ok: boolean; checks: { database: { ok: boolean; status: string } } };
      expect(json.ok).toBe(false);
      expect(json.checks.database.ok).toBe(false);
      expect(json.checks.database.status).toBe("error");
    } finally {
      if (original === undefined) {
        delete prismaWithRaw.$queryRaw;
      } else {
        prismaWithRaw.$queryRaw = original;
      }
    }
  });
});
