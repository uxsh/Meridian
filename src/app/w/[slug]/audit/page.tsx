import { prisma } from "@/lib/prisma";
import { requireWorkspace } from "@/lib/tenant";

type Props = { params: Promise<{ slug: string }> };

export default async function AuditPage({ params }: Props) {
  const { slug } = await params;
  const { workspace } = await requireWorkspace(slug);
  const [events, memberships] = await Promise.all([
    prisma.auditEvent.findMany({
      where: { workspaceId: workspace.id },
      orderBy: { createdAt: "desc" },
      take: 200,
    }),
    prisma.membership.findMany({
      where: { workspaceId: workspace.id },
      include: { user: { select: { id: true, displayName: true } } },
    }),
  ]);
  const memberNameById = new Map(
    memberships.map((m) => [m.user.id, m.user.displayName]),
  );
  return (
    <main className="workspace-pane">
      <div className="content">
        <div className="page-heading">
          <div><p className="eyebrow">ACTIVITY</p><h1>Activity log</h1><p>Append-only list of actions in this workspace.</p></div>
        </div>
        <section className="panel glass-card-strong">
          {events.length === 0 ? <div className="empty-state">No activity has been recorded yet.</div> : <table className="audit-table">
            <thead><tr><th>Activity</th><th>Actor</th><th>Request ID</th><th>Recorded</th></tr></thead>
            <tbody>{events.map((event) => {
              const actorName = event.actorId ? memberNameById.get(event.actorId) : null;
              return (
                <tr key={event.id}>
                  <td style={{ textTransform: "capitalize" }}>{event.action.replaceAll("_", " ").toLowerCase()}</td>
                  <td style={{ fontSize: 12, fontWeight: 600, color: "var(--accent-bright)" }}>
                    {actorName ? `${actorName} (${event.actorType})` : event.actorType}
                  </td>
                  <td className="tabular" style={{ color: "var(--muted)", fontFamily: "var(--font-geist-mono), monospace", fontSize: 12 }}>{event.requestId}</td>
                  <td className="tabular" style={{ color: "var(--muted)" }}>{event.createdAt.toLocaleString()}</td>
                </tr>
              );
            })}</tbody>
          </table>}
        </section>
      </div>
    </main>
  );
}
