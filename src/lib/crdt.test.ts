import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as Y from "yjs";
import {
  applyCrdtDocumentUpdate,
  createDocumentSnapshot,
  indexDocumentCrdtAtVersion,
  loadCrdtDocumentState,
  restoreDocumentSnapshot,
} from "./crdt";
import { prisma } from "./prisma";
import { resetSandboxData } from "./demo-mode";

describe("CRDT collaborative document service", () => {
  beforeEach(() => {
    vi.stubEnv("DEMO_MODE", "true");
    delete process.env.DATABASE_URL;
    resetSandboxData();
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  async function seedDocument(initialText = "Initial launch brief.") {
    const workspace = await prisma.workspace.create({
      data: { name: "Acme", slug: "acme-crdt" },
    });
    const user = await prisma.user.create({
      data: { email: "editor@acme.test", displayName: "Editor", passwordHash: "hash" },
    });
    const doc = await prisma.workspaceDocument.create({
      data: {
        workspaceId: workspace.id,
        title: "Launch Brief",
        kind: "LAUNCH_BRIEF",
        contentHash: "hash-init",
        collaborativeContent: initialText,
        docVersion: 0,
        snapshotSeq: 0,
      },
    });
    return { workspace, user, doc };
  }

  it("merges binary Yjs updates and advances docVersion monotonically", async () => {
    const { workspace, user, doc } = await seedDocument("Hello");

    const clientA = new Y.Doc();
    const initialState = await loadCrdtDocumentState(workspace.id, doc.id);
    Y.applyUpdate(
      clientA,
      Uint8Array.from(Buffer.from(initialState.stateBase64, "base64")),
    );

    let updateBase64 = "";
    clientA.on("update", (u: Uint8Array) => {
      updateBase64 = Buffer.from(u).toString("base64");
    });
    clientA.getText("content").insert(5, " Meridian");

    const res1 = await applyCrdtDocumentUpdate({
      workspaceId: workspace.id,
      documentId: doc.id,
      actorId: user.id,
      requestId: "req-1",
      updateBase64,
    });

    expect(res1.docVersion).toBe(1);
    expect(res1.content).toContain("Hello");
    expect(res1.content).toContain("Meridian");

    const res2 = await applyCrdtDocumentUpdate({
      workspaceId: workspace.id,
      documentId: doc.id,
      actorId: user.id,
      requestId: "req-2",
      plainText: "Hello Meridian v2",
    });

    expect(res2.docVersion).toBe(2);
    expect(res2.content).toBe("Hello Meridian v2");
  });

  it("prevents stale docVersion indexing jobs from overwriting newer edits", async () => {
    const { workspace, user, doc } = await seedDocument("Draft v0");

    const v1 = await applyCrdtDocumentUpdate({
      workspaceId: workspace.id,
      documentId: doc.id,
      actorId: user.id,
      requestId: "req-v1",
      plainText: "# Section One\nDraft v1 text.",
    });
    expect(v1.docVersion).toBe(1);

    const v2 = await applyCrdtDocumentUpdate({
      workspaceId: workspace.id,
      documentId: doc.id,
      actorId: user.id,
      requestId: "req-v2",
      plainText: "# Section Two\nLatest authoritative v2 text.",
    });
    expect(v2.docVersion).toBe(2);

    const staleAttempt = await indexDocumentCrdtAtVersion(
      workspace.id,
      doc.id,
      1,
    );
    expect(staleAttempt.skipped).toBe(true);
    expect(staleAttempt.reason).toBe("stale_doc_version");

    const freshAttempt = await indexDocumentCrdtAtVersion(
      workspace.id,
      doc.id,
      2,
    );
    expect(freshAttempt.skipped).toBe(false);
    expect(freshAttempt.chunksWritten).toBeGreaterThan(0);

    const chunks = await prisma.documentChunk.findMany({
      where: { documentId: doc.id },
      orderBy: { ordinal: "asc" },
    });
    expect(chunks.map((c) => c.content).join("\n")).toContain("authoritative v2 text");
  });

  it("creates and restores document snapshots cleanly", async () => {
    const { workspace, user, doc } = await seedDocument("Baseline spec");

    await applyCrdtDocumentUpdate({
      workspaceId: workspace.id,
      documentId: doc.id,
      actorId: user.id,
      requestId: "req-1",
      plainText: "Approved checkpoint content",
    });

    const snap = await createDocumentSnapshot({
      workspaceId: workspace.id,
      documentId: doc.id,
      actorId: user.id,
      requestId: "req-snap",
      label: "Checkpoint A",
    });
    expect(snap.snapshotSeq).toBe(1);

    await applyCrdtDocumentUpdate({
      workspaceId: workspace.id,
      documentId: doc.id,
      actorId: user.id,
      requestId: "req-overwrite",
      plainText: "Accidental overwrite",
    });

    const restored = await restoreDocumentSnapshot({
      workspaceId: workspace.id,
      documentId: doc.id,
      snapshotId: snap.id,
      actorId: user.id,
      requestId: "req-restore",
    });
    expect(restored.content).toBe("Approved checkpoint content");
    expect(restored.docVersion).toBe(3);
  });
});
