import { apiHandler } from "@/lib/api";
import { HttpError } from "@/lib/errors";
import { ingestDocument } from "@/lib/ingestion";
import { enqueue } from "@/lib/queue";
import { checkWorkspaceLimitAsync } from "@/lib/rate-limit";
import { requireRole } from "@/lib/tenant";
import { ingestSchema } from "@/lib/validation";

type RouteContext = { params: Promise<{ slug: string }> };

export async function POST(request: Request, context: RouteContext) {
  return apiHandler(request, async (requestId) => {
    const { slug } = await context.params;
    const { user, workspace } = await requireRole(slug, ["ADMIN", "MEMBER"]);
    if (!(await checkWorkspaceLimitAsync(workspace.id, "ingest"))) {
      throw new HttpError(429, "Ingestion rate limit exceeded");
    }
    const body: unknown = await request.json();
    const input = ingestSchema.parse(body);
    const result = await ingestDocument({
      ...input,
      workspaceId: workspace.id,
      actorId: user.id,
      requestId,
    });
    if (!result.duplicate) {
      await enqueue({
        workspaceId: workspace.id,
        jobType: "SCAN",
        payload: { documentId: result.document.id },
        requestId,
      });
    }
    console.info("Document ingestion completed", {
      requestId,
      workspaceId: workspace.id,
      actorId: user.id,
      documentId: result.document.id,
      duplicate: result.duplicate,
    });
    return Response.json(result, { status: result.duplicate ? 200 : 201 });
  });
}
