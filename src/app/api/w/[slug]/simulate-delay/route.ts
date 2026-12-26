import { apiHandler } from "@/lib/api";
import { HttpError } from "@/lib/errors";
import { prisma } from "@/lib/prisma";
import { checkWorkspaceLimitAsync } from "@/lib/rate-limit";
import { requireRole } from "@/lib/tenant";

type RouteContext = { params: Promise<{ slug: string }> };

export async function POST(request: Request, context: RouteContext) {
  return apiHandler(request, async (requestId) => {
    const { slug } = await context.params;
    const { user, workspace } = await requireRole(slug, ["ADMIN", "MEMBER"]);
    if (!(await checkWorkspaceLimitAsync(workspace.id, "scan", 10))) {
      throw new HttpError(429, "Simulation rate limit exceeded");
    }
    await new Promise((resolve) => setTimeout(resolve, 1800));
    const event = await prisma.auditEvent.create({
      data: {
        workspaceId: workspace.id,
        actorType: "SYSTEM",
        actorId: user.id,
        requestId,
        action: "BACKEND_DELAY_SIMULATED",
        afterJson: { delayMs: 1800 },
      },
    });
    return Response.json({ ok: true, eventId: event.id });
  });
}
