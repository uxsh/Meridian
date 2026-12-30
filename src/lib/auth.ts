import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { cookies } from "next/headers";
import { extractAuditRequestMeta } from "@/lib/audit";
import { isDemoMode } from "@/lib/demo-mode";
import { HttpError } from "@/lib/errors";
import { prisma } from "@/lib/prisma";

const COOKIE_NAME = "meridian_session";
const SESSION_TTL_SECONDS = 60 * 60 * 24 * 7;

const globalForAuth = globalThis as typeof globalThis & {
  meridianDemoSessionSecret?: string;
};

type SessionPayload = {
  userId: string;
  expiresAt: number;
  sid?: string;
  ver?: number;
};

function secret(): string {
  const value = process.env.SESSION_SECRET;
  if (value && value.length >= 32) {
    return value;
  }
  if (isDemoMode()) {
    if (!globalForAuth.meridianDemoSessionSecret) {
      globalForAuth.meridianDemoSessionSecret = randomBytes(32).toString("hex");
    }
    return globalForAuth.meridianDemoSessionSecret;
  }
  throw new Error("SESSION_SECRET must contain at least 32 characters");
}

function shouldUseSecureCookie(request?: Request): boolean {
  const override = process.env.COOKIE_SECURE?.trim().toLowerCase();
  if (override === "true") return true;
  if (override === "false") return false;
  if (request) {
    const forwardedProto = request.headers
      .get("x-forwarded-proto")
      ?.split(",")[0]
      ?.trim()
      .toLowerCase();
    if (forwardedProto === "https") return true;
    const origin = request.headers.get("origin");
    if (origin?.toLowerCase().startsWith("https://")) return true;
    const referer = request.headers.get("referer");
    if (referer?.toLowerCase().startsWith("https://")) return true;
    const host = request.headers.get("host")?.toLowerCase();
    if (host?.endsWith(".run.app") || host?.endsWith(".vercel.app")) return true;
    if (forwardedProto) return false;
    try {
      return new URL(request.url).protocol === "https:";
    } catch {
      // Fall through to NODE_ENV check.
    }
  }
  return process.env.NODE_ENV === "production";
}

function signature(value: string): string {
  return createHmac("sha256", secret()).update(value).digest("base64url");
}

export function hashToken(raw: string): string {
  return createHash("sha256").update(raw).digest("hex");
}

export function signSession(
  userId: string,
  now = Date.now(),
  extra?: { sid?: string; ver?: number },
): string {
  const payload: SessionPayload = {
    userId,
    expiresAt: now + SESSION_TTL_SECONDS * 1000,
    ...(extra?.sid ? { sid: extra.sid } : {}),
    ...(extra?.ver !== undefined ? { ver: extra.ver } : {}),
  };
  const encoded = Buffer.from(JSON.stringify(payload)).toString("base64url");
  return `${encoded}.${signature(encoded)}`;
}

export function verifySession(token: string, now = Date.now()): SessionPayload | null {
  const [encoded, suppliedSignature, extra] = token.split(".");
  if (!encoded || !suppliedSignature || extra) return null;
  const expected = Buffer.from(signature(encoded));
  const actual = Buffer.from(suppliedSignature);
  if (actual.length !== expected.length || !timingSafeEqual(actual, expected)) {
    return null;
  }
  try {
    const payload: unknown = JSON.parse(
      Buffer.from(encoded, "base64url").toString("utf8"),
    );
    if (
      typeof payload !== "object" ||
      payload === null ||
      !("userId" in payload) ||
      typeof payload.userId !== "string" ||
      !("expiresAt" in payload) ||
      typeof payload.expiresAt !== "number" ||
      payload.expiresAt <= now
    ) {
      return null;
    }
    const obj = payload as Record<string, unknown>;
    return {
      userId: obj.userId as string,
      expiresAt: obj.expiresAt as number,
      sid: typeof obj.sid === "string" ? obj.sid : undefined,
      ver: typeof obj.ver === "number" ? obj.ver : undefined,
    };
  } catch {
    return null;
  }
}

function sessionCookieOptions(request?: Request) {
  const secure = shouldUseSecureCookie(request);
  const useCrossSiteIframeCookie =
    secure &&
    (isDemoMode() ||
      request?.headers.get("sec-fetch-site") === "cross-site" ||
      request?.headers.get("sec-fetch-dest") === "iframe");

  return {
    httpOnly: true,
    sameSite: (useCrossSiteIframeCookie ? "none" : "lax") as "none" | "lax",
    secure,
    ...(useCrossSiteIframeCookie ? { partitioned: true } : {}),
    path: "/",
  };
}

export async function setSessionCookie(
  userId: string,
  request?: Request,
  workspaceId?: string | null,
): Promise<string | undefined> {
  const meta = extractAuditRequestMeta(request);
  const userRecord = await prisma.user.findUnique({
    where: { id: userId },
    select: { sessionVersion: true },
  });
  let sessionId: string | undefined;
  try {
    const sessionRow = await prisma.userSession.create({
      data: {
        userId,
        workspaceId: workspaceId ?? null,
        userAgent: meta.userAgent,
        ipHash: meta.ipHash,
        expiresAt: new Date(Date.now() + SESSION_TTL_SECONDS * 1000),
      },
    });
    sessionId = sessionRow.id;
  } catch {
    // Allow login even if session table is unavailable during partial migration.
  }

  const cookieStore = await cookies();
  cookieStore.set(
    COOKIE_NAME,
    signSession(userId, Date.now(), {
      sid: sessionId,
      ver: userRecord?.sessionVersion ?? 1,
    }),
    {
      ...sessionCookieOptions(request),
      maxAge: SESSION_TTL_SECONDS,
    },
  );
  return sessionId;
}

export async function clearSessionCookie(request?: Request): Promise<void> {
  const cookieStore = await cookies();
  const existing = cookieStore.get(COOKIE_NAME)?.value;
  if (existing) {
    const parsed = verifySession(existing);
    if (parsed?.sid) {
      await prisma.userSession
        .updateMany({
          where: { id: parsed.sid, revokedAt: null },
          data: { revokedAt: new Date() },
        })
        .catch(() => {});
    }
  }
  cookieStore.set(COOKIE_NAME, "", {
    ...sessionCookieOptions(request),
    maxAge: 0,
  });
}

export async function currentSessionId(): Promise<string | null> {
  const cookieStore = await cookies();
  const token = cookieStore.get(COOKIE_NAME)?.value;
  if (!token) return null;
  return verifySession(token)?.sid ?? null;
}

export async function authenticateSessionToken(token: string) {
  if (!token) return null;
  const session = verifySession(token);
  if (!session) return null;

  if (session.sid) {
    const row = await prisma.userSession.findUnique({
      where: { id: session.sid },
      select: { revokedAt: true, expiresAt: true },
    });
    if (!row || row.revokedAt || row.expiresAt.getTime() <= Date.now()) {
      return null;
    }
  }

  const user = await prisma.user.findUnique({
    where: { id: session.userId },
    select: {
      id: true,
      email: true,
      displayName: true,
      sessionVersion: true,
      totpEnabled: true,
    },
  });
  if (!user) return null;
  if (
    session.ver !== undefined &&
    user.sessionVersion !== undefined &&
    session.ver !== user.sessionVersion
  ) {
    return null;
  }
  return {
    id: user.id,
    email: user.email,
    displayName: user.displayName,
    totpEnabled: Boolean(user.totpEnabled),
  };
}

export async function currentUser() {
  const cookieStore = await cookies();
  const token = cookieStore.get(COOKIE_NAME)?.value;
  if (!token) return null;
  return authenticateSessionToken(token);
}

export async function requireUser() {
  const user = await currentUser();
  if (!user) throw new HttpError(401, "Authentication required");
  return user;
}

/**
 * Verifies a scoped Bearer bot token (`mrd_bot_...`) for internal automation scripts.
 */
export async function verifyBotTokenFromRequest(
  request: Request,
  workspaceId: string,
  requiredScope: string,
): Promise<{ id: string; name: string; scopes: string[]; createdById: string } | null> {
  const auth = request.headers.get("authorization");
  if (!auth?.toLowerCase().startsWith("bearer ")) return null;
  const rawToken = auth.slice(7).trim();
  if (!rawToken.startsWith("mrd_bot_")) return null;
  const tokenHash = hashToken(rawToken);
  const token = await prisma.botToken.findUnique({
    where: { tokenHash },
  });
  if (!token || token.workspaceId !== workspaceId || token.revokedAt) return null;
  if (!token.scopes.includes("*") && !token.scopes.includes(requiredScope)) return null;
  await prisma.botToken
    .update({ where: { id: token.id }, data: { lastUsedAt: new Date() } })
    .catch(() => {});
  return {
    id: token.id,
    name: token.name,
    scopes: token.scopes,
    createdById: token.createdById,
  };
}
