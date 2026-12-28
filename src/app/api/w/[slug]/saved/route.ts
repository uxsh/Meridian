import { apiHandler } from "@/lib/api";
import { getAccessibleChannel, listAccessibleChannelIds } from "@/lib/channel-access";
import { HttpError } from "@/lib/errors";
import { prisma } from "@/lib/prisma";
import { requireWorkspace } from "@/lib/tenant";
import { savedItemToggleSchema } from "@/lib/validation";

type RouteContext = { params: Promise<{ slug: string }> };

export async function GET(request: Request, context: RouteContext) {
  return apiHandler(request, async () => {
    const { slug } = await context.params;
    const { user, workspace } = await requireWorkspace(slug);
    const accessibleChannelIds = await listAccessibleChannelIds(workspace.id, user.id);

    const rows = await prisma.savedItem.findMany({
      where: { workspaceId: workspace.id, userId: user.id },
      orderBy: { createdAt: "desc" },
      include: {
        message: {
          include: {
            author: { select: { id: true, displayName: true } },
            channel: { select: { id: true, name: true, slug: true, isDirect: true } },
          },
        },
        document: {
          select: {
            id: true,
            title: true,
            kind: true,
            fileName: true,
            mimeType: true,
            createdAt: true,
          },
        },
      },
    });

    const items = rows
      .filter((row) => {
        if (row.message) {
          return !row.message.deletedAt && accessibleChannelIds.has(row.message.channelId);
        }
        return Boolean(row.document);
      })
      .map((row) => ({
        id: row.id,
        kind: row.message ? ("message" as const) : ("document" as const),
        note: row.note ?? "",
        createdAt: row.createdAt.toISOString(),
        message: row.message
          ? {
              id: row.message.id,
              body: row.message.body,
              authorName: row.message.author.displayName,
              channelSlug: row.message.channel.slug,
              channelName: row.message.channel.name,
              isDirect: row.message.channel.isDirect,
              createdAt: row.message.createdAt.toISOString(),
            }
          : null,
        document: row.document
          ? {
              id: row.document.id,
              title: row.document.title,
              kind: row.document.kind,
              fileName: row.document.fileName,
              mimeType: row.document.mimeType,
              createdAt: row.document.createdAt.toISOString(),
            }
          : null,
      }));

    return Response.json({ items });
  });
}

export async function POST(request: Request, context: RouteContext) {
  return apiHandler(request, async () => {
    const { slug } = await context.params;
    const { user, workspace } = await requireWorkspace(slug);
    const body: unknown = await request.json();
    const input = savedItemToggleSchema.parse(body);

    if (!input.messageId && !input.documentId) {
      throw new HttpError(400, "Provide a messageId or documentId to save.");
    }

    if (input.messageId) {
      const message = await prisma.message.findFirst({
        where: { id: input.messageId, workspaceId: workspace.id, deletedAt: null },
        include: { channel: { select: { slug: true } } },
      });
      if (!message) throw new HttpError(404, "Message not found");
      await getAccessibleChannel(workspace.id, message.channel.slug, user.id);

      const existing = await prisma.savedItem.findUnique({
        where: { userId_messageId: { userId: user.id, messageId: message.id } },
      });
      if (existing) {
        await prisma.savedItem.delete({ where: { id: existing.id } });
        return Response.json({ saved: false, messageId: message.id });
      }
      const created = await prisma.savedItem.create({
        data: {
          workspaceId: workspace.id,
          userId: user.id,
          messageId: message.id,
          note: input.note ?? null,
        },
      });
      return Response.json({ saved: true, id: created.id, messageId: message.id }, { status: 201 });
    }

    const doc = await prisma.workspaceDocument.findFirst({
      where: { id: input.documentId!, workspaceId: workspace.id },
      select: { id: true },
    });
    if (!doc) throw new HttpError(404, "Document not found");

    const existing = await prisma.savedItem.findUnique({
      where: { userId_documentId: { userId: user.id, documentId: doc.id } },
    });
    if (existing) {
      await prisma.savedItem.delete({ where: { id: existing.id } });
      return Response.json({ saved: false, documentId: doc.id });
    }
    const created = await prisma.savedItem.create({
      data: {
        workspaceId: workspace.id,
        userId: user.id,
        documentId: doc.id,
        note: input.note ?? null,
      },
    });
    return Response.json({ saved: true, id: created.id, documentId: doc.id }, { status: 201 });
  });
}
