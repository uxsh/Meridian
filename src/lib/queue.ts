import { Queue } from "bullmq";
import IORedis from "ioredis";
import { prisma } from "@/lib/prisma";

export type MeridianJob = {
  workspaceId: string;
  jobType: "SCAN";
  payload: Record<string, string>;
  requestId: string;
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
        removeOnComplete: 100,
        removeOnFail: 500,
      });
      return;
    } catch {
      queueRetryAfter = Date.now() + QUEUE_RETRY_COOLDOWN_MS;
    }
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
  const documentId = job.payload.documentId;
  if (!documentId) throw new Error("SCAN job is missing documentId");
  const document = await prisma.workspaceDocument.findFirst({
    where: { id: documentId, workspaceId: job.workspaceId },
    select: { id: true },
  });
  if (!document) return;
  await prisma.auditEvent.create({
    data: {
      workspaceId: job.workspaceId,
      actorType: "SYSTEM",
      requestId: job.requestId,
      action: "DOCUMENT_SCAN_COMPLETED",
      afterJson: { documentId },
    },
  });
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
