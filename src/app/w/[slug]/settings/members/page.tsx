import { notFound, redirect } from "next/navigation";
import { WorkspaceRole } from "@prisma/client";
import { MembersClient } from "@/app/components/members-client";
import { HttpError } from "@/lib/errors";
import { prisma } from "@/lib/prisma";
import { listOnlineUserIds, touchPresence } from "@/lib/presence";
import { requireWorkspace } from "@/lib/tenant";

type Props = { params: Promise<{ slug: string }> };

export default async function MembersPage({ params }: Props) {
  const { slug } = await params;
  let context: Awaited<ReturnType<typeof requireWorkspace>>;
  try {
    context = await requireWorkspace(slug);
  } catch (error) {
    if (error instanceof HttpError && error.status === 401) redirect("/login");
    if (error instanceof HttpError && error.status === 404) notFound();
    throw error;
  }
  const { user, workspace, membership } = context;
  const isAdmin = membership.role === WorkspaceRole.ADMIN;

  await touchPresence(workspace.id, user.id);

  const [memberships, onlineUserIds] = await Promise.all([
    prisma.membership.findMany({
      where: { workspaceId: workspace.id },
      include: {
        user: {
          select: { id: true, email: true, displayName: true, createdAt: true },
        },
      },
      orderBy: { user: { displayName: "asc" } },
    }),
    listOnlineUserIds(workspace.id),
  ]);

  const onlineSet = new Set(onlineUserIds);

  return (
    <main className="workspace-pane">
      <div className="content">
        <div className="page-heading">
          <div>
            <p className="eyebrow">TEAM</p>
            <h1>Members</h1>
            <p>
              See who is online, manage roles, add teammates, or export workspace records.
            </p>
          </div>
        </div>
        <MembersClient
          slug={slug}
          currentUserId={user.id}
          isAdmin={isAdmin}
          initialMembers={memberships.map((m) => ({
            id: m.id,
            userId: m.user.id,
            email: m.user.email,
            displayName: m.user.displayName,
            role: m.role as "ADMIN" | "MEMBER" | "VIEWER",
            online: onlineSet.has(m.user.id),
            joinedAt: m.user.createdAt.toISOString(),
          }))}
        />
      </div>
    </main>
  );
}
