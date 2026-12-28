import { aggregateReactions } from "@/lib/channels";
import { publishWorkspaceEvent } from "@/lib/events";
import { syncMessageMentions } from "@/lib/mentions";
import { prisma } from "@/lib/prisma";

const globalForScheduler = globalThis as typeof globalThis & {
  meridianLastTickAt?: number;
};

const MIN_TICK_INTERVAL_MS = 5_000;

/**
 * Publishes any scheduled messages whose deliverAt <= now and surfaces due reminders.
 * Safe to invoke lazily on request ticks, SSE heartbeats, or from the BullMQ worker.
 */
export async function flushDueScheduledAndReminders(workspaceId?: string): Promise<{
  deliveredMessages: number;
  notifiedReminders: number;
}> {
  const now = new Date();
  let deliveredMessages = 0;
  let notifiedReminders = 0;

  try {
    const dueMessages = await prisma.message.findMany({
      where: {
        ...(workspaceId ? { workspaceId } : {}),
        deletedAt: null,
        deliverAt: { lte: now },
        deliveredAt: null,
      },
      include: {
        author: { select: { id: true, displayName: true } },
        reactions: { select: { emoji: true, userId: true } },
        _count: { select: { replies: { where: { deletedAt: null } } } },
      },
      take: 50,
    });

    for (const msg of dueMessages) {
      const updated = await prisma.message.updateMany({
        where: { id: msg.id, deliveredAt: null },
        data: { deliveredAt: now, createdAt: now, updatedAt: now },
      });
      if (updated.count !== 1) continue;
      deliveredMessages += 1;

      await syncMessageMentions({
        workspaceId: msg.workspaceId,
        channelId: msg.channelId,
        messageId: msg.id,
        authorId: msg.authorId,
        body: msg.body,
      });

      const audit = await prisma.auditEvent.create({
        data: {
          workspaceId: msg.workspaceId,
          actorType: "SYSTEM",
          actorId: msg.authorId,
          requestId: `sched-${msg.id}`,
          action: "MESSAGE_CREATED",
          afterJson: {
            messageId: msg.id,
            channelId: msg.channelId,
            scheduled: true,
          },
        },
      });

      await publishWorkspaceEvent(msg.workspaceId, {
        id: audit.id,
        action: "MESSAGE_CREATED",
        createdAt: audit.createdAt.toISOString(),
        channelId: msg.channelId,
        message: {
          id: msg.id,
          channelId: msg.channelId,
          workspaceId: msg.workspaceId,
          authorId: msg.authorId,
          authorName: msg.author.displayName,
          parentId: msg.parentId,
          body: msg.body,
          replyCount: msg._count.replies,
          pinnedAt: msg.pinnedAt?.toISOString() ?? null,
          pinnedById: msg.pinnedById ?? null,
          reactions: aggregateReactions(msg.reactions, msg.authorId),
          editedAt: null,
          createdAt: now.toISOString(),
          updatedAt: now.toISOString(),
        },
      });
    }

    const dueReminders = await prisma.reminder.findMany({
      where: {
        ...(workspaceId ? { workspaceId } : {}),
        dueAt: { lte: now },
        notifiedAt: null,
        completedAt: null,
      },
      take: 50,
    });

    for (const reminder of dueReminders) {
      await prisma.reminder.update({
        where: { id: reminder.id },
        data: { notifiedAt: now },
      });
      notifiedReminders += 1;
      await publishWorkspaceEvent(reminder.workspaceId, {
        id: `rem-${reminder.id}`,
        action: "REMINDER_DUE",
        createdAt: now.toISOString(),
        reminder: {
          id: reminder.id,
          userId: reminder.userId,
          text: reminder.text,
          channelId: reminder.channelId,
          messageId: reminder.messageId,
          dueAt: reminder.dueAt.toISOString(),
        },
      });
    }
  } catch (error) {
    console.warn("Scheduler tick error", {
      reason: error instanceof Error ? error.name : "unknown",
    });
  }

  return { deliveredMessages, notifiedReminders };
}

export function maybeTriggerSchedulerTick(workspaceId?: string): void {
  const now = Date.now();
  const prev = globalForScheduler.meridianLastTickAt ?? 0;
  if (now - prev < MIN_TICK_INTERVAL_MS) return;
  globalForScheduler.meridianLastTickAt = now;
  void flushDueScheduledAndReminders(workspaceId);
}

/**
 * Applies workspace- and channel-level retentionDays auto-archive sweep (soft-deletes old messages).
 * Off by default whenever retentionDays is null.
 */
export async function runRetentionSweep(workspaceId: string): Promise<{ archivedMessages: number }> {
  const workspace = await prisma.workspace.findUnique({
    where: { id: workspaceId },
    select: { id: true, retentionDays: true },
  });
  if (!workspace) return { archivedMessages: 0 };

  const channels = await prisma.channel.findMany({
    where: { workspaceId },
    select: { id: true, retentionDays: true },
  });

  let archivedMessages = 0;
  const now = Date.now();
  for (const ch of channels) {
    const days = ch.retentionDays ?? workspace.retentionDays;
    if (!days || days <= 0) continue;
    const cutoff = new Date(now - days * 24 * 60 * 60 * 1000);
    const res = await prisma.message.updateMany({
      where: {
        workspaceId,
        channelId: ch.id,
        deletedAt: null,
        pinnedAt: null,
        createdAt: { lt: cutoff },
      },
      data: { deletedAt: new Date(now) },
    });
    archivedMessages += res.count;
  }
  return { archivedMessages };
}
