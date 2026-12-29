import { WorkspaceRole } from "@prisma/client";
import { z } from "zod";
import { apiHandler } from "@/lib/api";
import { encryptSecret } from "@/lib/crypto";
import { HttpError } from "@/lib/errors";
import { prisma } from "@/lib/prisma";
import { requireRole } from "@/lib/tenant";
import { webhookCreateSchema } from "@/lib/validation";
import {
  WEBHOOK_EVENTS,
  generateWebhookSecret,
  rotateWebhookSecret,
  validateWebhookUrl,
} from "@/lib/webhooks";

type RouteContext = { params: Promise<{ slug: string }> };

const patchSchema = z.object({
  id: z.string().min(1),
  isActive: z.boolean().optional(),
  action: z.enum(["rotate", "toggle"]).optional(),
});

const deleteSchema = z.object({ id: z.string().min(1) });

export async function GET(request: Request, context: RouteContext) {
  return apiHandler(request, async () => {
    const { slug } = await context.params;
    const { workspace } = await requireRole(slug, [WorkspaceRole.ADMIN]);

    const hooks = await prisma.outgoingWebhook.findMany({
      where: { workspaceId: workspace.id },
      orderBy: { createdAt: "desc" },
      select: {
        id: true,
        name: true,
        url: true,
        events: true,
        isActive: true,
        lastStatus: true,
        lastTriggeredAt: true,
        secretRotatedAt: true,
        createdAt: true,
      },
    });

    return Response.json({
      availableEvents: WEBHOOK_EVENTS,
      webhooks: hooks.map((h) => ({
        ...h,
        lastTriggeredAt: h.lastTriggeredAt?.toISOString() ?? null,
        secretRotatedAt: h.secretRotatedAt?.toISOString() ?? null,
        createdAt: h.createdAt.toISOString(),
      })),
    });
  });
}

export async function POST(request: Request, context: RouteContext) {
  return apiHandler(request, async (requestId) => {
    const { slug } = await context.params;
    const { user, workspace } = await requireRole(slug, [WorkspaceRole.ADMIN]);
    const body: unknown = await request.json();
    const input = webhookCreateSchema.parse(body);

    const urlCheck = validateWebhookUrl(input.url);
    if (!urlCheck.ok) {
      throw new HttpError(400, urlCheck.error);
    }

    const rawSecret = generateWebhookSecret();
    const encrypted = encryptSecret(rawSecret);

    const created = await prisma.outgoingWebhook.create({
      data: {
        workspaceId: workspace.id,
        name: input.name,
        url: urlCheck.url,
        secretEnc: encrypted.encryptedApiKey,
        secretIv: encrypted.iv,
        secretAuthTag: encrypted.authTag,
        keyVersion: encrypted.keyVersion,
        events: input.events,
        createdById: user.id,
      },
    });

    await prisma.auditEvent.create({
      data: {
        workspaceId: workspace.id,
        actorType: "USER",
        actorId: user.id,
        requestId,
        action: "WEBHOOK_CREATED",
        afterJson: { webhookId: created.id, name: created.name, events: created.events },
      },
    });

    return Response.json(
      {
        webhook: {
          id: created.id,
          name: created.name,
          url: created.url,
          events: created.events,
          isActive: created.isActive,
          lastStatus: null,
          lastTriggeredAt: null,
          secretRotatedAt: null,
          createdAt: created.createdAt.toISOString(),
        },
        signingSecret: rawSecret,
      },
      { status: 201 },
    );
  });
}

export async function PATCH(request: Request, context: RouteContext) {
  return apiHandler(request, async (requestId) => {
    const { slug } = await context.params;
    const { user, workspace } = await requireRole(slug, [WorkspaceRole.ADMIN]);
    const body: unknown = await request.json();
    const input = patchSchema.parse(body);

    if (input.action === "rotate") {
      const { signingSecret } = await rotateWebhookSecret(workspace.id, input.id);
      await prisma.auditEvent.create({
        data: {
          workspaceId: workspace.id,
          actorType: "USER",
          actorId: user.id,
          requestId,
          action: "WEBHOOK_SECRET_ROTATED",
          afterJson: { webhookId: input.id },
        },
      });
      return Response.json({ ok: true, signingSecret });
    }

    if (typeof input.isActive === "boolean") {
      await prisma.outgoingWebhook.updateMany({
        where: { id: input.id, workspaceId: workspace.id },
        data: { isActive: input.isActive },
      });
    }
    return Response.json({ ok: true });
  });
}

export async function DELETE(request: Request, context: RouteContext) {
  return apiHandler(request, async () => {
    const { slug } = await context.params;
    const { workspace } = await requireRole(slug, [WorkspaceRole.ADMIN]);
    const body: unknown = await request.json();
    const input = deleteSchema.parse(body);

    await prisma.outgoingWebhook.deleteMany({
      where: { id: input.id, workspaceId: workspace.id },
    });
    return Response.json({ ok: true });
  });
}
