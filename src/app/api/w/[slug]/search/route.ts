import { z } from "zod";
import { apiHandler } from "@/lib/api";
import { searchWorkspace } from "@/lib/ingestion";
import { prisma } from "@/lib/prisma";
import { requireWorkspace } from "@/lib/tenant";

type RouteContext = { params: Promise<{ slug: string }> };

function buildSnippet(text: string, query: string): string {
  const normalized = text.replace(/\s+/g, " ").trim();
  if (normalized.length <= 220) return normalized;
  const idx = normalized.toLowerCase().indexOf(query.toLowerCase());
  if (idx === -1) return `${normalized.slice(0, 217)}…`;
  const start = Math.max(0, idx - 60);
  const end = Math.min(normalized.length, idx + query.length + 140);
  return `${start > 0 ? "…" : ""}${normalized.slice(start, end)}${end < normalized.length ? "…" : ""}`;
}

export async function GET(request: Request, context: RouteContext) {
  return apiHandler(request, async () => {
    const { slug } = await context.params;
    const { workspace } = await requireWorkspace(slug);
    const query = z
      .string()
      .trim()
      .min(1)
      .max(300)
      .parse(new URL(request.url).searchParams.get("q"));

    const [docResults, messageRows] = await Promise.all([
      searchWorkspace(workspace.id, query),
      prisma.message.findMany({
        where: {
          workspaceId: workspace.id,
          deletedAt: null,
          body: { contains: query, mode: "insensitive" },
        },
        orderBy: { createdAt: "desc" },
        take: 15,
        include: {
          channel: { select: { slug: true, name: true } },
          author: { select: { displayName: true } },
        },
      }),
    ]);

    const messageResults = messageRows.map((row) => ({
      chunkId: row.id,
      documentId: row.channelId,
      messageId: row.id,
      channelSlug: row.channel.slug,
      channelName: row.channel.name,
      authorName: row.author.displayName,
      title: `#${row.channel.name} · ${row.author.displayName}`,
      kind: "MESSAGE" as const,
      quote: buildSnippet(row.body, query),
      createdAt: row.createdAt.toISOString(),
    }));

    return Response.json({
      results: [...docResults, ...messageResults],
    });
  });
}
