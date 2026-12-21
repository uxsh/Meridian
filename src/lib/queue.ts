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
const redisUrl = process.env.REDIS_URL;
let queue: Queue<MeridianJob> | null = null;

export async function enqueue(job: MeridianJob): Promise<void> {
  if (redisUrl && !queue) {
    const connection = new IORedis(redisUrl, { maxRetriesPerRequest: null });
    queue = new Queue<MeridianJob>("meridian", { connection });
  }
  if (queue) {
    await queue.add(job.jobType, job, {
      removeOnComplete: 100,
      removeOnFail: 500,
    });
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
