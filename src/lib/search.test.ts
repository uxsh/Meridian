import { AiProviderType, DocumentKind } from "@prisma/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  CANONICAL_EMBEDDING_DIM,
  embedTextCanonical,
  inspectEmbeddingCapability,
  l2Normalize768,
} from "@/lib/ai/embeddings";
import { HttpError } from "@/lib/errors";
import {
  chunkDocumentWithMetadata,
  fuseReciprocalRank,
  hashDocumentContent,
  ingestDocument,
  searchWorkspaceHybrid,
  splitDocumentContent,
} from "@/lib/ingestion";

describe("document ingestion, canonical 768-d vectors & hybrid RRF search", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it("deduplicates equivalent normalized text with a SHA-256 digest", () => {
    expect(hashDocumentContent(" launch\r\nbrief ")).toBe(
      hashDocumentContent("launch\nbrief"),
    );
    expect(hashDocumentContent("launch brief")).not.toBe(
      hashDocumentContent("meeting transcript"),
    );
  });

  it("chunks source text and extracts heading hierarchy metadata", () => {
    expect(splitDocumentContent("Opening\n\nClosing", 10)).toEqual([
      "Opening",
      "Closing",
    ]);
    expect(() => splitDocumentContent("  ")).toThrow(HttpError);

    const chunks = chunkDocumentWithMetadata(
      "# Release Plan\n\n## Database Cutover\n\nVerify pgvector extension and HNSW index before deployment.",
      400,
    );
    expect(chunks.length).toBeGreaterThanOrEqual(2);
    expect(chunks[0]?.sectionTitle).toBe("Release Plan");
    expect(chunks[1]?.headingPath).toBe("Release Plan > Database Cutover");
    expect(chunks[1]?.parentChunkId).toBe(chunks[0]?.id);
    expect(chunks[1]?.tokenCount).toBeGreaterThan(0);
  });

  it("enforces strict 768-d unit normalization and refuses mismatched dimensions without truncation/projection", async () => {
    const valid = new Array(CANONICAL_EMBEDDING_DIM).fill(1);
    const normalized = l2Normalize768(valid);
    const norm = Math.sqrt(normalized.reduce((acc, v) => acc + v * v, 0));
    expect(norm).toBeCloseTo(1, 5);

    expect(() => l2Normalize768(new Array(1536).fill(1))).toThrow(/768-d/);

    const anthropicCap = await inspectEmbeddingCapability({
      provider: AiProviderType.ANTHROPIC,
      model: "claude-3-5-sonnet-latest",
    });
    expect(anthropicCap.compatible).toBe(false);
    expect(anthropicCap.compatibility).toBe("lexical_fallback");
    expect(anthropicCap.warning).toContain("lexical");

    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValueOnce(
        Response.json({
          data: [{ embedding: new Array(1536).fill(0.1) }],
        }),
      ),
    );
    const mismatched = await embedTextCanonical("test passage", {
      provider: AiProviderType.OPENAI,
      model: "text-embedding-ada-002",
      apiKey: "sk-test",
    });
    expect(mismatched.ok).toBe(false);
    if (!mismatched.ok) {
      expect(mismatched.compatibility).toBe("lexical_fallback");
      expect(mismatched.actualDimensions).toBe(1536);
      expect(mismatched.warning).toContain("lexical");
    }
  });

  it("combines lexical and semantic lists via Reciprocal Rank Fusion", () => {
    const hitA = {
      chunkId: "c-a",
      documentId: "d-1",
      title: "Doc A",
      kind: DocumentKind.STATUS_UPDATE,
      quote: "Alpha",
      score: 0.9,
      sectionTitle: null,
      headingPath: null,
      parentChunkId: null,
    };
    const hitB = {
      chunkId: "c-b",
      documentId: "d-2",
      title: "Doc B",
      kind: DocumentKind.STATUS_UPDATE,
      quote: "Beta",
      score: 0.8,
      sectionTitle: null,
      headingPath: null,
      parentChunkId: null,
    };

    const fused = fuseReciprocalRank([hitA, hitB], [hitB, hitA], 60, 5);
    expect(fused).toHaveLength(2);
    expect(fused[0]?.score).toBe(fused[1]?.score);
  });

  it("enforces private channel isolation during workspace retrieval", async () => {
    vi.stubEnv("DEMO_MODE", "true");

    await ingestDocument({
      workspaceId: "ws-acl-test",
      title: "Public Launch Checklist",
      kind: DocumentKind.STATUS_UPDATE,
      content: "# Launch\n\nDeployment checklist for staging and rollout.",
      actorId: "u-1",
      requestId: "req-pub",
    });

    await ingestDocument({
      workspaceId: "ws-acl-test",
      channelId: "ch-secret",
      title: "Secret Executive Salary Review",
      kind: DocumentKind.STATUS_UPDATE,
      content: "# Executive Compensation\n\nConfidential rollout and executive compensation plan.",
      actorId: "u-1",
      requestId: "req-priv",
    });

    const restricted = await searchWorkspaceHybrid("ws-acl-test", "rollout", 10, {
      accessibleChannelIds: ["ch-general"],
    });
    expect(restricted.results.some((r) => r.title.includes("Public Launch"))).toBe(true);
    expect(restricted.results.some((r) => r.title.includes("Secret Executive"))).toBe(false);

    const authorized = await searchWorkspaceHybrid("ws-acl-test", "executive compensation", 10, {
      accessibleChannelIds: ["ch-general", "ch-secret"],
    });
    expect(authorized.results.some((r) => r.title.includes("Secret Executive"))).toBe(true);
  });
});
