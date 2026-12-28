import { WorkspaceRole } from "@prisma/client";
import { HttpError } from "@/lib/errors";
import { requireUser } from "@/lib/auth";
import { prisma } from "@/lib/prisma";

export async function requireWorkspace(slug: string) {
  const user = await requireUser();
  const membership = await prisma.membership.findFirst({
    where: { userId: user.id, workspace: { slug } },
    include: { workspace: true },
  });
  if (!membership) throw new HttpError(404, "Workspace not found");
  return { user, membership, workspace: membership.workspace };
}

export async function requireRole(slug: string, roles: WorkspaceRole[]) {
  const context = await requireWorkspace(slug);
  if (!roles.includes(context.membership.role)) {
    throw new HttpError(403, "Insufficient workspace role");
  }
  return context;
}

