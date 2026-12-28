import { apiHandler } from "@/lib/api";
import { HttpError } from "@/lib/errors";
import { approveProposal } from "@/lib/proposals";
import { requireWorkspace } from "@/lib/tenant";

type RouteContext = {
  params: Promise<{ slug: string; proposalId: string }>;
};

export async function POST(request: Request, context: RouteContext) {
  return apiHandler(request, async (requestId) => {
    const { slug, proposalId } = await context.params;
    const { user, membership, workspace } = await requireWorkspace(slug);
    const body: unknown = await request.json();
    if (typeof body !== "object" || body === null) {
      throw new HttpError(400, "A JSON request body is required");
    }
    const result = await approveProposal({
      workspaceId: workspace.id,
      proposalId,
      actorId: user.id,
      requestId,
      role: membership.role,
      editedPayload: "payload" in body ? body.payload : undefined,
    });
    return Response.json(result);
  });
}
