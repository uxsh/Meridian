import { WorkspaceRole } from "@prisma/client";
import { z } from "zod";
import { apiHandler } from "@/lib/api";
import { HttpError } from "@/lib/errors";
import { prisma } from "@/lib/prisma";
import { requireRole } from "@/lib/tenant";
import { executeWebhookDelivery } from "@/lib/webhooks";

type RouteContext = { params: Promise<{ slug: string }> };

const replaySchema = z.object({
  deliveryId: z.string().min(1),
});

export async function GET(request: Request, context: RouteContext) {
  return apiHandler(request, async () => {
    const { slug } = await context.params;
    const { workspace } = await requireRole(slug, [WorkspaceRole.ADMIN]);

    const url = new URL(request.url);
    const statusFilter = url.searchParams.get("status")?.trim();

    const rows = await prisma.webhookDelivery.findMany({
      where: {
        workspaceId: workspace.id,
        ...(statusFilter ? { status: statusFilter } : {}),
      },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      take: 50,
      include: {
        webhook: { select: { id: true, name: true, url: true } },
      },
    });

    return Response.json({
      deliveries: rows.map((row) => ({
        id: row.id,
        webhookId: row.webhookId,
        webhookName: row.webhook?.name ?? "Deleted webhook",
        webhookUrl: row.webhook?.url ?? "",
        eventName: row.eventName,
        attempt: row.attempt,
        maxAttempts: row.maxAttempts,
        status: row.status,
        httpStatus: row.httpStatus,
        errorMessage: row.errorMessage,
        nextRetryAt: row.nextRetryAt?.toISOString() ?? null,
        deadLetteredAt: row.deadLetteredAt?.toISOString() ?? null,
        deliveredAt: row.deliveredAt?.toISOString() ?? null,
        createdAt: row.createdAt.toISOString(),
      })),
    });
  });
}

export async function POST(request: Request, context: RouteContext) {
  return apiHandler(request, async (requestId) => {
    const { slug } = await context.params;
    const { user, workspace } = await requireRole(slug, [WorkspaceRole.ADMIN]);
    const body: unknown = await request.json();
    const input = replaySchema.parse(body);

    const existing = await prisma.webhookDelivery.findFirst({
      where: { id: input.deliveryId, workspaceId: workspace.id },
    });
    if (!existing) throw new HttpError(404, "Webhook delivery not found");

    await prisma.webhookDelivery.update({
      where: { id: existing.id },
      data: {
        status: "PENDING",
        attempt: 0,
        deadLetteredAt: null,
        nextRetryAt: null,
        errorMessage: null,
      },
    });

    const outcome = await executeWebhookDelivery(existing.id, requestId);

    await prisma.auditEvent.create({
      data: {
        workspaceId: workspace.id,
        actorType: "USER",
        actorId: user.id,
        requestId,
        action: "WEBHOOK_DELIVERY_REPLAYED",
        afterJson: {
          deliveryId: existing.id,
          status: outcome.status,
          httpStatus: outcome.httpStatus,
        },
      },
    });

    return Response.json({
      deliveryId: existing.id,
      status: outcome.status,
      httpStatus: outcome.httpStatus,
      errorMessage: outcome.errorMessage,
    });
  });
}
