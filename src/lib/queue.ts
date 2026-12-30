import { Queue } from "bullmq";
import IORedis from "ioredis";
import { reindexWorkspaceEmbeddings } from "@/lib/ingestion";
import { prisma } from "@/lib/prisma";

export type MeridianJobType =
  | "SCAN"
  | "REINDEX_WORKSPACE_EMBEDDINGS"
  | "INDEX_DOCUMENT_CRDT"
  | "SCAN_AND_THUMBNAIL"
  | "DELIVER_WEBHOOK";

export type MeridianJob = {
  workspaceId: string;
  jobType: MeridianJobType;
  payload: Record<string, string>;
  requestId: string;
  jobId?: string;
  delayMs?: number;
};

const localJobs: MeridianJob[] = [];
let localWorkerRunning = false;
let queue: Queue<MeridianJob> | null = null;
let queueConnection: IORedis | null = null;
let queueRetryAfter = 0;

const QUEUE_RETRY_COOLDOWN_MS = 30_000;

export async function enqueue(job: MeridianJob): Promise<void> {
  const redisUrl = process.env.REDIS_URL?.trim();
  if (redisUrl && queueRetryAfter <= Date.now()) {
    try {
      if (!queue || !queueConnection || queueConnection.status === "end") {
        queueConnection = new IORedis(redisUrl, {
          maxRetriesPerRequest: null,
          enableOfflineQueue: false,
          lazyConnect: true,
          retryStrategy: () => null,
        });
        queueConnection.on("error", () => {
          queueRetryAfter = Date.now() + QUEUE_RETRY_COOLDOWN_MS;
        });
        queue = new Queue<MeridianJob>("meridian", { connection: queueConnection });
        queue.on("error", () => {
          queueRetryAfter = Date.now() + QUEUE_RETRY_COOLDOWN_MS;
        });
      }
      if (queueConnection.status === "wait") {
        await queueConnection.connect();
      }
      await queue.add(job.jobType, job, {
        jobId: job.jobId,
        delay: job.delayMs,
        ...(job.jobType === "DELIVER_WEBHOOK"
          ? { attempts: 5, backoff: { type: "exponential", delay: 2_000 } }
          : {}),
        removeOnComplete: 100,
        removeOnFail: 500,
      });
      return;
    } catch {
      queueRetryAfter = Date.now() + QUEUE_RETRY_COOLDOWN_MS;
    }
  }
  if (process.env.VERCEL) {
    try {
      await processJob(job);
    } catch (error) {
      console.error("Serverless inline job failed", {
        requestId: job.requestId,
        workspaceId: job.workspaceId,
        jobType: job.jobType,
        error,
      });
    }
    return;
  }
  localJobs.push(job);
  if (!localWorkerRunning) {
    localWorkerRunning = true;
    queueMicrotask(() => {
      void processLocalQueue();
    });
  }
}

export async function processJob(job: MeridianJob): Promise<void> {
  switch (job.jobType) {
    case "SCAN":
    case "SCAN_AND_THUMBNAIL": {
      const documentId = job.payload.documentId;
      if (!documentId) throw new Error(`${job.jobType} job is missing documentId`);
      const { scanAndThumbnailDocument } = await import("@/lib/media-scan");
      await scanAndThumbnailDocument(job.workspaceId, documentId, job.requestId);
      return;
    }
    case "REINDEX_WORKSPACE_EMBEDDINGS": {
      const result = await reindexWorkspaceEmbeddings(job.workspaceId);
      await prisma.auditEvent.create({
        data: {
          workspaceId: job.workspaceId,
          actorType: "SYSTEM",
          requestId: job.requestId,
          action: "WORKSPACE_EMBEDDINGS_REINDEXED",
          afterJson: result,
        },
      });
      return;
    }
    case "INDEX_DOCUMENT_CRDT": {
      const documentId = job.payload.documentId;
      const expectedVersion = Number.parseInt(job.payload.docVersion ?? "0", 10);
      if (!documentId || !Number.isFinite(expectedVersion) || expectedVersion <= 0) {
        return;
      }
      const { indexDocumentCrdtAtVersion } = await import("@/lib/crdt");
      const res = await indexDocumentCrdtAtVersion(
        job.workspaceId,
        documentId,
        expectedVersion,
      );
      if (!res.skipped) {
        await prisma.auditEvent.create({
          data: {
            workspaceId: job.workspaceId,
            actorType: "SYSTEM",
            requestId: job.requestId,
            action: "DOCUMENT_CRDT_INDEXED",
            afterJson: {
              documentId,
              docVersion: expectedVersion,
              chunksWritten: res.chunksWritten ?? 0,
            },
          },
        });
      }
      return;
    }
    case "DELIVER_WEBHOOK": {
      const deliveryId = job.payload.deliveryId;
      if (!deliveryId) return;
      const { executeWebhookDelivery } = await import("@/lib/webhooks");
      const outcome = await executeWebhookDelivery(deliveryId, job.requestId);
      if (outcome.status === "FAILED" && process.env.REDIS_URL?.trim()) {
        throw new Error(outcome.errorMessage ?? "Webhook delivery failed");
      }
      return;
    }
  }
}

async function processLocalQueue(): Promise<void> {
  try {
    while (localJobs.length > 0) {
      const job = localJobs.shift();
      if (!job) continue;
      try {
        await processJob(job);
      } catch (error) {
        console.error("In-process queue job failed", {
          requestId: job.requestId,
          workspaceId: job.workspaceId,
          jobType: job.jobType,
          error,
        });
      }
    }
  } finally {
    localWorkerRunning = false;
    if (localJobs.length > 0) {
      localWorkerRunning = true;
      queueMicrotask(() => {
        void processLocalQueue();
      });
    }
  }
}
