import { apiHandler } from "@/lib/api";
import { HttpError } from "@/lib/errors";
import { prisma } from "@/lib/prisma";
import { requireWorkspace } from "@/lib/tenant";

type RouteContext = { params: Promise<{ slug: string; channelSlug: string }> };

export async function POST(request: Request, context: RouteContext) {
  return apiHandler(request, async () => {
    const { slug, channelSlug } = await context.params;
    const { user, workspace } = await requireWorkspace(slug);

    const channel = await prisma.channel.findUnique({
      where: {
        workspaceId_slug: { workspaceId: workspace.id, slug: channelSlug },
      },
      select: { id: true },
    });
    if (!channel) throw new HttpError(404, "Channel not found");

    const now = new Date();
    const state = await prisma.channelReadState.upsert({
      where: {
        channelId_userId: { channelId: channel.id, userId: user.id },
      },
      create: {
        workspaceId: workspace.id,
        channelId: channel.id,
        userId: user.id,
        lastReadAt: now,
      },
      update: {
        lastReadAt: now,
      },
    });

    return Response.json({
      ok: true,
      lastReadAt: state.lastReadAt.toISOString(),
    });
  });
}
