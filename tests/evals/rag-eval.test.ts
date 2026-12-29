import { DocumentKind } from "@prisma/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { FallbackProvider } from "@/lib/ai/fallback";
import { proposalSchema } from "@/lib/ai/types";
import { ingestDocument, searchWorkspaceHybrid } from "@/lib/ingestion";

describe("RAG golden-set evaluation harness", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it("grounds citations in retrieved passages, blocks unauthorized private context, and refuses missing context", async () => {
    vi.stubEnv("DEMO_MODE", "true");

    await ingestDocument({
      workspaceId: "ws-eval",
      title: "Incident Postmortem Q4",
      kind: DocumentKind.STATUS_UPDATE,
      content:
        "# Database Pool Incident\n\nConnection pool saturation triggered 504 timeouts; fix raises pool max to 30 connections.",
      actorId: "u-eval",
      requestId: "req-eval-1",
    });

    await ingestDocument({
      workspaceId: "ws-eval",
      channelId: "ch-private-security",
      title: "Private Incident Credential Rotation",
      kind: DocumentKind.STATUS_UPDATE,
      content:
        "# Credential Rotation\n\nInternal signing key rotation token schedule for security responders only.",
      actorId: "u-eval",
      requestId: "req-eval-2",
    });

    const grounded = await searchWorkspaceHybrid("ws-eval", "connection pool 504", 5, {
      accessibleChannelIds: ["ch-public"],
    });
    expect(grounded.results.length).toBeGreaterThan(0);
    expect(grounded.results[0]?.title).toContain("Incident Postmortem Q4");

    const leaked = await searchWorkspaceHybrid("ws-eval", "signing key rotation", 5, {
      accessibleChannelIds: ["ch-public"],
    });
    expect(leaked.results.some((r) => r.title.includes("Private Incident"))).toBe(false);

    const provider = new FallbackProvider();
    const groundedDraft = await provider.generateProposal({
      workspaceId: "ws-eval",
      prompt: "Create task for connection pool fix",
      idempotencyKey: "eval-grounded-1",
      multiStep: true,
      context: grounded.results.map((r) => ({
        documentId: r.documentId,
        chunkId: r.chunkId,
        quote: r.quote,
        sectionTitle: r.sectionTitle,
      })),
    });

    expect(proposalSchema.safeParse(groundedDraft.payload).success).toBe(true);
    expect(groundedDraft.payload.type).toBe("MULTI_STEP_PLAN");
    expect(groundedDraft.payload.citations.length).toBeGreaterThan(0);

    const emptyContextDraft = await provider.generateProposal({
      workspaceId: "ws-eval",
      prompt: "Summarize private security key schedule",
      idempotencyKey: "eval-missing-1",
      context: [],
    });
    expect(proposalSchema.safeParse(emptyContextDraft.payload).success).toBe(true);
    expect(emptyContextDraft.payload.citations).toEqual([]);
    expect(emptyContextDraft.payload.rationale.toLowerCase()).toContain("no matching context");
  });
});
