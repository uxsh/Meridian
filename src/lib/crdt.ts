import * as Y from "yjs";
import { CANONICAL_EMBEDDING_DIM, embedTextCanonical } from "@/lib/ai/embeddings";
import { getWorkspaceAiProvider, getWorkspaceEmbeddingConfig } from "@/lib/ai/provider";
import { HttpError } from "@/lib/errors";
import { publishWorkspaceEvent } from "@/lib/events";
import {
  chunkDocumentWithMetadata,
  formatPgVectorLiteral,
  hashDocumentContent,
} from "@/lib/ingestion";
import { prisma } from "@/lib/prisma";
import { enqueue } from "@/lib/queue";

function toUint8Array(
  raw: Uint8Array | Buffer | string | null | undefined,
): Uint8Array | null {
  if (!raw) return null;
  if (raw instanceof Uint8Array) return Uint8Array.from(raw);
  if (typeof raw === "string") return Uint8Array.from(Buffer.from(raw, "base64"));
  return null;
}

function buildYDocFromState(input: {
  snapshotState?: Uint8Array | Buffer | string | null;
  updates: Array<{ updateData: Uint8Array | Buffer | string }>;
  fallbackText: string;
}): Y.Doc {
  const ydoc = new Y.Doc();
  const snapBytes = toUint8Array(input.snapshotState);
  if (snapBytes) {
    try {
      Y.applyUpdate(ydoc, snapBytes);
    } catch {
      // Fall back cleanly if legacy snapshot is plain text or corrupt
    }
  }
  for (const upd of input.updates) {
    const updBytes = toUint8Array(upd.updateData);
    if (!updBytes) continue;
    try {
      Y.applyUpdate(ydoc, updBytes);
    } catch {
      // Ignore malformed update entries safely
    }
  }
  const text = ydoc.getText("content");
  if (text.length === 0 && input.fallbackText.length > 0 && input.updates.length === 0 && !snapBytes) {
    // Deterministic clientID guarantees loadCrdtDocumentState and applyCrdtDocumentUpdate
    // emit identical struct IDs for the initial fallback text even before seq=0 is persisted.
    ydoc.clientID = 1;
    text.insert(0, input.fallbackText);
  }
  return ydoc;
}

function applyPlainTextDiff(ydoc: Y.Doc, nextText: string): Uint8Array | null {
  const yText = ydoc.getText("content");
  const current = yText.toString();
  if (current === nextText) return null;

  let capturedUpdate: Uint8Array | null = null;
  const listener = (update: Uint8Array) => {
    capturedUpdate = update;
  };
  ydoc.on("update", listener);
  ydoc.transact(() => {
    let prefix = 0;
    while (
      prefix < current.length &&
      prefix < nextText.length &&
      current[prefix] === nextText[prefix]
    ) {
      prefix += 1;
    }
    let curEnd = current.length;
    let nextEnd = nextText.length;
    while (
      curEnd > prefix &&
      nextEnd > prefix &&
      current[curEnd - 1] === nextText[nextEnd - 1]
    ) {
      curEnd -= 1;
      nextEnd -= 1;
    }
    if (curEnd > prefix) {
      yText.delete(prefix, curEnd - prefix);
    }
    if (nextEnd > prefix) {
      yText.insert(prefix, nextText.slice(prefix, nextEnd));
    }
  });
  ydoc.off("update", listener);
  return capturedUpdate;
}

export async function loadCrdtDocumentState(
  workspaceId: string,
  documentId: string,
): Promise<{
  documentId: string;
  title: string;
  content: string;
  stateBase64: string;
  docVersion: number;
  snapshotSeq: number;
  indexedDocVersion: number;
  indexingStatus: string;
}> {
  const doc = await prisma.workspaceDocument.findFirst({
    where: { id: documentId, workspaceId },
    include: {
      chunks: { orderBy: { ordinal: "asc" }, select: { content: true } },
    },
  });
  if (!doc) throw new HttpError(404, "Document not found");

  const latestSnapshot = await prisma.documentSnapshot.findFirst({
    where: { documentId: doc.id, workspaceId },
    orderBy: { snapshotSeq: "desc" },
  });

  const updates = await prisma.documentUpdate.findMany({
    where: {
      documentId: doc.id,
      workspaceId,
      docVersion: { gt: latestSnapshot?.docVersion ?? 0 },
    },
    orderBy: { docVersion: "asc" },
  });

  const fallbackText =
    doc.collaborativeContent ??
    doc.chunks.map((c) => c.content).join("\n\n");

  const ydoc = buildYDocFromState({
    snapshotState: latestSnapshot?.yjsState,
    updates,
    fallbackText,
  });

  return {
    documentId: doc.id,
    title: doc.title,
    content: ydoc.getText("content").toString(),
    stateBase64: Buffer.from(Y.encodeStateAsUpdate(ydoc)).toString("base64"),
    docVersion: doc.docVersion,
    snapshotSeq: doc.snapshotSeq,
    indexedDocVersion: doc.indexedDocVersion,
    indexingStatus: doc.indexingStatus,
  };
}

export async function applyCrdtDocumentUpdate(input: {
  workspaceId: string;
  documentId: string;
  actorId: string;
  requestId: string;
  updateBase64?: string;
  plainText?: string;
}): Promise<{
  documentId: string;
  content: string;
  stateBase64: string;
  updateBase64: string;
  docVersion: number;
  snapshotSeq: number;
  indexingStatus: string;
}> {
  if (!input.updateBase64 && input.plainText === undefined) {
    throw new HttpError(400, "Either updateBase64 or plainText is required");
  }

  const saved = await prisma.$transaction(async (tx) => {
    const doc = await tx.workspaceDocument.findFirst({
      where: { id: input.documentId, workspaceId: input.workspaceId },
      include: {
        chunks: { orderBy: { ordinal: "asc" }, select: { content: true } },
      },
    });
    if (!doc) throw new HttpError(404, "Document not found");

    const latestSnapshot = await tx.documentSnapshot.findFirst({
      where: { documentId: doc.id, workspaceId: input.workspaceId },
      orderBy: { snapshotSeq: "desc" },
    });

    const updates = await tx.documentUpdate.findMany({
      where: {
        documentId: doc.id,
        workspaceId: input.workspaceId,
        docVersion: { gt: latestSnapshot?.docVersion ?? 0 },
      },
      orderBy: { docVersion: "asc" },
    });

    const fallbackText =
      doc.collaborativeContent ??
      doc.chunks.map((c) => c.content).join("\n\n");

    const ydoc = buildYDocFromState({
      snapshotState: latestSnapshot?.yjsState,
      updates,
      fallbackText,
    });

    const preEditStateBytes =
      !latestSnapshot && updates.length === 0 && fallbackText.length > 0
        ? Buffer.from(Y.encodeStateAsUpdate(ydoc))
        : null;

    let deltaBytes: Uint8Array | null = null;
    if (input.updateBase64) {
      try {
        deltaBytes = Uint8Array.from(Buffer.from(input.updateBase64, "base64"));
        Y.applyUpdate(ydoc, deltaBytes);
      } catch {
        throw new HttpError(400, "Invalid Yjs CRDT binary update");
      }
    } else if (input.plainText !== undefined) {
      deltaBytes = applyPlainTextDiff(ydoc, input.plainText);
    }

    const nextContent = ydoc.getText("content").toString();
    const stateBase64 = Buffer.from(Y.encodeStateAsUpdate(ydoc)).toString("base64");

    if (!deltaBytes) {
      return {
        changed: false as const,
        documentId: doc.id,
        content: nextContent,
        stateBase64,
        updateBase64: "",
        docVersion: doc.docVersion,
        snapshotSeq: doc.snapshotSeq,
        indexingStatus: doc.indexingStatus,
      };
    }

    if (preEditStateBytes) {
      await tx.documentSnapshot.create({
        data: {
          documentId: doc.id,
          workspaceId: input.workspaceId,
          snapshotSeq: 0,
          docVersion: doc.docVersion,
          label: "Initial base",
          yjsState: preEditStateBytes,
          textContent: fallbackText,
          authorId: input.actorId,
        },
      });
    }

    const nextDocVersion = doc.docVersion + 1;
    const deltaBase64 = Buffer.from(deltaBytes).toString("base64");
    const nextHash = nextContent.trim()
      ? hashDocumentContent(nextContent)
      : doc.contentHash;

    await tx.documentUpdate.create({
      data: {
        documentId: doc.id,
        workspaceId: input.workspaceId,
        docVersion: nextDocVersion,
        updateData: Buffer.from(deltaBytes),
        authorId: input.actorId,
      },
    });

    const updated = await tx.workspaceDocument.updateMany({
      where: {
        id: doc.id,
        workspaceId: input.workspaceId,
        docVersion: doc.docVersion,
      },
      data: {
        collaborativeContent: nextContent,
        docVersion: nextDocVersion,
        contentHash: nextHash,
        indexingStatus: "INDEXING",
      },
    });
    if (updated.count !== 1) {
      throw new HttpError(409, "Document updated concurrently; please retry");
    }

    return {
      changed: true as const,
      documentId: doc.id,
      content: nextContent,
      stateBase64,
      updateBase64: deltaBase64,
      docVersion: nextDocVersion,
      snapshotSeq: doc.snapshotSeq,
      indexingStatus: "INDEXING",
    };
  });

  if (saved.changed) {
    await publishWorkspaceEvent(input.workspaceId, {
      id: input.requestId,
      action: "DOCUMENT_CRDT_UPDATED",
      createdAt: new Date().toISOString(),
      documentUpdate: {
        documentId: saved.documentId,
        docVersion: saved.docVersion,
        updateBase64: saved.updateBase64,
        content: saved.content,
        actorId: input.actorId,
      },
    });

    await enqueue({
      workspaceId: input.workspaceId,
      jobType: "INDEX_DOCUMENT_CRDT",
      payload: {
        documentId: saved.documentId,
        docVersion: String(saved.docVersion),
      },
      requestId: input.requestId,
      jobId: `doc-index:${saved.documentId}:v${saved.docVersion}`,
      delayMs: 750,
    });
  }

  return saved;
}

const docIndexLocks = new Map<string, Promise<unknown>>();

async function withDocumentIndexLock<T>(
  documentId: string,
  fn: () => Promise<T>,
): Promise<T> {
  const previous = docIndexLocks.get(documentId) ?? Promise.resolve();
  const next = previous.catch(() => undefined).then(fn);
  docIndexLocks.set(documentId, next);
  try {
    return await next;
  } finally {
    if (docIndexLocks.get(documentId) === next) {
      docIndexLocks.delete(documentId);
    }
  }
}

/**
 * Re-chunks and indexes a collaborative document ONLY when the stored docVersion
 * still matches expectedDocVersion so stale background jobs cannot clobber newer edits.
 */
export async function indexDocumentCrdtAtVersion(
  workspaceId: string,
  documentId: string,
  expectedDocVersion: number,
): Promise<{
  skipped: boolean;
  reason?: string;
  docVersion: number;
  chunksWritten?: number;
}> {
  return withDocumentIndexLock(documentId, async () => {
    const doc = await prisma.workspaceDocument.findFirst({
      where: { id: documentId, workspaceId },
    });
    if (!doc) {
      return { skipped: true, reason: "not_found", docVersion: expectedDocVersion };
    }
    if (doc.docVersion !== expectedDocVersion) {
      return {
        skipped: true,
        reason: "stale_doc_version",
        docVersion: doc.docVersion,
      };
    }
    if (doc.indexedDocVersion >= expectedDocVersion && doc.indexingStatus === "READY") {
      const existingChunks = await prisma.documentChunk.count({
        where: { documentId: doc.id },
      });
      if (existingChunks > 0) {
        return {
          skipped: false,
          docVersion: expectedDocVersion,
          chunksWritten: existingChunks,
        };
      }
    }

    const content = (doc.collaborativeContent ?? "").trim();
    if (!content) {
      await prisma.workspaceDocument.updateMany({
        where: { id: doc.id, workspaceId, docVersion: expectedDocVersion },
        data: { indexedDocVersion: expectedDocVersion, indexingStatus: "READY" },
      });
      return { skipped: false, docVersion: expectedDocVersion, chunksWritten: 0 };
    }

    const chunks = chunkDocumentWithMetadata(content);
    const { config, capability } = await getWorkspaceEmbeddingConfig(workspaceId);
    await getWorkspaceAiProvider(workspaceId);

    const embeddingsByChunkId = new Map<string, { vec: number[]; model: string }>();
    if (capability.compatible) {
      for (const chunk of chunks) {
        const vecRes = await embedTextCanonical(chunk.content, config);
        if (vecRes.ok) {
          embeddingsByChunkId.set(chunk.id, {
            vec: vecRes.embedding,
            model: vecRes.model,
          });
        }
      }
    }

    const { isDemoMode } = await import("@/lib/demo-mode");

    const committed = await prisma.$transaction(async (tx) => {
      const fresh = await tx.workspaceDocument.findFirst({
        where: { id: doc.id, workspaceId },
        select: { docVersion: true },
      });
      if (!fresh || fresh.docVersion !== expectedDocVersion) {
        return false;
      }

      await tx.documentChunk.deleteMany({ where: { documentId: doc.id } });
      for (const chunk of chunks) {
        const embedInfo = embeddingsByChunkId.get(chunk.id);
        await tx.documentChunk.create({
          data: {
            id: chunk.id,
            documentId: doc.id,
            ordinal: chunk.ordinal,
            content: chunk.content,
            sectionTitle: chunk.sectionTitle,
            headingPath: chunk.headingPath ? [chunk.headingPath] : [],
            parentChunkId: chunk.parentChunkId,
            tokenCount: chunk.tokenCount,
            searchText: chunk.searchText,
            embeddingModel: embedInfo?.model ?? null,
            embeddingDims: embedInfo ? CANONICAL_EMBEDDING_DIM : null,
            ...(isDemoMode() && embedInfo
              ? ({ embedding: embedInfo.vec } as Record<string, unknown>)
              : {}),
          } as Record<string, unknown> as never,
        });
      }

      const firstEmbedModel =
        embeddingsByChunkId.size > 0
          ? [...embeddingsByChunkId.values()][0]?.model ?? null
          : null;

      const updated = await tx.workspaceDocument.updateMany({
        where: { id: doc.id, workspaceId, docVersion: expectedDocVersion },
        data: {
          indexedDocVersion: expectedDocVersion,
          indexedEmbeddingModel: firstEmbedModel,
          indexedEmbeddingDims: firstEmbedModel ? CANONICAL_EMBEDDING_DIM : null,
          indexingStatus: "READY",
        },
      });
      return updated.count === 1;
    });

    if (!committed) {
      return {
        skipped: true,
        reason: "concurrent_edit_during_indexing",
        docVersion: expectedDocVersion,
      };
    }

    if (!isDemoMode() && typeof prisma.$executeRaw === "function") {
      for (const [chunkId, info] of embeddingsByChunkId.entries()) {
        const literal = formatPgVectorLiteral(info.vec);
        await prisma.$executeRaw`
          UPDATE "DocumentChunk"
          SET "embedding" = ${literal}::vector(768)
          WHERE "id" = ${chunkId}
        `.catch(() => undefined);
      }
    }

    return {
      skipped: false,
      docVersion: expectedDocVersion,
      chunksWritten: chunks.length,
    };
  });
}

export async function createDocumentSnapshot(input: {
  workspaceId: string;
  documentId: string;
  actorId: string;
  requestId: string;
  label?: string;
}) {
  const state = await loadCrdtDocumentState(input.workspaceId, input.documentId);
  const nextSeq = Math.max(1, state.snapshotSeq + 1);
  const stateBytes = Buffer.from(state.stateBase64, "base64");

  const snapshot = await prisma.$transaction(async (tx) => {
    const created = await tx.documentSnapshot.create({
      data: {
        documentId: input.documentId,
        workspaceId: input.workspaceId,
        snapshotSeq: nextSeq,
        docVersion: state.docVersion,
        label: input.label?.trim() || `Snapshot v${state.docVersion}`,
        yjsState: stateBytes,
        textContent: state.content,
        authorId: input.actorId,
      },
    });
    await tx.workspaceDocument.update({
      where: { id: input.documentId },
      data: { snapshotSeq: nextSeq },
    });
    await tx.auditEvent.create({
      data: {
        workspaceId: input.workspaceId,
        actorType: "USER",
        actorId: input.actorId,
        requestId: input.requestId,
        action: "DOCUMENT_SNAPSHOT_CREATED",
        afterJson: {
          documentId: input.documentId,
          snapshotId: created.id,
          snapshotSeq: nextSeq,
          docVersion: state.docVersion,
          label: created.label,
        },
      },
    });
    return created;
  });

  return snapshot;
}

export async function restoreDocumentSnapshot(input: {
  workspaceId: string;
  documentId: string;
  snapshotId: string;
  actorId: string;
  requestId: string;
}) {
  const snapshot = await prisma.documentSnapshot.findFirst({
    where: {
      id: input.snapshotId,
      documentId: input.documentId,
      workspaceId: input.workspaceId,
    },
  });
  if (!snapshot) throw new HttpError(404, "Snapshot not found");

  const updated = await applyCrdtDocumentUpdate({
    workspaceId: input.workspaceId,
    documentId: input.documentId,
    actorId: input.actorId,
    requestId: input.requestId,
    plainText: snapshot.textContent,
  });

  await prisma.auditEvent.create({
    data: {
      workspaceId: input.workspaceId,
      actorType: "USER",
      actorId: input.actorId,
      requestId: input.requestId,
      action: "DOCUMENT_SNAPSHOT_RESTORED",
      afterJson: {
        documentId: input.documentId,
        snapshotId: snapshot.id,
        restoredSeq: snapshot.snapshotSeq,
        docVersion: updated.docVersion,
      },
    },
  });

  return updated;
}
