import { apiHandler } from "@/lib/api";
import { isImageMimeType, toAsciiHeaderFileName } from "@/lib/documents";
import { HttpError } from "@/lib/errors";
import { prisma } from "@/lib/prisma";
import { getObject } from "@/lib/storage";
import { requireWorkspace } from "@/lib/tenant";

type RouteContext = { params: Promise<{ slug: string; documentId: string }> };

export async function GET(request: Request, context: RouteContext) {
  return apiHandler(request, async () => {
    const { slug, documentId } = await context.params;
    const { workspace } = await requireWorkspace(slug);

    const document = await prisma.workspaceDocument.findFirst({
      where: { id: documentId, workspaceId: workspace.id },
      include: { chunks: { orderBy: { ordinal: "asc" } } },
    });
    if (!document) throw new HttpError(404, "Document not found");

    if (document.scanStatus === "QUARANTINED") {
      throw new HttpError(
        403,
        "Document is quarantined and cannot be downloaded.",
      );
    }

    const url = new URL(request.url);
    const wantInline = url.searchParams.get("inline") === "1";
    const wantThumbnail = url.searchParams.get("variant") === "thumbnail";

    if (wantThumbnail) {
      if (!document.thumbnailKey) {
        throw new HttpError(404, "Thumbnail not available");
      }
      const thumbObj = await getObject(document.thumbnailKey);
      if (!thumbObj) {
        throw new HttpError(404, "Thumbnail object not found");
      }
      return new Response(new Uint8Array(thumbObj.buffer), {
        headers: {
          "content-type": thumbObj.mimeType || "image/png",
          "content-disposition": `inline; filename="thumb-${document.id}.png"`,
          "x-content-type-options": "nosniff",
          "cache-control": "private, max-age=300",
          "content-length": String(thumbObj.buffer.byteLength),
        },
      });
    }

    let buffer: Buffer | null = null;
    let mimeType = document.mimeType || "text/plain; charset=utf-8";
    let fileName = document.fileName || `${document.title}.txt`;

    if (document.storageKey) {
      const obj = await getObject(document.storageKey);
      if (obj) {
        buffer = obj.buffer;
        if (obj.mimeType) mimeType = obj.mimeType;
      }
    }
    if (!buffer && document.fileData) {
      buffer = Buffer.from(document.fileData, "base64");
    }
    if (!buffer) {
      const text =
        document.collaborativeContent ??
        document.chunks.map((chunk) => chunk.content).join("\n\n");
      buffer = Buffer.from(text, "utf8");
      mimeType = "text/plain; charset=utf-8";
      if (!fileName.toLowerCase().endsWith(".txt") && !fileName.toLowerCase().endsWith(".md")) {
        fileName = `${fileName}.txt`;
      }
    }

    const safeFileName = toAsciiHeaderFileName(fileName);
    const allowInline = wantInline && isImageMimeType(document.mimeType);
    const disposition = allowInline ? "inline" : "attachment";

    return new Response(new Uint8Array(buffer), {
      headers: {
        "content-type": mimeType,
        "content-disposition": `${disposition}; filename="${safeFileName}"`,
        "x-content-type-options": "nosniff",
        "cache-control": "private, no-store",
        "content-length": String(buffer.byteLength),
      },
    });
  });
}
