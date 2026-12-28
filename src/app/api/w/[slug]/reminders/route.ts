import { z } from "zod";
import { apiHandler } from "@/lib/api";
import { HttpError } from "@/lib/errors";
import { prisma } from "@/lib/prisma";
import { maybeTriggerSchedulerTick } from "@/lib/scheduler";
import { requireWorkspace } from "@/lib/tenant";
import { reminderCreateSchema } from "@/lib/validation";

type RouteContext = { params: Promise<{ slug: string }> };

const patchSchema = z.object({
  id: z.string().min(1),
  action: z.enum(["complete", "snooze"]),
  minutes: z.number().int().min(1).max(10080).optional(),
});

const deleteSchema = z.object({
  id: z.string().min(1),
});

export async function GET(request: Request, context: RouteContext) {
  return apiHandler(request, async () => {
    const { slug } = await context.params;
    const { user, workspace } = await requireWorkspace(slug);
    maybeTriggerSchedulerTick(workspace.id);

    const rows = await prisma.reminder.findMany({
      where: { workspaceId: workspace.id, userId: user.id },
      orderBy: [{ completedAt: "asc" }, { dueAt: "asc" }],
      take: 100,
    });

    const now = Date.now();
    const reminders = rows.map((r) => ({
      id: r.id,
      text: r.text,
      channelId: r.channelId,
      messageId: r.messageId,
      dueAt: r.dueAt.toISOString(),
      notifiedAt: r.notifiedAt?.toISOString() ?? null,
      completedAt: r.completedAt?.toISOString() ?? null,
      isDue: !r.completedAt && r.dueAt.getTime() <= now,
      createdAt: r.createdAt.toISOString(),
    }));
    const dueCount = reminders.filter((r) => r.isDue).length;
    return Response.json({ reminders, dueCount });
  });
}

export async function POST(request: Request, context: RouteContext) {
  return apiHandler(request, async () => {
    const { slug } = await context.params;
    const { user, workspace } = await requireWorkspace(slug);
    const body: unknown = await request.json();
    const input = reminderCreateSchema.parse(body);

    const dueAt = new Date(input.dueAt);
    if (Number.isNaN(dueAt.getTime())) {
      throw new HttpError(400, "Invalid reminder time");
    }

    const reminder = await prisma.reminder.create({
      data: {
        workspaceId: workspace.id,
        userId: user.id,
        channelId: input.channelId ?? null,
        messageId: input.messageId ?? null,
        text: input.text,
        dueAt,
      },
    });
    return Response.json(
      {
        reminder: {
          id: reminder.id,
          text: reminder.text,
          dueAt: reminder.dueAt.toISOString(),
          channelId: reminder.channelId,
          messageId: reminder.messageId,
          completedAt: null,
          isDue: reminder.dueAt.getTime() <= Date.now(),
        },
      },
      { status: 201 },
    );
  });
}

export async function PATCH(request: Request, context: RouteContext) {
  return apiHandler(request, async () => {
    const { slug } = await context.params;
    const { user, workspace } = await requireWorkspace(slug);
    const body: unknown = await request.json();
    const input = patchSchema.parse(body);

    const existing = await prisma.reminder.findFirst({
      where: { id: input.id, workspaceId: workspace.id, userId: user.id },
    });
    if (!existing) throw new HttpError(404, "Reminder not found");

    if (input.action === "complete") {
      await prisma.reminder.update({
        where: { id: existing.id },
        data: { completedAt: new Date() },
      });
    } else {
      const nextDue = new Date(Date.now() + (input.minutes ?? 15) * 60_000);
      await prisma.reminder.update({
        where: { id: existing.id },
        data: { dueAt: nextDue, notifiedAt: null, completedAt: null },
      });
    }
    return Response.json({ ok: true });
  });
}

export async function DELETE(request: Request, context: RouteContext) {
  return apiHandler(request, async () => {
    const { slug } = await context.params;
    const { user, workspace } = await requireWorkspace(slug);
    const body: unknown = await request.json();
    const input = deleteSchema.parse(body);

    await prisma.reminder.deleteMany({
      where: { id: input.id, workspaceId: workspace.id, userId: user.id },
    });
    return Response.json({ ok: true });
  });
}
