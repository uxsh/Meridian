import { WorkspaceRole } from "@prisma/client";
import { apiHandler } from "@/lib/api";
import { extractAuditRequestMeta } from "@/lib/audit";
import { prisma } from "@/lib/prisma";
import { runRetentionSweep } from "@/lib/scheduler";
import { requireRole } from "@/lib/tenant";
import { workspaceGovernanceSchema } from "@/lib/validation";

type RouteContext = { params: Promise<{ slug: string }> };

export async function GET(request: Request, context: RouteContext) {
  return apiHandler(request, async () => {
    const { slug } = await context.params;
    const { workspace } = await requireRole(slug, [WorkspaceRole.ADMIN]);
    return Response.json({
      retentionDays: workspace.retentionDays ?? null,
      defaultReadOnlyForViewers: Boolean(workspace.defaultReadOnlyForViewers),
    });
  });
}

export async function PATCH(request: Request, context: RouteContext) {
  return apiHandler(request, async (requestId) => {
    const { slug } = await context.params;
    const { user, workspace } = await requireRole(slug, [WorkspaceRole.ADMIN]);
    const body: unknown = await request.json();
    const input = workspaceGovernanceSchema.parse(body);
    const meta = extractAuditRequestMeta(request);

    const updated = await prisma.workspace.update({
      where: { id: workspace.id },
      data: {
        ...(input.retentionDays !== undefined ? { retentionDays: input.retentionDays } : {}),
        ...(input.defaultReadOnlyForViewers !== undefined
          ? { defaultReadOnlyForViewers: input.defaultReadOnlyForViewers }
          : {}),
      },
    });

    await prisma.auditEvent.create({
      data: {
        workspaceId: workspace.id,
        actorType: "USER",
        actorId: user.id,
        requestId,
        action: "GOVERNANCE_UPDATED",
        userAgent: meta.userAgent,
        ipHash: meta.ipHash,
        afterJson: {
          retentionDays: updated.retentionDays,
          defaultReadOnlyForViewers: updated.defaultReadOnlyForViewers,
        },
      },
    });

    return Response.json({
      retentionDays: updated.retentionDays ?? null,
      defaultReadOnlyForViewers: Boolean(updated.defaultReadOnlyForViewers),
    });
  });
}

export async function POST(request: Request, context: RouteContext) {
  return apiHandler(request, async (requestId) => {
    const { slug } = await context.params;
    const { user, workspace } = await requireRole(slug, [WorkspaceRole.ADMIN]);
    const meta = extractAuditRequestMeta(request);
    const result = await runRetentionSweep(workspace.id);

    await prisma.auditEvent.create({
      data: {
        workspaceId: workspace.id,
        actorType: "USER",
        actorId: user.id,
        requestId,
        action: "RETENTION_SWEEP_RUN",
        userAgent: meta.userAgent,
        ipHash: meta.ipHash,
        afterJson: result,
      },
    });

    return Response.json(result);
  });
}
