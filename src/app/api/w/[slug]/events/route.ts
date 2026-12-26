import { apiHandler } from "@/lib/api";
import { HttpError } from "@/lib/errors";
import { prisma } from "@/lib/prisma";
import { touchPresence } from "@/lib/presence";
import { requireWorkspace } from "@/lib/tenant";

type RouteContext = { params: Promise<{ slug: string }> };

function extractMessageId(afterJson: unknown): string | null {
  if (
    typeof afterJson === "object" &&
    afterJson !== null &&
    "messageId" in afterJson &&
    typeof afterJson.messageId === "string"
  ) {
    return afterJson.messageId;
  }
  return null;
}

export async function GET(request: Request, context: RouteContext) {
  return apiHandler(request, async (requestId) => {
    const { slug } = await context.params;
    const { user, workspace } = await requireWorkspace(slug);
    await touchPresence(workspace.id, user.id);
    const lastEventId = request.headers.get("last-event-id");
    let cursor = { createdAt: new Date(0), id: "" };
    if (lastEventId) {
      const separator = lastEventId.indexOf("|");
      const createdAt = new Date(lastEventId.slice(0, separator));
      const id = lastEventId.slice(separator + 1);
      if (separator <= 0 || !id || Number.isNaN(createdAt.getTime())) {
        throw new HttpError(400, "Invalid Last-Event-ID");
      }
      cursor = { createdAt, id };
    } else {
      // Avoid replaying historical backlog on fresh connections without Last-Event-ID.
      cursor = { createdAt: new Date(), id: "" };
    }
    const stream = new ReadableStream<Uint8Array>({
      async start(controller) {
        const encoder = new TextEncoder();
        const deadline = Date.now() + 25_000;
        try {
          while (!request.signal.aborted && Date.now() < deadline) {
            const events = await prisma.auditEvent.findMany({
              where: {
                workspaceId: workspace.id,
                OR: [
                  { createdAt: { gt: cursor.createdAt } },
                  {
                    createdAt: cursor.createdAt,
                    id: { gt: cursor.id },
                  },
                ],
              },
              orderBy: [{ createdAt: "asc" }, { id: "asc" }],
              take: 100,
            });
            const messageIds = events
              .filter((event) => event.action === "MESSAGE_CREATED")
              .map((event) => extractMessageId(event.afterJson))
              .filter((id): id is string => id !== null);

            const messagesById = new Map<
              string,
              {
                id: string;
                channelId: string;
                workspaceId: string;
                authorId: string;
                authorName: string;
                parentId: string | null;
                body: string;
                replyCount: number;
                createdAt: string;
                updatedAt: string;
              }
            >();

            if (messageIds.length > 0) {
              const rows = await prisma.message.findMany({
                where: { id: { in: messageIds }, workspaceId: workspace.id },
                include: {
                  author: { select: { displayName: true } },
                  _count: { select: { replies: true } },
                },
              });
              for (const row of rows) {
                messagesById.set(row.id, {
                  id: row.id,
                  channelId: row.channelId,
                  workspaceId: row.workspaceId,
                  authorId: row.authorId,
                  authorName: row.author.displayName,
                  parentId: row.parentId,
                  body: row.body,
                  replyCount: row._count.replies,
                  createdAt: row.createdAt.toISOString(),
                  updatedAt: row.updatedAt.toISOString(),
                });
              }
            }

            for (const event of events) {
              cursor = { createdAt: event.createdAt, id: event.id };
              const eventId = `${event.createdAt.toISOString()}|${event.id}`;
              controller.enqueue(
                encoder.encode(
                  `id: ${eventId}\nevent: audit\ndata: ${JSON.stringify({
                    id: event.id,
                    action: event.action,
                    createdAt: event.createdAt,
                  })}\n\n`,
                ),
              );
              if (event.action === "MESSAGE_CREATED") {
                const messageId = extractMessageId(event.afterJson);
                const message = messageId ? messagesById.get(messageId) : undefined;
                if (message) {
                  controller.enqueue(
                    encoder.encode(
                      `id: ${eventId}\nevent: message\ndata: ${JSON.stringify(message)}\n\n`,
                    ),
                  );
                }
              }
            }
            if (events.length === 0) {
              controller.enqueue(encoder.encode(": keep-alive\n\n"));
            }
            await touchPresence(workspace.id, user.id);
            await new Promise((resolve) => setTimeout(resolve, 1_500));
          }
        } catch (error) {
          console.error("SSE stream failed", { requestId, workspaceId: workspace.id, error });
        } finally {
          if (!request.signal.aborted) controller.close();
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
  });
}
