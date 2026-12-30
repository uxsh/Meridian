import { compare } from "bcryptjs";
import { apiHandler } from "@/lib/api";
import { extractAuditRequestMeta } from "@/lib/audit";
import { setSessionCookie } from "@/lib/auth";
import { decryptSecret } from "@/lib/crypto";
import { HttpError } from "@/lib/errors";
import { prisma } from "@/lib/prisma";
import { verifyTotpCode } from "@/lib/totp";
import { loginSchema } from "@/lib/validation";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  return apiHandler(request, async (requestId) => {
    const body: unknown = await request.json();
    const input = loginSchema.parse(body);
    const totpCode =
      typeof body === "object" &&
      body !== null &&
      "totpCode" in body &&
      typeof (body as { totpCode?: unknown }).totpCode === "string"
        ? (body as { totpCode: string }).totpCode.trim()
        : "";

    const user = await prisma.user.findUnique({
      where: { email: input.email.toLowerCase() },
    });
    if (!user || !(await compare(input.password, user.passwordHash))) {
      throw new HttpError(401, "Email or password is incorrect");
    }

    if (
      user.totpEnabled &&
      user.totpSecretEnc &&
      user.totpIv &&
      user.totpAuthTag
    ) {
      if (!totpCode) {
        return Response.json(
          { requiresTotp: true, email: user.email },
          { status: 200 },
        );
      }
      const secret = decryptSecret({
        encryptedApiKey: user.totpSecretEnc,
        iv: user.totpIv,
        authTag: user.totpAuthTag,
        keyVersion: user.totpKeyVersion,
      });
      if (!verifyTotpCode(secret, totpCode)) {
        throw new HttpError(401, "Invalid authenticator code");
      }
    }

    const membership = await prisma.membership.findFirst({
      where: { userId: user.id },
      include: { workspace: { select: { id: true, slug: true } } },
      orderBy: { workspace: { name: "asc" } },
    });

    await setSessionCookie(user.id, request, membership?.workspace.id);

    if (membership) {
      const meta = extractAuditRequestMeta(request);
      await prisma.auditEvent
        .create({
          data: {
            workspaceId: membership.workspace.id,
            actorType: "USER",
            actorId: user.id,
            requestId,
            action: "LOGIN_SUCCEEDED",
            userAgent: meta.userAgent,
            ipHash: meta.ipHash,
            afterJson: { email: user.email, totpUsed: user.totpEnabled },
          },
        })
        .catch(() => undefined);
    }

    return Response.json({
      user: { id: user.id, email: user.email, displayName: user.displayName },
      workspaceSlug: membership?.workspace.slug ?? null,
    });
  });
}

