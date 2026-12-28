import { createHash } from "node:crypto";

export function extractAuditRequestMeta(request?: Request): {
  userAgent: string | null;
  ipHash: string | null;
} {
  if (!request) return { userAgent: null, ipHash: null };
  const rawUa = request.headers.get("user-agent")?.trim();
  const userAgent = rawUa ? rawUa.slice(0, 240) : null;

  const rawIp =
    request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
    request.headers.get("x-real-ip")?.trim() ||
    "";
  const ipHash = rawIp
    ? createHash("sha256")
        .update(`meridian-audit:${rawIp}`)
        .digest("hex")
        .slice(0, 16)
    : null;
  return { userAgent, ipHash };
}
