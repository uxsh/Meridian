import { DocumentTools } from "@/app/components/document-tools";
import { prisma } from "@/lib/prisma";
import { requireWorkspace } from "@/lib/tenant";

type Props = { params: Promise<{ slug: string }> };

export default async function DocumentsPage({ params }: Props) {
  const { slug } = await params;
  const { workspace } = await requireWorkspace(slug);
  const documents = await prisma.workspaceDocument.findMany({
    where: { workspaceId: workspace.id },
    include: { _count: { select: { chunks: true } } },
    orderBy: { createdAt: "desc" },
  });
  return (
    <main className="workspace-pane">
      <div className="content">
        <div className="page-heading">
          <div><p className="eyebrow">SHARED MEMORY / WORKSPACE-SCOPED</p><h1>Documents &amp; context</h1><p>Search source material with citations verified against this workspace.</p></div>
        </div>
        <DocumentTools slug={slug} />
        <section className="panel glass-card-strong">
          <div className="panel-head"><h2>Workspace sources</h2><span className="pill pill-sapphire">{String(documents.length).padStart(2, "0")} DOCUMENTS</span></div>
          {documents.length === 0 ? <div className="empty-state">No source material yet. Add a launch brief, meeting transcript, or status update.</div> : <div className="doc-list">
            {documents.map((document) => (
              <article className="doc-item" key={document.id}>
                <div><h3>{document.title}</h3><p>{document.kind.replaceAll("_", " ")} · {document._count.chunks} chunks · {document.createdAt.toLocaleDateString()}</p></div>
                <span className="pill pill-sapphire">SHA-256 · {document.contentHash.slice(0, 8)}</span>
              </article>
            ))}
          </div>}
        </section>
      </div>
    </main>
  );
}
