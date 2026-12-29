import { redirect } from "next/navigation";
import { AuditTableClient } from "@/app/components/audit-table-client";
import { HttpError } from "@/lib/errors";
import { slicePaginatedDesc } from "@/lib/pagination";
import { prisma } from "@/lib/prisma";
import { requireWorkspace } from "@/lib/tenant";

type Props = { params: Promise<{ slug: string }> };

export default async function AuditPage({ params }: Props) {
  const { slug } = await params;
  let context: Awaited<ReturnType<typeof requireWorkspace>>;
  try {
    context = await requireWorkspace(slug);
  } catch (error) {
    if (error instanceof HttpError && error.status === 401) redirect("/login");
    throw error;
  }
  const { workspace } = context;
  const pageSize = 50;
  const [rows, memberships] = await Promise.all([
    prisma.auditEvent.findMany({
      where: { workspaceId: workspace.id },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      take: pageSize + 1,
    }),
    prisma.membership.findMany({
      where: { workspaceId: workspace.id },
      include: { user: { select: { id: true, displayName: true } } },
    }),
  ]);
  const memberNameById = new Map(
    memberships.map((m) => [m.user.id, m.user.displayName]),
  );
  const paginated = slicePaginatedDesc(rows, pageSize);

  return (
    <main className="workspace-pane">
      <div className="content">
        <div className="page-heading">
          <div>
            <p className="eyebrow">HISTORY</p>
            <h1>Activity</h1>
            <p>Append-only list of actions in this workspace.</p>
          </div>
        </div>
        <AuditTableClient
          slug={slug}
          initialNextCursor={paginated.nextCursor}
          initialHasMore={paginated.hasMore}
          events={paginated.items.map((event) => ({
            id: event.id,
            action: event.action,
            actorType: event.actorType,
            actorName: event.actorId ? (memberNameById.get(event.actorId) ?? null) : null,
            requestId: event.requestId,
            userAgent: event.userAgent,
            ipHash: event.ipHash,
            createdAt: event.createdAt.toISOString(),
          }))}
        />
      </div>
    </main>
  );
}
