import { apiHandler } from "@/lib/api";
import { HttpError } from "@/lib/errors";
import {
  subscribeWorkspaceEvents,
  type WorkspaceEventPayload,
} from "@/lib/events";
import { prisma } from "@/lib/prisma";
import { touchPresence } from "@/lib/presence";
import { requireWorkspace } from "@/lib/tenant";

type RouteContext = { params: Promise<{ slug: string }> };

const HEARTBEAT_INTERVAL_MS = 15_000;
const PRESENCE_INTERVAL_MS = 25_000;
const STREAM_MAX_LIFETIME_MS = 55_000;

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

function formatSseEvent(
  eventId: string,
  eventName: string,
  data: unknown,
): string {
  return `id: ${eventId}\nevent: ${eventName}\ndata: ${JSON.stringify(data)}\n\n`;
}

export async function GET(request: Request, context: RouteContext) {
  return apiHandler(request, async (requestId) => {
    const { slug } = await context.params;
    const { user, workspace } = await requireWorkspace(slug);
    await touchPresence(workspace.id, user.id);

    const lastEventId = request.headers.get("last-event-id");
    let catchUpCursor: { createdAt: Date; id: string } | null = null;
    if (lastEventId) {
      const separator = lastEventId.indexOf("|");
      const createdAt = new Date(lastEventId.slice(0, separator));
      const id = lastEventId.slice(separator + 1);
      if (separator <= 0 || !id || Number.isNaN(createdAt.getTime())) {
        throw new HttpError(400, "Invalid Last-Event-ID");
      }
      catchUpCursor = { createdAt, id };
    }

    const stream = new ReadableStream<Uint8Array>({
      async start(controller) {
        const encoder = new TextEncoder();
        let closed = false;
        const seenIds = new Set<string>();

        const safeEnqueue = (chunk: string) => {
          if (closed || request.signal.aborted) return;
          try {
            controller.enqueue(encoder.encode(chunk));
          } catch {
            closed = true;
          }
        };

        const emitPayload = (event: WorkspaceEventPayload) => {
          if (seenIds.has(event.id)) return;
          seenIds.add(event.id);
          const eventId = `${event.createdAt}|${event.id}`;
          safeEnqueue(
            formatSseEvent(eventId, "audit", {
              id: event.id,
              action: event.action,
              createdAt: event.createdAt,
            }),
          );
          if (event.action === "MESSAGE_CREATED" && event.message) {
            safeEnqueue(formatSseEvent(eventId, "message", event.message));
          } else if (event.action === "MESSAGE_UPDATED" && event.message) {
            safeEnqueue(formatSseEvent(eventId, "message_updated", event.message));
          } else if (event.action === "MESSAGE_DELETED" && event.deletedMessage) {
            safeEnqueue(
              formatSseEvent(eventId, "message_deleted", event.deletedMessage),
            );
          }
        };

        const unsubscribe = subscribeWorkspaceEvents(workspace.id, (event) => {
          emitPayload(event);
        });

        let lastPresenceTouch = Date.now();
        const heartbeatTimer = setInterval(() => {
          safeEnqueue(": keep-alive\n\n");
          if (Date.now() - lastPresenceTouch >= PRESENCE_INTERVAL_MS) {
            lastPresenceTouch = Date.now();
            void touchPresence(workspace.id, user.id);
          }
        }, HEARTBEAT_INTERVAL_MS);

        const cleanup = () => {
          if (closed) return;
          closed = true;
          clearInterval(heartbeatTimer);
          clearTimeout(lifetimeTimer);
          unsubscribe();
          try {
            controller.close();
          } catch {
            // Stream already closed by consumer.
          }
        };

        const lifetimeTimer = setTimeout(cleanup, STREAM_MAX_LIFETIME_MS);
        request.signal.addEventListener("abort", cleanup, { once: true });

        // Send initial comment so headers flush immediately.
        safeEnqueue(": connected\n\n");

        // Catch-up query runs only once on reconnect when Last-Event-ID is provided.
        if (catchUpCursor) {
          try {
            const missed = await prisma.auditEvent.findMany({
              where: {
                workspaceId: workspace.id,
                OR: [
                  { createdAt: { gt: catchUpCursor.createdAt } },
                  {
                    createdAt: catchUpCursor.createdAt,
                    id: { gt: catchUpCursor.id },
                  },
                ],
              },
              orderBy: [{ createdAt: "asc" }, { id: "asc" }],
              take: 100,
            });
            const messageIds = missed
              .filter((event) => event.action === "MESSAGE_CREATED")
              .map((event) => extractMessageId(event.afterJson))
              .filter((id): id is string => id !== null);

            const messagesById = new Map<string, WorkspaceEventPayload["message"]>();
            if (messageIds.length > 0) {
              const rows = await prisma.message.findMany({
                where: {
                  id: { in: messageIds },
                  workspaceId: workspace.id,
                  deletedAt: null,
                },
                include: {
                  author: { select: { displayName: true } },
                  _count: { select: { replies: { where: { deletedAt: null } } } },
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
                  editedAt: row.editedAt?.toISOString() ?? null,
                  createdAt: row.createdAt.toISOString(),
                  updatedAt: row.updatedAt.toISOString(),
                });
              }
            }

            for (const event of missed) {
              const messageId = extractMessageId(event.afterJson);
              emitPayload({
                id: event.id,
                action: event.action,
                createdAt: event.createdAt.toISOString(),
                message: messageId ? messagesById.get(messageId) : undefined,
              });
            }
          } catch (error) {
            console.error("SSE catch-up query failed", {
              requestId,
              workspaceId: workspace.id,
              error,
            });
          }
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
