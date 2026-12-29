import { apiHandler } from "@/lib/api";
import { requireUser } from "@/lib/auth";
import { decryptSecret, encryptSecret } from "@/lib/crypto";
import { HttpError } from "@/lib/errors";
import { prisma } from "@/lib/prisma";
import { buildOtpAuthUri, generateTotpSecret, verifyTotpCode } from "@/lib/totp";
import { totpVerifySchema } from "@/lib/validation";

export async function GET(request: Request) {
  return apiHandler(request, async () => {
    const user = await requireUser();
    const record = await prisma.user.findUnique({
      where: { id: user.id },
      select: { totpEnabled: true },
    });
    return Response.json({ enabled: Boolean(record?.totpEnabled) });
  });
}

export async function POST(request: Request) {
  return apiHandler(request, async () => {
    const user = await requireUser();
    const secret = generateTotpSecret();
    const encrypted = encryptSecret(secret);

    await prisma.user.update({
      where: { id: user.id },
      data: {
        totpEnabled: false,
        totpSecretEnc: encrypted.encryptedApiKey,
        totpIv: encrypted.iv,
        totpAuthTag: encrypted.authTag,
        totpKeyVersion: encrypted.keyVersion,
      },
    });

    const otpauthUri = buildOtpAuthUri({
      secret,
      email: user.email,
      issuer: "Meridian",
    });
    return Response.json({ secret, otpauthUri });
  });
}

export async function PUT(request: Request) {
  return apiHandler(request, async () => {
    const user = await requireUser();
    const body: unknown = await request.json();
    const input = totpVerifySchema.parse(body);

    const record = await prisma.user.findUnique({
      where: { id: user.id },
      select: { totpSecretEnc: true, totpIv: true, totpAuthTag: true, totpKeyVersion: true },
    });
    if (!record?.totpSecretEnc || !record.totpIv || !record.totpAuthTag) {
      throw new HttpError(400, "Start 2FA setup first before verifying a code.");
    }

    const secret = decryptSecret({
      encryptedApiKey: record.totpSecretEnc,
      iv: record.totpIv,
      authTag: record.totpAuthTag,
      keyVersion: record.totpKeyVersion,
    });
    if (!verifyTotpCode(secret, input.code)) {
      throw new HttpError(400, "Invalid 6-digit code. Check your authenticator app clock.");
    }

    await prisma.user.update({
      where: { id: user.id },
      data: { totpEnabled: true },
    });
    return Response.json({ enabled: true });
  });
}

export async function DELETE(request: Request) {
  return apiHandler(request, async () => {
    const user = await requireUser();
    const body: unknown = await request.json();
    const input = totpVerifySchema.parse(body);

    const record = await prisma.user.findUnique({
      where: { id: user.id },
      select: { totpEnabled: true, totpSecretEnc: true, totpIv: true, totpAuthTag: true, totpKeyVersion: true },
    });
    if (!record?.totpEnabled || !record.totpSecretEnc || !record.totpIv || !record.totpAuthTag) {
      throw new HttpError(400, "Two-factor authentication is not currently enabled.");
    }

    const secret = decryptSecret({
      encryptedApiKey: record.totpSecretEnc,
      iv: record.totpIv,
      authTag: record.totpAuthTag,
      keyVersion: record.totpKeyVersion,
    });
    if (!verifyTotpCode(secret, input.code)) {
      throw new HttpError(400, "Invalid 6-digit code.");
    }

    await prisma.user.update({
      where: { id: user.id },
      data: {
        totpEnabled: false,
        totpSecretEnc: null,
        totpIv: null,
        totpAuthTag: null,
        totpKeyVersion: 1,
      },
    });
    return Response.json({ enabled: false });
  });
}
