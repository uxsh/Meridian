import { WorkspaceRole } from "@prisma/client";
import { z } from "zod";
import { apiHandler } from "@/lib/api";
import {
  applyCrdtDocumentUpdate,
  loadCrdtDocumentState,
} from "@/lib/crdt";
import { requireRole, requireWorkspace } from "@/lib/tenant";

type RouteContext = { params: Promise<{ slug: string; documentId: string }> };

const crdtPostSchema = z.object({
  updateBase64: z.string().min(1).max(2_000_000).optional(),
  plainText: z.string().max(250_000).optional(),
});

export async function GET(request: Request, context: RouteContext) {
  return apiHandler(request, async () => {
    const { slug, documentId } = await context.params;
    const { workspace } = await requireWorkspace(slug);
    const state = await loadCrdtDocumentState(workspace.id, documentId);
    return Response.json(state);
  });
}

export async function POST(request: Request, context: RouteContext) {
  return apiHandler(request, async (requestId) => {
    const { slug, documentId } = await context.params;
    const { user, workspace } = await requireRole(slug, [
      WorkspaceRole.ADMIN,
      WorkspaceRole.MEMBER,
    ]);
    const body: unknown = await request.json();
    const input = crdtPostSchema.parse(body);

    const updated = await applyCrdtDocumentUpdate({
      workspaceId: workspace.id,
      documentId,
      actorId: user.id,
      requestId,
      updateBase64: input.updateBase64,
      plainText: input.plainText,
    });

    return Response.json(updated);
  });
}
