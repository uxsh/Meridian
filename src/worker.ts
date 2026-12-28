import { Worker } from "bullmq";
import IORedis from "ioredis";
import { processJob, type MeridianJob } from "@/lib/queue";
import { flushDueScheduledAndReminders } from "@/lib/scheduler";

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
      jobId: job.id,
    });
    await processJob(job.data);
  },
  { connection },
);

const schedulerTimer = setInterval(() => {
  void flushDueScheduledAndReminders();
}, 15_000);

worker.on("failed", (job, error) => {
  console.error("Meridian worker job failed", {
    requestId: job?.data.requestId,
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
