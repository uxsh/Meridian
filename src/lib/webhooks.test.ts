import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { encryptSecret } from "./crypto";
import { resetSandboxData } from "./demo-mode";
import { prisma } from "./prisma";
import {
  executeWebhookDelivery,
  isDisallowedIpAddress,
  resolveAndValidateWebhookHost,
  rotateWebhookSecret,
  signWebhookPayload,
  validateWebhookUrl,
} from "./webhooks";

describe("Outgoing webhooks: SSRF protection, DNS pinning, HMAC rotation & DLQ", () => {
  beforeEach(() => {
    vi.stubEnv("DEMO_MODE", "true");
    vi.stubEnv(
      "ENCRYPTION_KEY",
      "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef",
    );
    delete process.env.DATABASE_URL;
    resetSandboxData();
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("blocks loopback, RFC1918, cloud metadata, and IPv4-mapped IPv6 addresses", () => {
    expect(isDisallowedIpAddress("127.0.0.1")).toBe(true);
    expect(isDisallowedIpAddress("10.0.0.4")).toBe(true);
    expect(isDisallowedIpAddress("172.16.5.9")).toBe(true);
    expect(isDisallowedIpAddress("192.168.1.10")).toBe(true);
    expect(isDisallowedIpAddress("169.254.169.254")).toBe(true);
    expect(isDisallowedIpAddress("100.64.0.1")).toBe(true);
    expect(isDisallowedIpAddress("::1")).toBe(true);
    expect(isDisallowedIpAddress("fe80::1")).toBe(true);
    expect(isDisallowedIpAddress("fc00::1")).toBe(true);
    expect(isDisallowedIpAddress("::ffff:127.0.0.1")).toBe(true);
    expect(isDisallowedIpAddress("::ffff:7f00:1")).toBe(true);

    expect(isDisallowedIpAddress("93.184.216.34")).toBe(false);
    expect(isDisallowedIpAddress("2606:2800:220:1:248:1893:25c8:1946")).toBe(false);

    expect(validateWebhookUrl("http://localhost:3000/hook").ok).toBe(false);
    expect(validateWebhookUrl("https://169.254.169.254/latest").ok).toBe(false);
    expect(validateWebhookUrl("https://user:pass@example.com/hook").ok).toBe(false);
    expect(validateWebhookUrl("https://hooks.example.com/meridian").ok).toBe(true);
  });

  it("blocks DNS rebinding when a public hostname resolves to a private or loopback IP", async () => {
    await expect(
      resolveAndValidateWebhookHost("https://rebind.attacker.example/hook", async () => [
        { address: "127.0.0.1", family: 4 },
      ]),
    ).rejects.toThrow(/disallowed IP/i);

    await expect(
      resolveAndValidateWebhookHost("https://dualstack.attacker.example/hook", async () => [
        { address: "93.184.216.34", family: 4 },
        { address: "169.254.169.254", family: 4 },
      ]),
    ).rejects.toThrow(/disallowed IP/i);

    const safe = await resolveAndValidateWebhookHost(
      "https://hooks.partner.example/events",
      async () => [{ address: "93.184.216.34", family: 4 }],
    );
    expect(safe.pinnedIp).toEqual({ address: "93.184.216.34", family: 4 });
    expect(safe.parsedUrl.hostname).toBe("hooks.partner.example");
  });

  it("sends dual HMAC signatures during secret rotation grace period and dead-letters after max attempts", async () => {
    const ws = await prisma.workspace.create({
      data: { name: "Ops", slug: "ops-wh" },
    });
    const encrypted = encryptSecret("whsec_original_secret_value");
    const hook = await prisma.outgoingWebhook.create({
      data: {
        workspaceId: ws.id,
        name: "Deploy Hook",
        url: "https://hooks.partner.example/meridian",
        secretEnc: encrypted.encryptedApiKey,
        secretIv: encrypted.iv,
        secretAuthTag: encrypted.authTag,
        keyVersion: encrypted.keyVersion,
        events: ["MESSAGE_CREATED"],
        createdById: "usr_admin",
      },
    });

    const rotated = await rotateWebhookSecret(ws.id, hook.id);
    expect(rotated.signingSecret).toMatch(/^whsec_/);

    const delivery = await prisma.webhookDelivery.create({
      data: {
        workspaceId: ws.id,
        webhookId: hook.id,
        eventName: "MESSAGE_CREATED",
        payload: { messageId: "msg_1" } as never,
        status: "PENDING",
        attempt: 0,
        maxAttempts: 2,
      },
    });

    let capturedHeaders: Record<string, string> = {};
    let capturedBody = "";
    const okOutcome = await executeWebhookDelivery(delivery.id, "req-ok", {
      lookupFn: async () => [{ address: "93.184.216.34", family: 4 }],
      deliverFn: async (opts) => {
        capturedHeaders = opts.headers;
        capturedBody = opts.body;
        expect(opts.pinnedIp).toEqual({ address: "93.184.216.34", family: 4 });
        return { status: 202, responseText: "accepted" };
      },
    });

    expect(okOutcome.status).toBe("DELIVERED");
    expect(capturedHeaders["x-meridian-signature"]).toBeDefined();
    expect(capturedHeaders["x-meridian-signature-previous"]).toBeDefined();
    const sigMatch = capturedHeaders["x-meridian-signature"]?.match(/^t=(\d+),v1=/);
    expect(sigMatch).toBeTruthy();
    const ts = Number(sigMatch![1]);
    expect(capturedHeaders["x-meridian-signature"]).toBe(
      signWebhookPayload(rotated.signingSecret, ts, capturedBody),
    );
    expect(capturedHeaders["x-meridian-signature-previous"]).toBe(
      signWebhookPayload("whsec_original_secret_value", ts, capturedBody),
    );

    // Exhaust retry budget -> transitions FAILED -> DEAD
    const dlqDelivery = await prisma.webhookDelivery.create({
      data: {
        workspaceId: ws.id,
        webhookId: hook.id,
        eventName: "TASK_CREATED",
        payload: { taskId: "tsk_1" } as never,
        status: "PENDING",
        attempt: 0,
        maxAttempts: 2,
      },
    });

    const fail1 = await executeWebhookDelivery(dlqDelivery.id, "req-f1", {
      lookupFn: async () => [{ address: "93.184.216.34", family: 4 }],
      deliverFn: async () => ({ status: 503, responseText: "unavailable" }),
    });
    expect(fail1.status).toBe("FAILED");

    const fail2 = await executeWebhookDelivery(dlqDelivery.id, "req-f2", {
      lookupFn: async () => [{ address: "93.184.216.34", family: 4 }],
      deliverFn: async () => ({ status: 503, responseText: "unavailable" }),
    });
    expect(fail2.status).toBe("DEAD");

    const savedRow = await prisma.webhookDelivery.findUnique({
      where: { id: dlqDelivery.id },
    });
    expect(savedRow?.status).toBe("DEAD");
    expect(savedRow?.deadLetteredAt).toBeTruthy();
  });
});
