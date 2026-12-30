import IORedis from "ioredis";
import { apiHandler } from "@/lib/api";
import { getActiveKeyVersion, getPreviousKeyCount } from "@/lib/crypto";
import { isDemoMode } from "@/lib/demo-mode";
import { prisma } from "@/lib/prisma";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const WORKER_HEARTBEAT_KEY = "meridian:worker:heartbeat";
const WORKER_STALE_AFTER_MS = 60_000;

type SubsystemCheck = {
  ok: boolean;
  status: string;
  detail?: string;
};

async function checkDatabase(): Promise<SubsystemCheck & { pgvector: boolean }> {
  if (isDemoMode()) {
    return {
      ok: true,
      status: "sandbox",
      pgvector: false,
      detail: "Running with in-memory sandbox parity",
    };
  }
  try {
    await prisma.$queryRaw`SELECT 1`;
    let pgvector = false;
    try {
      const ext = await prisma.$queryRaw<Array<{ extname: string }>>`
        SELECT extname FROM pg_extension WHERE extname = 'vector'
      `;
      pgvector = ext.length > 0;
    } catch {
      pgvector = false;
    }
    return { ok: true, status: "connected", pgvector };
  } catch (error) {
    return {
      ok: false,
      status: "error",
      pgvector: false,
      detail: error instanceof Error ? error.message : "Database query failed",
    };
  }
}

async function checkRedisAndWorker(): Promise<{
  redis: SubsystemCheck;
  worker: SubsystemCheck;
}> {
  const redisUrl = process.env.REDIS_URL?.trim();
  if (!redisUrl) {
    return {
      redis: { ok: true, status: isDemoMode() ? "sandbox" : "disabled" },
      worker: {
        ok: true,
        status: "in-process",
        detail: "Using local queue and lazy scheduler",
      },
    };
  }

  const client = new IORedis(redisUrl, {
    maxRetriesPerRequest: 1,
    connectTimeout: 2_000,
    lazyConnect: true,
    retryStrategy: () => null,
  });

  try {
    await client.connect();
    const pong = await client.ping();
    const rawHeartbeat = await client.get(WORKER_HEARTBEAT_KEY);
    let worker: SubsystemCheck = { ok: true, status: "unknown" };
    if (rawHeartbeat) {
      const ts = Number(rawHeartbeat);
      const ageMs = Number.isFinite(ts) ? Date.now() - ts : Number.POSITIVE_INFINITY;
      worker =
        ageMs <= WORKER_STALE_AFTER_MS
          ? { ok: true, status: "active", detail: `heartbeat ${Math.round(ageMs / 1000)}s ago` }
          : { ok: false, status: "stale", detail: `last heartbeat ${Math.round(ageMs / 1000)}s ago` };
    } else {
      worker = {
        ok: true,
        status: "idle",
        detail: "No dedicated worker heartbeat recorded yet",
      };
    }
    return {
      redis: { ok: pong === "PONG", status: "connected" },
      worker,
    };
  } catch (error) {
    return {
      redis: {
        ok: false,
        status: "error",
        detail: error instanceof Error ? error.message : "Redis unreachable",
      },
      worker: { ok: true, status: "in-process-fallback" },
    };
  } finally {
    client.disconnect();
  }
}

export async function GET(request: Request) {
  return apiHandler(request, async () => {
    const [db, infra] = await Promise.all([
      checkDatabase(),
      checkRedisAndWorker(),
    ]);

    const healthy = db.ok && (isDemoMode() || infra.redis.ok);
    const activeKeyVersion = getActiveKeyVersion();
    const previousKeysCount = getPreviousKeyCount();
    const wsEnabled = process.env.REALTIME_WS_ENABLED?.trim().toLowerCase() === "true";

    return Response.json(
      {
        ok: healthy,
        mode: isDemoMode() ? "sandbox" : "production",
        timestamp: new Date().toISOString(),
        checks: {
          database: db,
          redis: infra.redis,
          worker: infra.worker,
        },
        capabilities: {
          pgvector: db.pgvector,
          realtime: {
            websocketGateway: wsEnabled,
            sseHttpFallback: true,
          },
          encryption: {
            activeKeyVersion,
            previousKeysCount,
          },
        },
      },
      { status: healthy ? 200 : 503 },
    );
  });
}
