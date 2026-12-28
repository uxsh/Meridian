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
    const contentLength = request.headers.get("content-length");
    if (contentLength !== "0") {
      try {
        const body: unknown = await request.json();
        const parsed = proposalRejectSchema.parse(body ?? {});
        reason = parsed.reason;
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
    });
    return Response.json(result);
  });
}
