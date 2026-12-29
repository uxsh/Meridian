import { z } from "zod";
import { apiHandler } from "@/lib/api";
import {
  listDocumentPresence,
  listOnlineUserIds,
  touchPresence,
} from "@/lib/presence";
import { requireWorkspace } from "@/lib/tenant";

type RouteContext = { params: Promise<{ slug: string }> };

const heartbeatSchema = z.object({
  channelId: z.string().trim().min(1).optional(),
  documentId: z.string().trim().min(1).optional(),
  cursorPos: z.number().int().min(0).max(1_000_000).optional(),
});

export async function GET(request: Request, context: RouteContext) {
  return apiHandler(request, async () => {
    const { slug } = await context.params;
    const { user, workspace } = await requireWorkspace(slug);
    const url = new URL(request.url);
    const documentId = url.searchParams.get("documentId")?.trim() || undefined;

    await touchPresence(workspace.id, user.id, {
      documentId,
      displayName: user.displayName,
    });

    const [onlineUserIds, documentCursors] = await Promise.all([
      listOnlineUserIds(workspace.id),
      documentId ? listDocumentPresence(workspace.id, documentId) : Promise.resolve([]),
    ]);

    return Response.json({ onlineUserIds, documentCursors });
  });
}

export async function POST(request: Request, context: RouteContext) {
  return apiHandler(request, async () => {
    const { slug } = await context.params;
    const { user, workspace } = await requireWorkspace(slug);
    const body: unknown = await request.json().catch(() => ({}));
    const input = heartbeatSchema.parse(body);

    await touchPresence(workspace.id, user.id, {
      channelId: input.channelId,
      documentId: input.documentId,
      cursorPos: input.cursorPos,
      displayName: user.displayName,
    });

    const [onlineUserIds, documentCursors] = await Promise.all([
      listOnlineUserIds(workspace.id),
      input.documentId
        ? listDocumentPresence(workspace.id, input.documentId)
        : Promise.resolve([]),
    ]);

    return Response.json({ onlineUserIds, documentCursors });
  });
}
