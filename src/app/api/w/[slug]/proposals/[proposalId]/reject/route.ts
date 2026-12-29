import { apiHandler } from "@/lib/api";
import { rejectProposal } from "@/lib/proposals";
import { requireWorkspace } from "@/lib/tenant";
import { proposalRejectSchema } from "@/lib/validation";

type RouteContext = {
  params: Promise<{ slug: string; proposalId: string }>;
};

export async function POST(request: Request, context: RouteContext) {
  return apiHandler(request, async (requestId) => {
    const { slug, proposalId } = await context.params;
    const { user, membership, workspace } = await requireWorkspace(slug);
    let reason: string | undefined;
    let stepId: string | undefined;
    const contentLength = request.headers.get("content-length");
    if (contentLength !== "0") {
      try {
        const body = (await request.json()) as { reason?: string; stepId?: string };
        const parsed = proposalRejectSchema.parse(body ?? {});
        reason = parsed.reason;
        stepId = typeof body?.stepId === "string" && body.stepId.trim() ? body.stepId.trim() : undefined;
      } catch (error) {
        if (!(error instanceof SyntaxError)) throw error;
      }
    }
    const result = await rejectProposal({
      workspaceId: workspace.id,
      proposalId,
      actorId: user.id,
      requestId,
      role: membership.role,
      reason,
      stepId,
    });
    return Response.json(result);
  });
}
