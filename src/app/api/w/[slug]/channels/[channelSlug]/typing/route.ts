import { apiHandler } from "@/lib/api";
import { getAccessibleChannel } from "@/lib/channel-access";
import { publishWorkspaceEvent } from "@/lib/events";
import { checkWorkspaceLimitAsync } from "@/lib/rate-limit";
import { requireWorkspace } from "@/lib/tenant";

type RouteContext = { params: Promise<{ slug: string; channelSlug: string }> };

export async function POST(request: Request, context: RouteContext) {
  return apiHandler(request, async () => {
    const { slug, channelSlug } = await context.params;
    const { user, workspace } = await requireWorkspace(slug);
    if (!(await checkWorkspaceLimitAsync(workspace.id, "typing", 240))) {
      return Response.json({ ok: true });
    }
    const channel = await getAccessibleChannel(workspace.id, channelSlug, user.id);

    await publishWorkspaceEvent(workspace.id, {
      id: `typing-${channel.id}-${user.id}-${Date.now()}`,
      action: "TYPING",
      createdAt: new Date().toISOString(),
      channelId: channel.id,
      typing: {
        channelId: channel.id,
        userId: user.id,
        displayName: user.displayName,
      },
    });

    return Response.json({ ok: true });
  });
}
