import { z } from "zod";
import { apiHandler } from "@/lib/api";
import { accessibleChannelsWhere } from "@/lib/channel-access";
import { channelDisplayName, parseSearchQuery } from "@/lib/channels";
import { searchWorkspace } from "@/lib/ingestion";
import { rankTextRelevance, trigramSimilarity } from "@/lib/mentions";
import { prisma } from "@/lib/prisma";
import { requireWorkspace } from "@/lib/tenant";

type RouteContext = { params: Promise<{ slug: string }> };

function buildSnippet(text: string, query: string): string {
  const normalized = text.replace(/\s+/g, " ").trim();
  if (normalized.length <= 220) return normalized;
  if (!query) return `${normalized.slice(0, 217)}…`;
  const idx = normalized.toLowerCase().indexOf(query.toLowerCase());
  if (idx === -1) return `${normalized.slice(0, 217)}…`;
  const start = Math.max(0, idx - 60);
  const end = Math.min(normalized.length, idx + query.length + 140);
  return `${start > 0 ? "…" : ""}${normalized.slice(start, end)}${end < normalized.length ? "…" : ""}`;
}

export async function GET(request: Request, context: RouteContext) {
  return apiHandler(request, async () => {
    const { slug } = await context.params;
    const { user, workspace } = await requireWorkspace(slug);
    const rawQuery = z
      .string()
      .trim()
      .min(1)
      .max(300)
      .parse(new URL(request.url).searchParams.get("q"));

    const parsed = parseSearchQuery(rawQuery);
    const wantDocs = !parsed.kind || parsed.kind === "doc";
    const wantMessages = !parsed.kind || parsed.kind === "message";
    const wantSaved = parsed.kind === "saved";

    const savedRowsPromise = prisma.savedItem.findMany({
      where: { workspaceId: workspace.id, userId: user.id },
      select: { messageId: true, documentId: true, note: true },
    });

    const docResultsPromise =
      (wantDocs || wantSaved) && (parsed.text || wantSaved) && !parsed.inChannel && !parsed.fromUser
        ? parsed.text
          ? searchWorkspace(workspace.id, parsed.text)
          : prisma.workspaceDocument
              .findMany({
                where: { workspaceId: workspace.id },
                include: { chunks: { orderBy: { ordinal: "asc" }, take: 1 } },
                take: 20,
              })
              .then((docs) =>
                docs.map((doc) => ({
                  chunkId: doc.chunks[0]?.id ?? doc.id,
                  documentId: doc.id,
                  title: doc.title,
                  kind: doc.kind,
                  quote: doc.chunks[0]?.content.slice(0, 220) ?? doc.fileName ?? "",
                })),
              )
        : Promise.resolve([]);

    const messageResultsPromise =
      wantMessages || wantSaved
        ? prisma.channel
            .findMany({
              where: accessibleChannelsWhere(workspace.id, user.id),
              include: {
                members: {
                  include: { user: { select: { id: true, displayName: true } } },
                },
              },
            })
            .then(async (channels) => {
              const matchingChannels = parsed.inChannel
                ? channels.filter((ch) => {
                    const target = parsed.inChannel!;
                    return (
                      ch.slug.toLowerCase() === target ||
                      ch.name.toLowerCase().includes(target) ||
                      trigramSimilarity(ch.slug, target) >= 0.35 ||
                      trigramSimilarity(ch.name, target) >= 0.35
                    );
                  })
                : channels;
              if (matchingChannels.length === 0) return [];
              const channelMap = new Map(
                matchingChannels.map((ch) => [
                  ch.id,
                  {
                    slug: ch.slug,
                    isDirect: ch.isDirect,
                    label: channelDisplayName(
                      {
                        name: ch.name,
                        isDirect: ch.isDirect,
                        members: ch.members.map((m) => ({
                          userId: m.user.id,
                          displayName: m.user.displayName,
                        })),
                      },
                      user.id,
                    ),
                  },
                ]),
              );

              const rows = await prisma.message.findMany({
                where: {
                  workspaceId: workspace.id,
                  deletedAt: null,
                  OR: [{ deliverAt: null }, { deliveredAt: { not: null } }],
                  channelId: { in: matchingChannels.map((ch) => ch.id) },
                },
                orderBy: { createdAt: "desc" },
                take: 150,
                include: {
                  author: { select: { displayName: true } },
                },
              });

              const savedRows = await savedRowsPromise;
              const savedMsgIds = new Set(
                savedRows.map((s) => s.messageId).filter((id): id is string => Boolean(id)),
              );

              const filtered = rows
                .filter((row) => (wantSaved ? savedMsgIds.has(row.id) : true))
                .filter((row) => {
                  if (!parsed.fromUser) return true;
                  const target = parsed.fromUser;
                  const authorLower = row.author.displayName.toLowerCase();
                  return authorLower.includes(target) || trigramSimilarity(authorLower, target) >= 0.35;
                })
                .map((row) => ({
                  row,
                  score: parsed.text ? rankTextRelevance(row.body, parsed.text) : 1,
                }))
                .filter((item) => (!parsed.text ? true : item.score >= 0.25))
                .sort((a, b) =>
                  b.score !== a.score
                    ? b.score - a.score
                    : b.row.createdAt.getTime() - a.row.createdAt.getTime(),
                );

              return filtered.slice(0, 15).map(({ row, score }) => {
                const ch = channelMap.get(row.channelId);
                const prefix = ch?.isDirect ? "" : "#";
                return {
                  chunkId: row.id,
                  documentId: row.channelId,
                  messageId: row.id,
                  channelSlug: ch?.slug ?? "",
                  channelName: ch?.label ?? "",
                  authorName: row.author.displayName,
                  title: `${prefix}${ch?.label ?? "channel"} · ${row.author.displayName}`,
                  kind: "MESSAGE" as const,
                  quote: buildSnippet(row.body, parsed.text),
                  saved: savedMsgIds.has(row.id),
                  score,
                  createdAt: row.createdAt.toISOString(),
                };
              });
            })
        : Promise.resolve([]);

    const [savedRows, docResults, messageResults] = await Promise.all([
      savedRowsPromise,
      docResultsPromise,
      messageResultsPromise,
    ]);

    const savedDocIds = new Set(
      savedRows.map((s) => s.documentId).filter((id): id is string => Boolean(id)),
    );
    const enrichedDocs = docResults
      .filter((doc) => (wantSaved ? savedDocIds.has(doc.documentId) : true))
      .map((doc) => ({
        ...doc,
        saved: savedDocIds.has(doc.documentId),
      }));

    return Response.json({
      results: [...enrichedDocs, ...messageResults],
      filters: parsed,
    });
  });
}
