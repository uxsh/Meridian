import { apiHandler } from "@/lib/api";
import { listAccessibleChannelIds } from "@/lib/channel-access";
import { aggregateReactions } from "@/lib/channels";
import { HttpError } from "@/lib/errors";
import {
  subscribeWorkspaceEvents,
  type WorkspaceEventPayload,
} from "@/lib/events";
import { prisma } from "@/lib/prisma";
import { touchPresence } from "@/lib/presence";
import { maybeTriggerSchedulerTick } from "@/lib/scheduler";
import { requireWorkspace } from "@/lib/tenant";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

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
    maybeTriggerSchedulerTick(workspace.id);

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

    const accessibleChannelIds = await listAccessibleChannelIds(workspace.id, user.id);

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

        const emitPayload = async (event: WorkspaceEventPayload) => {
          if (seenIds.has(event.id)) return;
          seenIds.add(event.id);
          const eventId = `${event.createdAt}|${event.id}`;

          const targetChannelId =
            event.channelId ??
            event.message?.channelId ??
            event.deletedMessage?.channelId ??
            event.reactionUpdate?.channelId ??
            event.pinUpdate?.channelId ??
            event.typing?.channelId ??
            event.channelUpdate?.channelId;

          if (targetChannelId && !accessibleChannelIds.has(targetChannelId)) {
            // Re-check membership once in case user was just added to a private channel/DM.
            const refreshed = await listAccessibleChannelIds(workspace.id, user.id);
            accessibleChannelIds.clear();
            for (const id of refreshed) accessibleChannelIds.add(id);
            if (!accessibleChannelIds.has(targetChannelId)) {
              return;
            }
          }

          if (event.action === "TYPING" && event.typing) {
            if (event.typing.userId !== user.id) {
              safeEnqueue(formatSseEvent(eventId, "typing", event.typing));
            }
            return;
          }

          if (event.action === "REMINDER_DUE" && event.reminder) {
            if (event.reminder.userId === user.id) {
              safeEnqueue(formatSseEvent(eventId, "reminder", event.reminder));
            }
            return;
          }

          if (event.action === "CHANNEL_UPDATED" && event.channelUpdate) {
            safeEnqueue(formatSseEvent(eventId, "channel_updated", event.channelUpdate));
          }

          if (event.action === "DOCUMENT_CRDT_UPDATED" && event.documentUpdate) {
            safeEnqueue(formatSseEvent(eventId, "document_crdt_updated", event.documentUpdate));
            return;
          }

          if (event.action === "DOCUMENT_SCAN_UPDATED" && event.documentScan) {
            safeEnqueue(formatSseEvent(eventId, "document_scan_updated", event.documentScan));
            return;
          }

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
          } else if (event.action === "REACTION_UPDATED" && event.reactionUpdate) {
            safeEnqueue(
              formatSseEvent(eventId, "reaction_updated", {
                messageId: event.reactionUpdate.messageId,
                channelId: event.reactionUpdate.channelId,
                reactions: aggregateReactions(event.reactionUpdate.reactions, user.id),
              }),
            );
          } else if (event.action === "PIN_UPDATED" && event.pinUpdate) {
            safeEnqueue(formatSseEvent(eventId, "pin_updated", event.pinUpdate));
          }
        };

        const unsubscribe = subscribeWorkspaceEvents(workspace.id, (event) => {
          void emitPayload(event);
        });

        let lastPresenceTouch = Date.now();
        const heartbeatTimer = setInterval(() => {
          safeEnqueue(": keep-alive\n\n");
          maybeTriggerSchedulerTick(workspace.id);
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

        safeEnqueue(": connected\n\n");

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
                  reactions: { select: { emoji: true, userId: true } },
                  _count: { select: { replies: { where: { deletedAt: null } } } },
                },
              });
              for (const row of rows) {
                if (!accessibleChannelIds.has(row.channelId)) continue;
                messagesById.set(row.id, {
                  id: row.id,
                  channelId: row.channelId,
                  workspaceId: row.workspaceId,
                  authorId: row.authorId,
                  authorName: row.author.displayName,
                  parentId: row.parentId,
                  body: row.body,
                  replyCount: row._count.replies,
                  pinnedAt: row.pinnedAt?.toISOString() ?? null,
                  pinnedById: row.pinnedById ?? null,
                  reactions: aggregateReactions(row.reactions, user.id),
                  editedAt: row.editedAt?.toISOString() ?? null,
                  createdAt: row.createdAt.toISOString(),
                  updatedAt: row.updatedAt.toISOString(),
                });
              }
            }

            for (const event of missed) {
              const messageId = extractMessageId(event.afterJson);
              const msg = messageId ? messagesById.get(messageId) : undefined;
              if (event.action === "MESSAGE_CREATED" && !msg) continue;
              await emitPayload({
                id: event.id,
                action: event.action,
                createdAt: event.createdAt.toISOString(),
                channelId: msg?.channelId,
                message: msg,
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
