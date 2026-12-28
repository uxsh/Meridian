import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { cookies } from "next/headers";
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
    if (host?.endsWith(".run.app")) return true;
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

export function signSession(userId: string, now = Date.now()): string {
  const payload: SessionPayload = {
    userId,
    expiresAt: now + SESSION_TTL_SECONDS * 1000,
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
    return { userId: payload.userId, expiresAt: payload.expiresAt };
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

export async function setSessionCookie(userId: string, request?: Request): Promise<void> {
  const cookieStore = await cookies();
  cookieStore.set(COOKIE_NAME, signSession(userId), {
    ...sessionCookieOptions(request),
    maxAge: SESSION_TTL_SECONDS,
  });
}

export async function clearSessionCookie(request?: Request): Promise<void> {
  const cookieStore = await cookies();
  cookieStore.set(COOKIE_NAME, "", {
    ...sessionCookieOptions(request),
    maxAge: 0,
  });
}

export async function currentUser() {
  const cookieStore = await cookies();
  const token = cookieStore.get(COOKIE_NAME)?.value;
  if (!token) return null;
  const session = verifySession(token);
  if (!session) return null;
  return prisma.user.findUnique({
    where: { id: session.userId },
    select: { id: true, email: true, displayName: true },
  });
}

export async function requireUser() {
  const user = await currentUser();
  if (!user) throw new HttpError(401, "Authentication required");
  return user;
}
