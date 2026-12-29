import { randomUUID } from "node:crypto";
import { WorkspaceRole } from "@prisma/client";
import { apiHandler } from "@/lib/api";
import { getAccessibleChannel } from "@/lib/channel-access";
import { formatThreadPrompt } from "@/lib/channels";
import { HttpError } from "@/lib/errors";
import { prisma } from "@/lib/prisma";
import { createProposal } from "@/lib/proposals";
import { checkWorkspaceLimitAsync } from "@/lib/rate-limit";
import { requireRole } from "@/lib/tenant";

type RouteContext = {
  params: Promise<{ slug: string; channelSlug: string; messageId: string }>;
};

export async function POST(request: Request, context: RouteContext) {
  return apiHandler(request, async (requestId) => {
    const { slug, channelSlug, messageId } = await context.params;
    const { user, workspace } = await requireRole(slug, [
      WorkspaceRole.ADMIN,
      WorkspaceRole.MEMBER,
    ]);
    if (!(await checkWorkspaceLimitAsync(workspace.id, "thread_ai", 20))) {
      throw new HttpError(429, "Thread AI rate limit exceeded");
    }

    let multiStep = false;
    if (request.headers.get("content-length") !== "0") {
      try {
        const body = (await request.json()) as { multiStep?: boolean };
        multiStep = Boolean(body?.multiStep);
      } catch {
        multiStep = false;
      }
    }

    const channel = await getAccessibleChannel(workspace.id, channelSlug, user.id);

    const root = await prisma.message.findFirst({
      where: {
        id: messageId,
        channelId: channel.id,
        workspaceId: workspace.id,
        deletedAt: null,
      },
      include: { author: { select: { displayName: true } } },
    });
    if (!root) throw new HttpError(404, "Thread not found");

    const replies = await prisma.message.findMany({
      where: {
        parentId: root.id,
        channelId: channel.id,
        workspaceId: workspace.id,
        deletedAt: null,
      },
      orderBy: { createdAt: "asc" },
      include: { author: { select: { displayName: true } } },
    });

    const prompt = formatThreadPrompt(
      channel.name,
      [root, ...replies].map((message) => ({
        authorName: message.author.displayName,
        body: message.body,
      })),
    ).slice(0, 4000);

    // Always creates a PENDING proposal for human approval in /inbox; never mutates tasks directly.
    const proposal = await createProposal({
      workspaceId: workspace.id,
      userId: user.id,
      prompt,
      idempotencyKey: `thread-${root.id}-${randomUUID().slice(0, 8)}`,
      requestId,
      multiStep,
    });

    return Response.json({ proposal }, { status: 201 });
  });
}
