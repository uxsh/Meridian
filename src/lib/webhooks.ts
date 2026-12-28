import { createHmac, randomBytes } from "node:crypto";
import { decryptSecret } from "@/lib/crypto";
import { prisma } from "@/lib/prisma";

const PRIVATE_HOST_PATTERNS = [
  /^localhost$/i,
  /\.local$/i,
  /^127\./,
  /^10\./,
  /^169\.254\./,
  /^192\.168\./,
  /^172\.(1[6-9]|2\d|3[01])\./,
  /^0\./,
  /^\[?::1\]?$/,
  /^\[?fc[0-9a-f]{2}:/i,
  /^\[?fd[0-9a-f]{2}:/i,
  /^\[?fe80:/i,
];

export function validateWebhookUrl(rawUrl: string): { ok: true; url: string } | { ok: false; error: string } {
  try {
    const parsed = new URL(rawUrl.trim());
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
      return { ok: false, error: "Webhook URL must use https:// or http://" };
    }
    if (parsed.username || parsed.password) {
      return { ok: false, error: "Webhook URL cannot contain embedded credentials" };
    }
    if (PRIVATE_HOST_PATTERNS.some((re) => re.test(parsed.hostname))) {
      return { ok: false, error: "Webhook URL cannot target loopback or private network addresses" };
    }
    return { ok: true, url: parsed.toString() };
  } catch {
    return { ok: false, error: "Invalid webhook URL" };
  }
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

export const WEBHOOK_EVENTS = [
  "MESSAGE_CREATED",
  "PROPOSAL_CREATED",
  "PROPOSAL_DECIDED",
  "TASK_CREATED",
  "CHANNEL_UPDATED",
] as const;

export async function dispatchWorkspaceWebhooks(
  workspaceId: string,
  eventName: string,
  payload: Record<string, unknown>,
): Promise<void> {
  try {
    const hooks = await prisma.outgoingWebhook.findMany({
      where: { workspaceId, isActive: true },
    });
    const matched = hooks.filter(
      (hook) => hook.events.includes("*") || hook.events.includes(eventName),
    );
    if (matched.length === 0) return;

    const timestampSec = Math.floor(Date.now() / 1000);
    const body = JSON.stringify({
      event: eventName,
      workspaceId,
      timestamp: new Date(timestampSec * 1000).toISOString(),
      data: payload,
    });

    await Promise.allSettled(
      matched.map(async (hook) => {
        const check = validateWebhookUrl(hook.url);
        if (!check.ok) return;
        let secret = "";
        try {
          secret = decryptSecret({
            encryptedApiKey: hook.secretEnc,
            iv: hook.secretIv,
            authTag: hook.secretAuthTag,
          });
        } catch {
          return;
        }
        const signature = signWebhookPayload(secret, timestampSec, body);
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 5_000);
        let status = 0;
        try {
          const res = await fetch(check.url, {
            method: "POST",
            headers: {
              "content-type": "application/json",
              "x-meridian-event": eventName,
              "x-meridian-signature": signature,
            },
            body,
            signal: controller.signal,
          });
          status = res.status;
        } catch {
          status = 0;
        } finally {
          clearTimeout(timer);
        }
        await prisma.outgoingWebhook
          .update({
            where: { id: hook.id },
            data: { lastStatus: status || null, lastTriggeredAt: new Date() },
          })
          .catch(() => {});
      }),
    );
  } catch {
    // Webhooks must never block primary workspace writes.
  }
}
