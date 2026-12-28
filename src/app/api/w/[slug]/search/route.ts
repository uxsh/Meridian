import { z } from "zod";
import { apiHandler } from "@/lib/api";
import { accessibleChannelsWhere } from "@/lib/channel-access";
import { channelDisplayName, parseSearchQuery } from "@/lib/channels";
import { searchWorkspace } from "@/lib/ingestion";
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

    const docResultsPromise =
      wantDocs && parsed.text && !parsed.inChannel && !parsed.fromUser
        ? searchWorkspace(workspace.id, parsed.text)
        : Promise.resolve([]);

    const messageResultsPromise = wantMessages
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
              ? channels.filter(
                  (ch) =>
                    ch.slug.toLowerCase() === parsed.inChannel ||
                    ch.name.toLowerCase().includes(parsed.inChannel!),
                )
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
                channelId: { in: matchingChannels.map((ch) => ch.id) },
                ...(parsed.text
                  ? { body: { contains: parsed.text, mode: "insensitive" as const } }
                  : {}),
              },
              orderBy: { createdAt: "desc" },
              take: 30,
              include: {
                author: { select: { displayName: true } },
              },
            });

            const filtered = parsed.fromUser
              ? rows.filter((row) =>
                  row.author.displayName.toLowerCase().includes(parsed.fromUser!),
                )
              : rows;

            return filtered.slice(0, 15).map((row) => {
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
                createdAt: row.createdAt.toISOString(),
              };
            });
          })
      : Promise.resolve([]);

    const [docResults, messageResults] = await Promise.all([
      docResultsPromise,
      messageResultsPromise,
    ]);

    return Response.json({
      results: [...docResults, ...messageResults],
      filters: parsed,
    });
  });
}
