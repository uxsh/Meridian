import { notFound, redirect } from "next/navigation";
import { WorkspaceRole } from "@prisma/client";
import { DocumentTools } from "@/app/components/document-tools";
import { HttpError } from "@/lib/errors";
import { prisma } from "@/lib/prisma";
import { requireWorkspace } from "@/lib/tenant";

type Props = {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ doc?: string; chunk?: string; q?: string }>;
};

export default async function DocumentsPage({ params, searchParams }: Props) {
  const [{ slug }, query] = await Promise.all([params, searchParams]);
  let context: Awaited<ReturnType<typeof requireWorkspace>>;
  try {
    context = await requireWorkspace(slug);
  } catch (error) {
    if (error instanceof HttpError && error.status === 401) redirect("/login");
    if (error instanceof HttpError && error.status === 404) notFound();
    throw error;
  }
  const { workspace, membership } = context;
  const canEdit = membership.role !== WorkspaceRole.VIEWER;

  const documents = await prisma.workspaceDocument.findMany({
    where: { workspaceId: workspace.id },
    select: {
      id: true,
      title: true,
      kind: true,
      fileName: true,
      mimeType: true,
      fileSize: true,
      contentHash: true,
      docVersion: true,
      indexingStatus: true,
      scanStatus: true,
      thumbnailKey: true,
      createdAt: true,
      _count: { select: { chunks: true } },
    },
    orderBy: { createdAt: "desc" },
  });

  return (
    <main className="workspace-pane">
      <div className="content">
        <div className="page-heading">
          <div>
            <p className="eyebrow">KNOWLEDGE STUDIO</p>
            <h1>Docs</h1>
            <p>Co-edit workspace notes with Yjs CRDT snapshots, run hybrid search, and turn highlighted sections into Inbox proposals.</p>
          </div>
        </div>
        <DocumentTools
          slug={slug}
          canEdit={canEdit}
          initialSelectedDocId={query.doc}
          initialChunkId={query.chunk}
          initialQuery={query.q}
          initialDocuments={documents.map((doc) => ({
            id: doc.id,
            title: doc.title,
            kind: doc.kind,
            fileName: doc.fileName,
            mimeType: doc.mimeType,
            fileSize: doc.fileSize,
            contentHash: doc.contentHash,
            docVersion: doc.docVersion,
            indexingStatus: doc.indexingStatus,
            scanStatus: doc.scanStatus,
            thumbnailKey: doc.thumbnailKey,
            chunkCount: doc._count.chunks,
            createdAt: doc.createdAt.toISOString(),
          }))}
        />
      </div>
    </main>
  );
}
