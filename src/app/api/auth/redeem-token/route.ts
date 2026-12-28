import { WorkspaceRole } from "@prisma/client";
import { hash } from "bcryptjs";
import { apiHandler } from "@/lib/api";
import { extractAuditRequestMeta } from "@/lib/audit";
import { hashToken } from "@/lib/auth";
import { HttpError } from "@/lib/errors";
import { prisma } from "@/lib/prisma";
import { authTokenConsumeSchema } from "@/lib/validation";

export async function POST(request: Request) {
  return apiHandler(request, async (requestId) => {
    const body: unknown = await request.json();
    const input = authTokenConsumeSchema.parse(body);
    const tokenHash = hashToken(input.token);
    const meta = extractAuditRequestMeta(request);

    const record = await prisma.authToken.findUnique({ where: { tokenHash } });
    if (!record || record.usedAt || record.expiresAt.getTime() <= Date.now()) {
      throw new HttpError(400, "This link is invalid or has expired.");
    }

    const passwordHash = await hash(input.password, 12);

    if (record.purpose === "PASSWORD_RESET") {
      if (!record.userId) {
        throw new HttpError(400, "Reset token is missing an account reference.");
      }
      await prisma.$transaction(async (tx) => {
        await tx.user.update({
          where: { id: record.userId! },
          data: {
            passwordHash,
            sessionVersion: { increment: 1 },
          },
        });
        await tx.userSession.updateMany({
          where: { userId: record.userId!, revokedAt: null },
          data: { revokedAt: new Date() },
        });
        await tx.authToken.update({
          where: { id: record.id },
          data: { usedAt: new Date() },
        });
        if (record.workspaceId) {
          await tx.auditEvent.create({
            data: {
              workspaceId: record.workspaceId,
              actorType: "USER",
              actorId: record.userId!,
              requestId,
              action: "PASSWORD_RESET_COMPLETED",
              userAgent: meta.userAgent,
              ipHash: meta.ipHash,
              afterJson: { email: record.email },
            },
          });
        }
      });
      return Response.json({ ok: true, purpose: "PASSWORD_RESET", email: record.email });
    }

    // INVITE flow
    const existingUser = await prisma.user.findUnique({
      where: { email: record.email.toLowerCase() },
    });
    const role = (record.role as WorkspaceRole | null) ?? WorkspaceRole.MEMBER;

    await prisma.$transaction(async (tx) => {
      const user = existingUser
        ? existingUser
        : await tx.user.create({
            data: {
              email: record.email.toLowerCase(),
              displayName:
                input.displayName?.trim() ||
                record.email.split("@")[0] ||
                "Member",
              passwordHash,
            },
          });

      if (record.workspaceId) {
        const existingMember = await tx.membership.findUnique({
          where: {
            workspaceId_userId: {
              workspaceId: record.workspaceId,
              userId: user.id,
            },
          },
        });
        if (!existingMember) {
          await tx.membership.create({
            data: {
              workspaceId: record.workspaceId,
              userId: user.id,
              role,
            },
          });
        }
        await tx.auditEvent.create({
          data: {
            workspaceId: record.workspaceId,
            actorType: "USER",
            actorId: user.id,
            requestId,
            action: "INVITE_REDEEMED",
            userAgent: meta.userAgent,
            ipHash: meta.ipHash,
            afterJson: { email: record.email, role },
          },
        });
      }

      await tx.authToken.update({
        where: { id: record.id },
        data: { usedAt: new Date(), userId: user.id },
      });
    });

    return Response.json({ ok: true, purpose: "INVITE", email: record.email });
  });
}
