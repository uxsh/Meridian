import { apiHandler } from "@/lib/api";
import {
  buildKeysetFilter,
  decodeKeysetCursor,
  parseLimitParam,
  slicePaginatedDesc,
} from "@/lib/pagination";
import { prisma } from "@/lib/prisma";
import { requireWorkspace } from "@/lib/tenant";

type RouteContext = { params: Promise<{ slug: string }> };

export async function GET(request: Request, context: RouteContext) {
  return apiHandler(request, async () => {
    const { slug } = await context.params;
    const { workspace } = await requireWorkspace(slug);

    const url = new URL(request.url);
    const cursor = decodeKeysetCursor(url.searchParams.get("cursor"));
    const limit = parseLimitParam(url.searchParams.get("limit"), 50, 100);
    const keysetWhere = buildKeysetFilter(cursor, "before");

    const [rows, memberships] = await Promise.all([
      prisma.auditEvent.findMany({
        where: {
          workspaceId: workspace.id,
          ...(keysetWhere ?? {}),
        },
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        take: limit + 1,
      }),
      prisma.membership.findMany({
        where: { workspaceId: workspace.id },
        include: { user: { select: { id: true, displayName: true } } },
      }),
    ]);

    const memberNameById = new Map(
      memberships.map((m) => [m.user.id, m.user.displayName]),
    );
    const paginated = slicePaginatedDesc(rows, limit);

    return Response.json({
      events: paginated.items.map((event) => ({
        id: event.id,
        action: event.action,
        actorType: event.actorType,
        actorName: event.actorId ? (memberNameById.get(event.actorId) ?? null) : null,
        requestId: event.requestId,
        userAgent: event.userAgent,
        ipHash: event.ipHash,
        createdAt: event.createdAt.toISOString(),
      })),
      nextCursor: paginated.nextCursor,
      hasMore: paginated.hasMore,
    });
  });
}
