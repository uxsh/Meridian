import { z } from "zod";
import { apiHandler } from "@/lib/api";
import { HttpError } from "@/lib/errors";
import { approveProposal } from "@/lib/proposals";
import { requireWorkspace } from "@/lib/tenant";

type RouteContext = {
  params: Promise<{ slug: string; proposalId: string }>;
};

const approveBodySchema = z.object({
  payload: z.unknown().optional(),
  stepIds: z.array(z.string().min(1)).max(20).optional(),
  stepAction: z
    .object({
      stepId: z.string().min(1),
      decision: z.enum(["APPROVED", "REJECTED"]),
    })
    .optional(),
});

export async function POST(request: Request, context: RouteContext) {
  return apiHandler(request, async (requestId) => {
    const { slug, proposalId } = await context.params;
    const { user, membership, workspace } = await requireWorkspace(slug);
    const body: unknown = await request.json();
    if (typeof body !== "object" || body === null) {
      throw new HttpError(400, "A JSON request body is required");
    }
    const parsed = approveBodySchema.parse(body);
    const result = await approveProposal({
      workspaceId: workspace.id,
      proposalId,
      actorId: user.id,
      requestId,
      role: membership.role,
      editedPayload: parsed.payload,
      stepIds: parsed.stepIds,
      stepAction: parsed.stepAction,
    });
    return Response.json(result);
  });
}
