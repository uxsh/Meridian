import { Worker } from "bullmq";
import IORedis from "ioredis";
import { processJob, type MeridianJob } from "@/lib/queue";
import { flushDueScheduledAndReminders } from "@/lib/scheduler";

const WORKER_HEARTBEAT_KEY = "meridian:worker:heartbeat";

const redisUrl = process.env.REDIS_URL;
if (!redisUrl) {
  throw new Error("REDIS_URL is required for the separate Meridian worker");
}

const connection = new IORedis(redisUrl, { maxRetriesPerRequest: null });
const worker = new Worker<MeridianJob>(
  "meridian",
  async (job) => {
    console.info("Processing Meridian job", {
      requestId: job.data.requestId,
      workspaceId: job.data.workspaceId,
      jobType: job.data.jobType,
      jobId: job.id,
    });
    await processJob(job.data);
  },
  { connection },
);

async function writeHeartbeat() {
  try {
    await connection.set(
      WORKER_HEARTBEAT_KEY,
      new Date().toISOString(),
      "EX",
      60,
    );
  } catch (error) {
    console.warn("Unable to write worker heartbeat", {
      reason: error instanceof Error ? error.name : "unknown",
    });
  }
}

void writeHeartbeat();

const schedulerTimer = setInterval(() => {
  void writeHeartbeat();
  void flushDueScheduledAndReminders();
}, 15_000);

worker.on("failed", (job, error) => {
  console.error("Meridian worker job failed", {
    requestId: job?.data.requestId,
    jobType: job?.data.jobType,
    jobId: job?.id,
    error,
  });
});

async function shutdown() {
  clearInterval(schedulerTimer);
  await worker.close();
  await connection.quit();
}

process.once("SIGINT", () => void shutdown());
process.once("SIGTERM", () => void shutdown());
