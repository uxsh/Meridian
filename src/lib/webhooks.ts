import { createHmac, randomBytes } from "node:crypto";
import { lookup as dnsLookup } from "node:dns/promises";
import * as http from "node:http";
import * as https from "node:https";
import { isIP, type LookupFunction } from "node:net";
import * as tls from "node:tls";
import { decryptSecret, encryptSecret } from "@/lib/crypto";
import { prisma } from "@/lib/prisma";
import { enqueue } from "@/lib/queue";

const SECRET_ROTATION_GRACE_MS = 24 * 60 * 60 * 1000;
const DELIVERY_TIMEOUT_MS = 5_000;

const BLOCKED_HOSTNAMES = new Set(["localhost", "localhost.localdomain"]);

export type DnsLookupEntry = {
  address: string;
  family: 4 | 6;
};

export type DnsLookupFn = (hostname: string) => Promise<DnsLookupEntry[]>;

function normalizeIpLiteral(raw: string): string {
  const trimmed = raw.trim().replace(/^\[|\]$/g, "");
  const zoneIdx = trimmed.indexOf("%");
  return zoneIdx === -1 ? trimmed : trimmed.slice(0, zoneIdx);
}

function parseIpv4Octets(ip: string): [number, number, number, number] | null {
  const parts = ip.split(".");
  if (parts.length !== 4) return null;
  const nums = parts.map((p) => (/^\d{1,3}$/.test(p) ? Number(p) : -1));
  if (nums.some((n) => n < 0 || n > 255)) return null;
  return nums as [number, number, number, number];
}

function isDisallowedIpv4(octets: [number, number, number, number]): boolean {
  const [a, b] = octets;
  if (a === 0) return true; // 0.0.0.0/8 "this host"
  if (a === 10) return true; // 10.0.0.0/8 RFC1918
  if (a === 100 && b >= 64 && b <= 127) return true; // 100.64.0.0/10 CGNAT
  if (a === 127) return true; // 127.0.0.0/8 loopback
  if (a === 169 && b === 254) return true; // 169.254.0.0/16 link-local & cloud metadata
  if (a === 172 && b >= 16 && b <= 31) return true; // 172.16.0.0/12 RFC1918
  if (a === 192 && b === 0 && octets[2] === 0) return true; // 192.0.0.0/24 IETF protocol assignments
  if (a === 192 && b === 168) return true; // 192.168.0.0/16 RFC1918
  if (a === 198 && (b === 18 || b === 19)) return true; // 198.18.0.0/15 benchmarking
  if (a >= 224) return true; // multicast + reserved
  return false;
}

function extractMappedIpv4FromIpv6(ip: string): [number, number, number, number] | null {
  const lower = ip.toLowerCase();
  if (!lower.startsWith("::ffff:")) return null;
  const tail = lower.slice("::ffff:".length);
  const dotted = parseIpv4Octets(tail);
  if (dotted) return dotted;
  const hexPair = tail.match(/^([0-9a-f]{1,4}):([0-9a-f]{1,4})$/);
  if (hexPair) {
    const hi = Number.parseInt(hexPair[1]!, 16);
    const lo = Number.parseInt(hexPair[2]!, 16);
    return [(hi >> 8) & 0xff, hi & 0xff, (lo >> 8) & 0xff, lo & 0xff];
  }
  return null;
}

export function isDisallowedIpAddress(rawIp: string): boolean {
  const ip = normalizeIpLiteral(rawIp);
  const version = isIP(ip);
  if (version === 4) {
    const octets = parseIpv4Octets(ip);
    return !octets || isDisallowedIpv4(octets);
  }
  if (version === 6) {
    const lower = ip.toLowerCase();
    if (lower === "::" || lower === "::1") return true;
    const mapped = extractMappedIpv4FromIpv6(lower);
    if (mapped) return isDisallowedIpv4(mapped);
    const firstHextet = Number.parseInt(lower.split(":")[0] || "0", 16);
    if (Number.isNaN(firstHextet)) return true;
    // fc00::/7 (ULA) -> fc00..fdff
    if ((firstHextet & 0xfe00) === 0xfc00) return true;
    // fe80::/10 (link-local)
    if ((firstHextet & 0xffc0) === 0xfe80) return true;
    // ff00::/8 (multicast)
    if ((firstHextet & 0xff00) === 0xff00) return true;
    return false;
  }
  return true;
}

export function validateWebhookUrl(
  rawUrl: string,
): { ok: true; url: string } | { ok: false; error: string } {
  try {
    const parsed = new URL(rawUrl.trim());
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
      return { ok: false, error: "Webhook URL must use https:// or http://" };
    }
    if (parsed.username || parsed.password) {
      return { ok: false, error: "Webhook URL cannot contain embedded credentials" };
    }
    const host = normalizeIpLiteral(parsed.hostname).toLowerCase();
    if (
      !host ||
      BLOCKED_HOSTNAMES.has(host) ||
      host.endsWith(".local") ||
      host.endsWith(".internal")
    ) {
      return {
        ok: false,
        error: "Webhook URL cannot target loopback or private network addresses",
      };
    }
    if (isIP(host) && isDisallowedIpAddress(host)) {
      return {
        ok: false,
        error: "Webhook URL cannot target loopback or private network addresses",
      };
    }
    return { ok: true, url: parsed.toString() };
  } catch {
    return { ok: false, error: "Invalid webhook URL" };
  }
}

async function defaultDnsLookup(hostname: string): Promise<DnsLookupEntry[]> {
  const results = await dnsLookup(hostname, { all: true, verbatim: true });
  return results.map((entry) => ({
    address: entry.address,
    family: entry.family === 6 ? 6 : 4,
  }));
}

/**
 * Resolves the target hostname and validates EVERY resolved IP against SSRF rules
 * before returning a pinned IP entry to prevent DNS rebinding.
 */
export async function resolveAndValidateWebhookHost(
  rawUrl: string,
  lookupFn: DnsLookupFn = defaultDnsLookup,
): Promise<{
  parsedUrl: URL;
  pinnedIp: DnsLookupEntry;
}> {
  const check = validateWebhookUrl(rawUrl);
  if (!check.ok) {
    throw new Error(check.error);
  }
  const parsedUrl = new URL(check.url);
  const host = normalizeIpLiteral(parsedUrl.hostname);
  const literalVersion = isIP(host);
  if (literalVersion === 4 || literalVersion === 6) {
    if (isDisallowedIpAddress(host)) {
      throw new Error("Blocked private or loopback IP address");
    }
    return {
      parsedUrl,
      pinnedIp: { address: host, family: literalVersion },
    };
  }

  const records = await lookupFn(host);
  if (!records || records.length === 0) {
    throw new Error(`DNS resolution returned no addresses for ${host}`);
  }
  for (const rec of records) {
    if (isDisallowedIpAddress(rec.address)) {
      throw new Error(
        `DNS resolution for ${host} resolved to disallowed IP ${rec.address}`,
      );
    }
  }
  return {
    parsedUrl,
    pinnedIp: records[0]!,
  };
}

export function deliverWebhookPinned(input: {
  url: URL;
  pinnedIp: DnsLookupEntry;
  body: string;
  headers: Record<string, string>;
  timeoutMs?: number;
}): Promise<{ status: number; responseText: string }> {
  const timeoutMs = input.timeoutMs ?? DELIVERY_TIMEOUT_MS;
  const isHttps = input.url.protocol === "https:";
  const port = input.url.port
    ? Number(input.url.port)
    : isHttps
      ? 443
      : 80;
  const path = `${input.url.pathname}${input.url.search}`;
  const originalHostname = normalizeIpLiteral(input.url.hostname);

  return new Promise((resolve, reject) => {
    const pinnedLookup: LookupFunction = (_hostname, options, callback) => {
      if (typeof options === "function") {
        (options as (err: NodeJS.ErrnoException | null, address: string, family: number) => void)(
          null,
          input.pinnedIp.address,
          input.pinnedIp.family,
        );
        return;
      }
      if (options?.all) {
        callback(null, [
          {
            address: input.pinnedIp.address,
            family: input.pinnedIp.family,
          },
        ] as unknown as string, input.pinnedIp.family);
        return;
      }
      callback(null, input.pinnedIp.address, input.pinnedIp.family);
    };

    const reqOptions: https.RequestOptions = {
      protocol: input.url.protocol,
      hostname: originalHostname,
      port,
      path,
      method: "POST",
      headers: {
        ...input.headers,
        host: input.url.host,
        "content-length": String(Buffer.byteLength(input.body, "utf8")),
      },
      lookup: pinnedLookup,
      ...(isHttps
        ? {
            servername: originalHostname,
            checkServerIdentity: (host, cert) =>
              tls.checkServerIdentity(originalHostname || host, cert),
          }
        : {}),
    };

    const transport = isHttps ? https : http;
    const req = transport.request(reqOptions, (res) => {
      const status = res.statusCode ?? 0;
      if (status >= 300 && status < 400) {
        res.resume();
        reject(new Error(`Redirect responses (${status}) are blocked for webhooks`));
        return;
      }
      const chunks: Buffer[] = [];
      res.on("data", (chunk: Buffer) => {
        if (chunks.reduce((acc, b) => acc + b.length, 0) < 4096) {
          chunks.push(chunk);
        }
      });
      res.on("end", () => {
        resolve({
          status,
          responseText: Buffer.concat(chunks).toString("utf8").slice(0, 1024),
        });
      });
    });

    req.setTimeout(timeoutMs, () => {
      req.destroy(new Error(`Webhook request timed out after ${timeoutMs}ms`));
    });
    req.on("error", reject);
    req.write(input.body, "utf8");
    req.end();
  });
}

export function generateWebhookSecret(): string {
  return `whsec_${randomBytes(24).toString("hex")}`;
}

export function signWebhookPayload(
  secret: string,
  timestampSec: number,
  body: string,
): string {
  const mac = createHmac("sha256", secret)
    .update(`${timestampSec}.${body}`)
    .digest("hex");
  return `t=${timestampSec},v1=${mac}`;
}

export function computeWebhookBackoffMs(attempt: number): number {
  const base = Math.min(60_000, 1_500 * 2 ** Math.max(0, attempt - 1));
  const jitter = Math.floor(Math.random() * 500);
  return base + jitter;
}

export const WEBHOOK_EVENTS = [
  "MESSAGE_CREATED",
  "PROPOSAL_CREATED",
  "PROPOSAL_DECIDED",
  "TASK_CREATED",
  "CHANNEL_UPDATED",
] as const;

export async function rotateWebhookSecret(
  workspaceId: string,
  webhookId: string,
): Promise<{ signingSecret: string }> {
  const hook = await prisma.outgoingWebhook.findFirst({
    where: { id: webhookId, workspaceId },
  });
  if (!hook) {
    throw new Error("Webhook not found");
  }
  const nextSecret = generateWebhookSecret();
  const encrypted = encryptSecret(nextSecret);

  await prisma.outgoingWebhook.update({
    where: { id: hook.id },
    data: {
      previousSecretEnc: hook.secretEnc,
      previousSecretIv: hook.secretIv,
      previousSecretAuthTag: hook.secretAuthTag,
      previousKeyVersion: hook.keyVersion,
      secretRotatedAt: new Date(),
      secretEnc: encrypted.encryptedApiKey,
      secretIv: encrypted.iv,
      secretAuthTag: encrypted.authTag,
      keyVersion: encrypted.keyVersion,
    },
  });

  return { signingSecret: nextSecret };
}

export async function executeWebhookDelivery(
  deliveryId: string,
  requestId: string,
  options?: {
    lookupFn?: DnsLookupFn;
    deliverFn?: typeof deliverWebhookPinned;
  },
): Promise<{
  status: "DELIVERED" | "FAILED" | "DEAD";
  httpStatus: number | null;
  errorMessage: string | null;
}> {
  const delivery = await prisma.webhookDelivery.findUnique({
    where: { id: deliveryId },
    include: { webhook: true },
  });
  if (!delivery || !delivery.webhook) {
    return { status: "DEAD", httpStatus: null, errorMessage: "Webhook delivery missing" };
  }
  const hook = delivery.webhook;
  const nextAttempt = delivery.attempt + 1;
  const maxAttempts = delivery.maxAttempts || 5;

  let secret = "";
  let previousSecret: string | null = null;
  try {
    secret = decryptSecret({
      encryptedApiKey: hook.secretEnc,
      iv: hook.secretIv,
      authTag: hook.secretAuthTag,
      keyVersion: hook.keyVersion,
    });
    if (
      hook.previousSecretEnc &&
      hook.previousSecretIv &&
      hook.previousSecretAuthTag &&
      hook.secretRotatedAt &&
      Date.now() - hook.secretRotatedAt.getTime() <= SECRET_ROTATION_GRACE_MS
    ) {
      previousSecret = decryptSecret({
        encryptedApiKey: hook.previousSecretEnc,
        iv: hook.previousSecretIv,
        authTag: hook.previousSecretAuthTag,
        keyVersion: hook.previousKeyVersion ?? 1,
      });
    }
  } catch {
    await prisma.webhookDelivery.update({
      where: { id: delivery.id },
      data: {
        attempt: nextAttempt,
        status: "DEAD",
        errorMessage: "Failed to decrypt webhook signing secret",
        deadLetteredAt: new Date(),
      },
    });
    return {
      status: "DEAD",
      httpStatus: null,
      errorMessage: "Failed to decrypt webhook signing secret",
    };
  }

  let resolved: { parsedUrl: URL; pinnedIp: DnsLookupEntry };
  try {
    resolved = await resolveAndValidateWebhookHost(hook.url, options?.lookupFn);
  } catch (err) {
    const errorMessage = err instanceof Error ? err.message : "Blocked webhook URL";
    await prisma.webhookDelivery.update({
      where: { id: delivery.id },
      data: {
        attempt: nextAttempt,
        status: "DEAD",
        errorMessage,
        deadLetteredAt: new Date(),
      },
    });
    return { status: "DEAD", httpStatus: null, errorMessage };
  }

  const timestampSec = Math.floor(Date.now() / 1000);
  const body = JSON.stringify({
    deliveryId: delivery.id,
    event: delivery.eventName,
    workspaceId: delivery.workspaceId,
    timestamp: new Date(timestampSec * 1000).toISOString(),
    data: delivery.payload,
  });

  const headers: Record<string, string> = {
    "content-type": "application/json",
    "x-meridian-event": delivery.eventName,
    "x-meridian-delivery": delivery.id,
    "x-meridian-signature": signWebhookPayload(secret, timestampSec, body),
  };
  if (previousSecret) {
    headers["x-meridian-signature-previous"] = signWebhookPayload(
      previousSecret,
      timestampSec,
      body,
    );
  }

  const deliverFn = options?.deliverFn ?? deliverWebhookPinned;
  let httpStatus: number | null = null;
  let errorMessage: string | null = null;

  try {
    const result = await deliverFn({
      url: resolved.parsedUrl,
      pinnedIp: resolved.pinnedIp,
      body,
      headers,
    });
    httpStatus = result.status;
    if (result.status >= 200 && result.status < 300) {
      await prisma.$transaction([
        prisma.webhookDelivery.update({
          where: { id: delivery.id },
          data: {
            attempt: nextAttempt,
            status: "DELIVERED",
            httpStatus,
            errorMessage: null,
            deliveredAt: new Date(),
            nextRetryAt: null,
          },
        }),
        prisma.outgoingWebhook.update({
          where: { id: hook.id },
          data: { lastStatus: httpStatus, lastTriggeredAt: new Date() },
        }),
      ]);
      return { status: "DELIVERED", httpStatus, errorMessage: null };
    }
    errorMessage = `Endpoint returned HTTP ${result.status}`;
  } catch (err) {
    errorMessage = err instanceof Error ? err.message : "Webhook delivery failed";
  }

  const dead = nextAttempt >= maxAttempts;
  const nextRetryAt = dead
    ? null
    : new Date(Date.now() + computeWebhookBackoffMs(nextAttempt));

  await prisma.$transaction([
    prisma.webhookDelivery.update({
      where: { id: delivery.id },
      data: {
        attempt: nextAttempt,
        status: dead ? "DEAD" : "FAILED",
        httpStatus,
        errorMessage,
        nextRetryAt,
        deadLetteredAt: dead ? new Date() : null,
      },
    }),
    prisma.outgoingWebhook.update({
      where: { id: hook.id },
      data: { lastStatus: httpStatus, lastTriggeredAt: new Date() },
    }),
  ]);

  if (dead) {
    await prisma.auditEvent
      .create({
        data: {
          workspaceId: delivery.workspaceId,
          actorType: "SYSTEM",
          requestId,
          action: "WEBHOOK_DEAD_LETTERED",
          afterJson: {
            deliveryId: delivery.id,
            webhookId: hook.id,
            eventName: delivery.eventName,
            httpStatus,
            errorMessage,
          },
        },
      })
      .catch(() => {});
  }

  return {
    status: dead ? "DEAD" : "FAILED",
    httpStatus,
    errorMessage,
  };
}

export async function dispatchWorkspaceWebhooks(
  workspaceId: string,
  eventName: string,
  payload: Record<string, unknown>,
  requestId = "webhook",
): Promise<void> {
  try {
    const hooks = await prisma.outgoingWebhook.findMany({
      where: { workspaceId, isActive: true },
    });
    const matched = hooks.filter(
      (hook) => hook.events.includes("*") || hook.events.includes(eventName),
    );
    if (matched.length === 0) return;

    await Promise.allSettled(
      matched.map(async (hook) => {
        const delivery = await prisma.webhookDelivery.create({
          data: {
            workspaceId,
            webhookId: hook.id,
            eventName,
            payload: payload as never,
            status: "PENDING",
            attempt: 0,
            maxAttempts: 5,
          },
        });
        await enqueue({
          workspaceId,
          jobType: "DELIVER_WEBHOOK",
          payload: { deliveryId: delivery.id },
          requestId,
          jobId: `webhook:${delivery.id}`,
        });
      }),
    );
  } catch {
    // Webhooks must never block primary workspace writes.
  }
}
