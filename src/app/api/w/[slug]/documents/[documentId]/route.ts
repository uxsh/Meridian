import { WorkspaceRole } from "@prisma/client";
import { apiHandler } from "@/lib/api";
import { HttpError } from "@/lib/errors";
import { prisma } from "@/lib/prisma";
import { requireRole, requireWorkspace } from "@/lib/tenant";

type RouteContext = { params: Promise<{ slug: string; documentId: string }> };

export async function GET(request: Request, context: RouteContext) {
  return apiHandler(request, async () => {
    const { slug, documentId } = await context.params;
    const { workspace } = await requireWorkspace(slug);
    const document = await prisma.workspaceDocument.findFirst({
      where: { id: documentId, workspaceId: workspace.id },
      select: {
        id: true,
        title: true,
        kind: true,
        source: true,
        fileName: true,
        mimeType: true,
        fileSize: true,
        contentHash: true,
        storageProvider: true,
        thumbnailKey: true,
        scanStatus: true,
        scanDetail: true,
        collaborativeContent: true,
        docVersion: true,
        snapshotSeq: true,
        indexedDocVersion: true,
        indexingStatus: true,
        createdAt: true,
        updatedAt: true,
        chunks: {
          orderBy: { ordinal: "asc" },
          select: {
            id: true,
            ordinal: true,
            content: true,
            sectionTitle: true,
            headingPath: true,
          },
        },
      },
    });
    if (!document) throw new HttpError(404, "Document not found");
    return Response.json({ document });
  });
}

export async function DELETE(request: Request, context: RouteContext) {
  return apiHandler(request, async (requestId) => {
    const { slug, documentId } = await context.params;
    const { user, workspace } = await requireRole(slug, [
      WorkspaceRole.ADMIN,
      WorkspaceRole.MEMBER,
    ]);

    const existing = await prisma.workspaceDocument.findFirst({
      where: { id: documentId, workspaceId: workspace.id },
      select: {
        id: true,
        title: true,
        fileName: true,
        storageKey: true,
        thumbnailKey: true,
      },
    });
    if (!existing) throw new HttpError(404, "Document not found");

    await prisma.$transaction(async (tx) => {
      await tx.documentUpdate.deleteMany({ where: { documentId: existing.id } });
      await tx.documentSnapshot.deleteMany({ where: { documentId: existing.id } });
      await tx.documentChunk.deleteMany({ where: { documentId: existing.id } });
      await tx.workspaceDocument.delete({ where: { id: existing.id } });
      await tx.auditEvent.create({
        data: {
          workspaceId: workspace.id,
          actorType: "USER",
          actorId: user.id,
          requestId,
          action: "DOCUMENT_DELETED",
          beforeJson: {
            documentId: existing.id,
            title: existing.title,
            fileName: existing.fileName,
          },
        },
      });
    });

    const { deleteObject } = await import("@/lib/storage");
    if (existing.storageKey) await deleteObject(existing.storageKey);
    if (existing.thumbnailKey) await deleteObject(existing.thumbnailKey);

    return Response.json({ ok: true, id: existing.id });
  });
}
