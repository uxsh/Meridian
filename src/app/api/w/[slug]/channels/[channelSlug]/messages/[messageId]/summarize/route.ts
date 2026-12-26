import { apiHandler } from "@/lib/api";
import {
  estimateTokens,
  getWorkspaceAiProvider,
  recordAiUsage,
} from "@/lib/ai/provider";
import { HttpError } from "@/lib/errors";
import { prisma } from "@/lib/prisma";
import { checkWorkspaceLimitAsync } from "@/lib/rate-limit";
import { requireWorkspace } from "@/lib/tenant";

type RouteContext = {
  params: Promise<{ slug: string; channelSlug: string; messageId: string }>;
};

export async function POST(request: Request, context: RouteContext) {
  return apiHandler(request, async () => {
    const { slug, channelSlug, messageId } = await context.params;
    const { workspace } = await requireWorkspace(slug);
    if (!(await checkWorkspaceLimitAsync(workspace.id, "thread_ai", 20))) {
      throw new HttpError(429, "Thread AI rate limit exceeded");
    }

    const channel = await prisma.channel.findUnique({
      where: { workspaceId_slug: { workspaceId: workspace.id, slug: channelSlug } },
      select: { id: true, name: true },
    });
    if (!channel) throw new HttpError(404, "Channel not found");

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

    const threadMessages = [root, ...replies].map((message) => ({
      authorName: message.author.displayName,
      body: message.body,
      createdAt: message.createdAt,
    }));

    const provider = await getWorkspaceAiProvider(workspace.id);
    const result = await provider.summarizeThreadWithUsage(threadMessages);
    const summary = result.text;

    if (provider.providerType !== "FALLBACK") {
      const hasExactUsage = typeof result.usage?.totalTokens === "number";
      const transcriptText = threadMessages
        .map((message) => `${message.authorName}: ${message.body}`)
        .join("\n");
      const tokensUsed = hasExactUsage
        ? result.usage!.totalTokens!
        : estimateTokens(`${transcriptText}\n${summary}`);
      await recordAiUsage({
        workspaceId: workspace.id,
        provider: provider.providerType,
        model: provider.modelName,
        action: "SUMMARIZE_THREAD",
        tokensEstimate: tokensUsed,
        isEstimated: !hasExactUsage,
      });
    }

    return Response.json({
      summary,
      provider: provider.providerType,
      model: provider.modelName,
      usage: result.usage,
      usageEstimated: typeof result.usage?.totalTokens !== "number",
    });
  });
}
