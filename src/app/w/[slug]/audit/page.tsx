import { prisma } from "@/lib/prisma";
import { requireWorkspace } from "@/lib/tenant";

type Props = { params: Promise<{ slug: string }> };

export default async function AuditPage({ params }: Props) {
  const { slug } = await params;
  const { workspace } = await requireWorkspace(slug);
  const events = await prisma.auditEvent.findMany({
    where: { workspaceId: workspace.id },
    orderBy: { createdAt: "desc" },
    take: 200,
  });
  return (
    <main className="workspace-pane">
      <div className="content">
        <div className="page-heading">
          <div><p className="eyebrow">APPEND-ONLY / WORKSPACE SCOPE</p><h1>Audit log</h1><p>A durable record of user, agent, and system activity across this workspace.</p></div>
        </div>
        <section className="panel glass-card-strong">
          {events.length === 0 ? <div className="empty-state">No activity has been recorded yet.</div> : <table className="audit-table">
            <thead><tr><th>Activity</th><th>Actor</th><th>Request ID</th><th>Recorded</th></tr></thead>
            <tbody>{events.map((event) => (
              <tr key={event.id}>
                <td>{event.action.replaceAll("_", " ").toLowerCase()}</td>
                <td><span className="pill pill-sapphire">{event.actorType}</span></td>
                <td className="tabular">{event.requestId}</td>
                <td className="tabular">{event.createdAt.toLocaleString()}</td>
              </tr>
            ))}</tbody>
          </table>}
        </section>
      </div>
    </main>
  );
}
