import { randomBytes } from "node:crypto";
import { WorkspaceRole } from "@prisma/client";
import { z } from "zod";
import { apiHandler } from "@/lib/api";
import { extractAuditRequestMeta } from "@/lib/audit";
import { hashToken } from "@/lib/auth";
import { HttpError } from "@/lib/errors";
import { prisma } from "@/lib/prisma";
import { requireRole } from "@/lib/tenant";
import { authTokenCreateSchema } from "@/lib/validation";

type RouteContext = { params: Promise<{ slug: string }> };

const deleteSchema = z.object({ id: z.string().min(1) });

export async function GET(request: Request, context: RouteContext) {
  return apiHandler(request, async () => {
    const { slug } = await context.params;
    const { workspace } = await requireRole(slug, [WorkspaceRole.ADMIN]);

    const tokens = await prisma.authToken.findMany({
      where: { workspaceId: workspace.id },
      orderBy: { createdAt: "desc" },
      take: 50,
      select: {
        id: true,
        email: true,
        purpose: true,
        role: true,
        expiresAt: true,
        usedAt: true,
        createdAt: true,
      },
    });

    return Response.json({
      serverNow: new Date().toISOString(),
      tokens: tokens.map((t) => ({
        ...t,
        expiresAt: t.expiresAt.toISOString(),
        usedAt: t.usedAt?.toISOString() ?? null,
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
    const input = authTokenCreateSchema.parse(body);
    const meta = extractAuditRequestMeta(request);

    const email = input.email.toLowerCase();
    let targetUserId: string | null = null;
    if (input.purpose === "PASSWORD_RESET") {
      const targetUser = await prisma.user.findUnique({ where: { email } });
      if (!targetUser) {
        throw new HttpError(404, "No account found with that email.");
      }
      targetUserId = targetUser.id;
    }

    const rawToken = randomBytes(24).toString("base64url");
    const tokenHash = hashToken(rawToken);
    const hours = input.expiresInHours ?? 24;
    const expiresAt = new Date(Date.now() + hours * 60 * 60 * 1000);

    const created = await prisma.authToken.create({
      data: {
        workspaceId: workspace.id,
        userId: targetUserId,
        email,
        purpose: input.purpose,
        role: input.purpose === "INVITE" ? (input.role ?? WorkspaceRole.MEMBER) : null,
        tokenHash,
        expiresAt,
        createdById: user.id,
      },
    });

    await prisma.auditEvent.create({
      data: {
        workspaceId: workspace.id,
        actorType: "USER",
        actorId: user.id,
        requestId,
        action: input.purpose === "INVITE" ? "INVITE_TOKEN_CREATED" : "RESET_TOKEN_CREATED",
        userAgent: meta.userAgent,
        ipHash: meta.ipHash,
        afterJson: { tokenId: created.id, email, purpose: input.purpose },
      },
    });

    return Response.json(
      {
        token: {
          id: created.id,
          email: created.email,
          purpose: created.purpose,
          role: created.role,
          expiresAt: created.expiresAt.toISOString(),
        },
        rawToken,
        redeemPath: `/reset?token=${encodeURIComponent(rawToken)}`,
      },
      { status: 201 },
    );
  });
}

export async function DELETE(request: Request, context: RouteContext) {
  return apiHandler(request, async () => {
    const { slug } = await context.params;
    const { workspace } = await requireRole(slug, [WorkspaceRole.ADMIN]);
    const body: unknown = await request.json();
    const input = deleteSchema.parse(body);

    await prisma.authToken.deleteMany({
      where: { id: input.id, workspaceId: workspace.id },
    });
    return Response.json({ ok: true });
  });
}
