import { WorkspaceRole } from "@prisma/client";
import { z } from "zod";
import { apiHandler } from "@/lib/api";
import {
  createDocumentSnapshot,
  restoreDocumentSnapshot,
} from "@/lib/crdt";
import { prisma } from "@/lib/prisma";
import { requireRole, requireWorkspace } from "@/lib/tenant";

type RouteContext = { params: Promise<{ slug: string; documentId: string }> };

const snapshotPostSchema = z.object({
  label: z.string().trim().max(120).optional(),
  restoreSnapshotId: z.string().min(1).optional(),
});

export async function GET(request: Request, context: RouteContext) {
  return apiHandler(request, async () => {
    const { slug, documentId } = await context.params;
    const { workspace } = await requireWorkspace(slug);
    const snapshots = await prisma.documentSnapshot.findMany({
      where: { workspaceId: workspace.id, documentId },
      orderBy: { snapshotSeq: "desc" },
      take: 40,
      select: {
        id: true,
        snapshotSeq: true,
        docVersion: true,
        label: true,
        authorId: true,
        createdAt: true,
      },
    });
    return Response.json({
      snapshots: snapshots.map((s) => ({
        id: s.id,
        seq: s.snapshotSeq,
        docVersion: s.docVersion,
        label: s.label,
        createdById: s.authorId,
        createdAt: s.createdAt.toISOString(),
      })),
    });
  });
}

export async function POST(request: Request, context: RouteContext) {
  return apiHandler(request, async (requestId) => {
    const { slug, documentId } = await context.params;
    const { user, workspace } = await requireRole(slug, [
      WorkspaceRole.ADMIN,
      WorkspaceRole.MEMBER,
    ]);
    const body: unknown = await request.json();
    const input = snapshotPostSchema.parse(body ?? {});

    if (input.restoreSnapshotId) {
      const restored = await restoreDocumentSnapshot({
        workspaceId: workspace.id,
        documentId,
        snapshotId: input.restoreSnapshotId,
        actorId: user.id,
        requestId,
      });
      return Response.json({ restored });
    }

    const snapshot = await createDocumentSnapshot({
      workspaceId: workspace.id,
      documentId,
      actorId: user.id,
      requestId,
      label: input.label,
    });
    return Response.json(
      {
        snapshot: {
          id: snapshot.id,
          seq: snapshot.snapshotSeq,
          docVersion: snapshot.docVersion,
          label: snapshot.label,
          createdById: snapshot.authorId,
          createdAt: snapshot.createdAt.toISOString(),
        },
      },
      { status: 201 },
    );
  });
}
