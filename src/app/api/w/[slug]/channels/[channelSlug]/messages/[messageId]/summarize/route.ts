import { apiHandler } from "@/lib/api";
import {
  checkWorkspaceAiBudget,
  estimateTokens,
  getWorkspaceAiProvider,
  recordAiUsage,
} from "@/lib/ai/provider";
import type { AiTokenUsage } from "@/lib/ai/types";
import { getAccessibleChannel } from "@/lib/channel-access";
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
    const { user, workspace } = await requireWorkspace(slug);
    if (!(await checkWorkspaceLimitAsync(workspace.id, "thread_ai", 20))) {
      throw new HttpError(429, "Thread AI rate limit exceeded");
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

    const threadMessages = [root, ...replies].map((message) => ({
      authorName: message.author.displayName,
      body: message.body,
      createdAt: message.createdAt,
    }));

    const transcriptText = threadMessages
      .map((message) => `${message.authorName}: ${message.body}`)
      .join("\n");
    const estimatedInputTokens = estimateTokens(transcriptText);

    await checkWorkspaceAiBudget(workspace.id, estimatedInputTokens);

    const url = new URL(request.url);
    const wantsStream =
      url.searchParams.get("stream") === "1" ||
      (request.headers.get("accept") ?? "").includes("text/event-stream");

    const provider = await getWorkspaceAiProvider(workspace.id);

    if (wantsStream && typeof provider.summarizeThreadStream === "function") {
      const encoder = new TextEncoder();
      const stream = new ReadableStream({
        async start(controller) {
          let accumulated = "";
          let usage: AiTokenUsage | undefined;
          let resolvedModel = provider.modelName;
          try {
            for await (const chunk of provider.summarizeThreadStream!(threadMessages)) {
              if (chunk.model) resolvedModel = chunk.model;
              if (chunk.delta) {
                accumulated += chunk.delta;
                controller.enqueue(
                  encoder.encode(
                    `event: delta\ndata: ${JSON.stringify({ delta: chunk.delta })}\n\n`,
                  ),
                );
              }
              if (chunk.usage) usage = chunk.usage;
            }

            const hasExactUsage = typeof usage?.totalTokens === "number";
            const tokensUsed = hasExactUsage
              ? usage!.totalTokens!
              : estimateTokens(`${transcriptText}\n${accumulated}`);
            if (provider.providerType !== "FALLBACK") {
              await recordAiUsage({
                workspaceId: workspace.id,
                provider: provider.providerType,
                model: resolvedModel || provider.modelName || "configured-model",
                action: "SUMMARIZE_THREAD",
                tokensEstimate: tokensUsed,
                isEstimated: !hasExactUsage,
              });
            }

            controller.enqueue(
              encoder.encode(
                `event: done\ndata: ${JSON.stringify({
                  summary: accumulated,
                  provider: provider.providerType,
                  model: resolvedModel,
                  usage,
                  usageEstimated: !hasExactUsage,
                })}\n\n`,
              ),
            );
          } catch (error) {
            controller.enqueue(
              encoder.encode(
                `event: error\ndata: ${JSON.stringify({
                  error: error instanceof Error ? error.message : "Streaming summary failed",
                })}\n\n`,
              ),
            );
          } finally {
            controller.close();
          }
        },
      });

      return new Response(stream, {
        headers: {
          "content-type": "text/event-stream; charset=utf-8",
          "cache-control": "no-cache, no-transform",
          connection: "keep-alive",
        },
      });
    }

    const result = await provider.summarizeThreadWithUsage(threadMessages);
    const summary = result.text;

    if (provider.providerType !== "FALLBACK") {
      const hasExactUsage = typeof result.usage?.totalTokens === "number";
      const tokensUsed = hasExactUsage
        ? result.usage!.totalTokens!
        : estimateTokens(`${transcriptText}\n${summary}`);
      await recordAiUsage({
        workspaceId: workspace.id,
        provider: provider.providerType,
        model: provider.modelName || "configured-model",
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
