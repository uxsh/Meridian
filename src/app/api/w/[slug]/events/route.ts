import { apiHandler } from "@/lib/api";
import { HttpError } from "@/lib/errors";
import { prisma } from "@/lib/prisma";
import { touchPresence } from "@/lib/presence";
import { requireWorkspace } from "@/lib/tenant";

type RouteContext = { params: Promise<{ slug: string }> };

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
            for (const event of events) {
              cursor = { createdAt: event.createdAt, id: event.id };
              controller.enqueue(
                encoder.encode(
                  `id: ${event.createdAt.toISOString()}|${event.id}\nevent: audit\ndata: ${JSON.stringify({
                    id: event.id,
                    action: event.action,
                    createdAt: event.createdAt,
                  })}\n\n`,
                ),
              );
            }
            if (events.length === 0) {
              controller.enqueue(encoder.encode(": keep-alive\n\n"));
            }
            await touchPresence(workspace.id, user.id);
            await new Promise((resolve) => setTimeout(resolve, 2_000));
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
