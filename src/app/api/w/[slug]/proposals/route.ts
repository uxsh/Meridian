import { apiHandler } from "@/lib/api";
import { HttpError } from "@/lib/errors";
import { prisma } from "@/lib/prisma";
import { createProposal } from "@/lib/proposals";
import { checkWorkspaceLimitAsync } from "@/lib/rate-limit";
import { requireRole, requireWorkspace } from "@/lib/tenant";
import { proposalRequestSchema } from "@/lib/validation";

type RouteContext = { params: Promise<{ slug: string }> };

export async function GET(request: Request, context: RouteContext) {
  return apiHandler(request, async () => {
    const { slug } = await context.params;
    const { workspace } = await requireWorkspace(slug);
    const proposals = await prisma.agentProposal.findMany({
      where: { workspaceId: workspace.id },
      orderBy: { createdAt: "desc" },
      take: 100,
    });
    return Response.json({ proposals });
  });
}

export async function POST(request: Request, context: RouteContext) {
  return apiHandler(request, async (requestId) => {
    const { slug } = await context.params;
    const { user, workspace } = await requireRole(slug, ["ADMIN", "MEMBER"]);
    if (!(await checkWorkspaceLimitAsync(workspace.id, "scan", 10))) {
      throw new HttpError(429, "Proposal rate limit exceeded");
    }
    const body: unknown = await request.json();
    const input = proposalRequestSchema.parse(body);
    const proposal = await createProposal({
      ...input,
      workspaceId: workspace.id,
      userId: user.id,
      requestId,
    });
    return Response.json({ proposal }, { status: 201 });
  });
}
