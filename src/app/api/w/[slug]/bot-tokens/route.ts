import { randomBytes } from "node:crypto";
import { WorkspaceRole } from "@prisma/client";
import { z } from "zod";
import { apiHandler } from "@/lib/api";
import { hashToken } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { requireRole } from "@/lib/tenant";
import { botTokenCreateSchema } from "@/lib/validation";

type RouteContext = { params: Promise<{ slug: string }> };

const deleteSchema = z.object({ id: z.string().min(1) });

export async function GET(request: Request, context: RouteContext) {
  return apiHandler(request, async () => {
    const { slug } = await context.params;
    const { workspace } = await requireRole(slug, [WorkspaceRole.ADMIN]);

    const tokens = await prisma.botToken.findMany({
      where: { workspaceId: workspace.id },
      orderBy: { createdAt: "desc" },
      select: {
        id: true,
        name: true,
        prefix: true,
        scopes: true,
        lastUsedAt: true,
        revokedAt: true,
        createdAt: true,
      },
    });

    return Response.json({
      tokens: tokens.map((t) => ({
        ...t,
        lastUsedAt: t.lastUsedAt?.toISOString() ?? null,
        revokedAt: t.revokedAt?.toISOString() ?? null,
        createdAt: t.createdAt.toISOString(),
      })),
    });
  });
}

export async function POST(request: Request, context: RouteContext) {
  return apiHandler(request, async (requestId) => {
    const { slug } = await context.params;
    const { user, workspace } = await requireRole(slug, [WorkspaceRole.ADMIN]);
    const body: unknown = await request.json();
    const input = botTokenCreateSchema.parse(body);

    const rawToken = `mrd_bot_${randomBytes(24).toString("hex")}`;
    const prefix = rawToken.slice(0, 14);
    const tokenHash = hashToken(rawToken);

    const created = await prisma.botToken.create({
      data: {
        workspaceId: workspace.id,
        name: input.name,
        prefix,
        tokenHash,
        scopes: input.scopes,
        createdById: user.id,
      },
    });

    await prisma.auditEvent.create({
      data: {
        workspaceId: workspace.id,
        actorType: "USER",
        actorId: user.id,
        requestId,
        action: "BOT_TOKEN_CREATED",
        afterJson: { tokenId: created.id, name: created.name, scopes: created.scopes },
      },
    });

    return Response.json(
      {
        token: {
          id: created.id,
          name: created.name,
          prefix: created.prefix,
          scopes: created.scopes,
          lastUsedAt: null,
          revokedAt: null,
          createdAt: created.createdAt.toISOString(),
        },
        rawToken,
      },
      { status: 201 },
    );
  });
}

export async function DELETE(request: Request, context: RouteContext) {
  return apiHandler(request, async (requestId) => {
    const { slug } = await context.params;
    const { user, workspace } = await requireRole(slug, [WorkspaceRole.ADMIN]);
    const body: unknown = await request.json();
    const input = deleteSchema.parse(body);

    await prisma.botToken.updateMany({
      where: { id: input.id, workspaceId: workspace.id, revokedAt: null },
      data: { revokedAt: new Date() },
    });

    await prisma.auditEvent.create({
      data: {
        workspaceId: workspace.id,
        actorType: "USER",
        actorId: user.id,
        requestId,
        action: "BOT_TOKEN_REVOKED",
        afterJson: { tokenId: input.id },
      },
    });

    return Response.json({ ok: true });
  });
}
