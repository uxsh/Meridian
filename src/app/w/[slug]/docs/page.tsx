import { notFound, redirect } from "next/navigation";
import { WorkspaceRole } from "@prisma/client";
import { DocumentTools } from "@/app/components/document-tools";
import { HttpError } from "@/lib/errors";
import { prisma } from "@/lib/prisma";
import { requireWorkspace } from "@/lib/tenant";

type Props = { params: Promise<{ slug: string }> };

export default async function DocumentsPage({ params }: Props) {
  const { slug } = await params;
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
            <p className="eyebrow">KNOWLEDGE</p>
            <h1>Docs</h1>
            <p>Upload files from your device or paste notes to search across the workspace.</p>
          </div>
        </div>
        <DocumentTools
          slug={slug}
          canEdit={canEdit}
          initialDocuments={documents.map((doc) => ({
            id: doc.id,
            title: doc.title,
            kind: doc.kind,
            fileName: doc.fileName,
            mimeType: doc.mimeType,
            fileSize: doc.fileSize,
            contentHash: doc.contentHash,
            chunkCount: doc._count.chunks,
            createdAt: doc.createdAt.toISOString(),
          }))}
        />
      </div>
    </main>
  );
}
