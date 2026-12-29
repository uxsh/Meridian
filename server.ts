import { createServer } from "node:http";
import type { Duplex } from "node:stream";
import next from "next";
import { WebSocket, WebSocketServer } from "ws";
import { authenticateSessionToken } from "./src/lib/auth";
import { listAccessibleChannelIds } from "./src/lib/channel-access";
import { aggregateReactions } from "./src/lib/channels";
import {
  subscribeWorkspaceEvents,
  type WorkspaceEventPayload,
} from "./src/lib/events";
import { prisma } from "./src/lib/prisma";
import { touchPresence } from "./src/lib/presence";

const dev = process.env.NODE_ENV !== "production";
const hostname = process.env.HOST || "0.0.0.0";
const port = Number(process.env.PORT || 3000);

function parseCookieHeader(rawHeader: string | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  if (!rawHeader) return out;
  for (const part of rawHeader.split(";")) {
    const idx = part.indexOf("=");
    if (idx <= 0) continue;
    const key = part.slice(0, idx).trim();
    const val = decodeURIComponent(part.slice(idx + 1).trim());
    out[key] = val;
  }
  return out;
}

function mapActionToFrame(
  event: WorkspaceEventPayload,
  currentUserId: string,
): { event: string; data: unknown } | null {
  switch (event.action) {
    case "MESSAGE_CREATED":
      return event.message ? { event: "message", data: event.message } : null;
    case "MESSAGE_UPDATED":
      return event.message ? { event: "message_updated", data: event.message } : null;
    case "MESSAGE_DELETED":
      return event.deletedMessage
        ? { event: "message_deleted", data: event.deletedMessage }
        : null;
    case "REACTION_UPDATED":
      return event.reactionUpdate
        ? {
            event: "reaction_updated",
            data: {
              messageId: event.reactionUpdate.messageId,
              channelId: event.reactionUpdate.channelId,
              reactions: aggregateReactions(
                event.reactionUpdate.reactions,
                currentUserId,
              ),
            },
          }
        : null;
    case "PIN_UPDATED":
      return event.pinUpdate ? { event: "pin_updated", data: event.pinUpdate } : null;
    case "TYPING":
      if (event.typing && event.typing.userId !== currentUserId) {
        return { event: "typing", data: event.typing };
      }
      return null;
    case "REMINDER_DUE":
      if (event.reminder && event.reminder.userId === currentUserId) {
        return { event: "reminder", data: event.reminder };
      }
      return null;
    case "CHANNEL_UPDATED":
      return event.channelUpdate
        ? { event: "channel_updated", data: event.channelUpdate }
        : null;
    case "DOCUMENT_CRDT_UPDATED":
      return event.documentUpdate
        ? { event: "document_crdt_updated", data: event.documentUpdate }
        : null;
    case "DOCUMENT_SCAN_UPDATED":
      return event.documentScan
        ? { event: "document_scan_updated", data: event.documentScan }
        : null;
    default:
      return {
        event: "audit",
        data: {
          id: event.id,
          action: event.action,
          createdAt: event.createdAt,
        },
      };
  }
}

async function main() {
  const app = next({ dev, hostname, port });
  const handle = app.getRequestHandler();
  await app.prepare();

  const wss = new WebSocketServer({ noServer: true });
  const server = createServer((req, res) => {
    void handle(req, res);
  });

  server.on("upgrade", (req, socket: Duplex, head) => {
    const reqUrl = new URL(req.url ?? "/", `http://${req.headers.host || "localhost"}`);
    if (reqUrl.pathname !== "/ws") {
      // Allow Next.js HMR / internal upgrades untouched if any, otherwise reject unknown paths cleanly
      if (reqUrl.pathname.startsWith("/_next/")) return;
      socket.write("HTTP/1.1 404 Not Found\r\n\r\n");
      socket.destroy();
      return;
    }

    void (async () => {
      try {
        const slug = reqUrl.searchParams.get("workspace")?.trim();
        const cookies = parseCookieHeader(req.headers.cookie);
        const token = cookies.meridian_session;
        if (!slug || !token) {
          socket.write("HTTP/1.1 401 Unauthorized\r\n\r\n");
          socket.destroy();
          return;
        }

        const user = await authenticateSessionToken(token);
        if (!user) {
          socket.write("HTTP/1.1 401 Unauthorized\r\n\r\n");
          socket.destroy();
          return;
        }

        const membership = await prisma.membership.findFirst({
          where: { userId: user.id, workspace: { slug } },
          include: { workspace: true },
        });
        if (!membership) {
          socket.write("HTTP/1.1 403 Forbidden\r\n\r\n");
          socket.destroy();
          return;
        }

        const workspaceId = membership.workspace.id;
        const accessibleChannelIds = await listAccessibleChannelIds(
          workspaceId,
          user.id,
        );

        wss.handleUpgrade(req, socket, head, (ws: WebSocket) => {
          void touchPresence(workspaceId, user.id, {
            displayName: user.displayName,
          });

          const unsubscribe = subscribeWorkspaceEvents(workspaceId, (event) => {
            void (async () => {
              if (ws.readyState !== WebSocket.OPEN) return;
              const targetChannelId =
                event.channelId ??
                event.message?.channelId ??
                event.deletedMessage?.channelId ??
                event.reactionUpdate?.channelId ??
                event.pinUpdate?.channelId ??
                event.typing?.channelId ??
                event.channelUpdate?.channelId;

              if (targetChannelId && !accessibleChannelIds.has(targetChannelId)) {
                const refreshed = await listAccessibleChannelIds(workspaceId, user.id);
                accessibleChannelIds.clear();
                for (const id of refreshed) accessibleChannelIds.add(id);
                if (!accessibleChannelIds.has(targetChannelId)) return;
              }

              const frame = mapActionToFrame(event, user.id);
              if (frame && ws.readyState === WebSocket.OPEN) {
                ws.send(JSON.stringify(frame));
              }
            })();
          });

          const pingTimer = setInterval(() => {
            if (ws.readyState === WebSocket.OPEN) {
              ws.ping();
            }
          }, 20_000);

          ws.on("message", (raw) => {
            try {
              const parsed = JSON.parse(raw.toString("utf8")) as {
                type?: string;
                channelId?: string;
                documentId?: string;
                cursorPos?: number;
              };
              if (parsed.type === "presence_lease") {
                void touchPresence(workspaceId, user.id, {
                  channelId: parsed.channelId,
                  documentId: parsed.documentId,
                  cursorPos: parsed.cursorPos,
                  displayName: user.displayName,
                });
              }
            } catch {
              // Ignore malformed client frame
            }
          });

          ws.on("close", () => {
            clearInterval(pingTimer);
            unsubscribe();
          });
        });
      } catch {
        socket.write("HTTP/1.1 500 Internal Server Error\r\n\r\n");
        socket.destroy();
      }
    })();
  });

  server.listen(port, hostname, () => {
    console.log(`> Meridian WebSocket + HTTP server listening on http://${hostname}:${port}`);
  });
}

void main();
