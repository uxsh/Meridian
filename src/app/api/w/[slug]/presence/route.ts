import { apiHandler } from "@/lib/api";
import { listOnlineUserIds, touchPresence } from "@/lib/presence";
import { requireWorkspace } from "@/lib/tenant";

type RouteContext = { params: Promise<{ slug: string }> };

export async function GET(request: Request, context: RouteContext) {
  return apiHandler(request, async () => {
    const { slug } = await context.params;
    const { user, workspace } = await requireWorkspace(slug);
    await touchPresence(workspace.id, user.id);
    const onlineUserIds = await listOnlineUserIds(workspace.id);
    return Response.json({ onlineUserIds });
  });
}
