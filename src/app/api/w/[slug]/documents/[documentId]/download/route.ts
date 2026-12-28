import { apiHandler } from "@/lib/api";
import { isImageMimeType, toAsciiHeaderFileName } from "@/lib/documents";
import { HttpError } from "@/lib/errors";
import { prisma } from "@/lib/prisma";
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

    const url = new URL(request.url);
    const wantInline = url.searchParams.get("inline") === "1";

    let buffer: Buffer;
    let mimeType = document.mimeType || "text/plain; charset=utf-8";
    let fileName = document.fileName || `${document.title}.txt`;

    if (document.fileData) {
      buffer = Buffer.from(document.fileData, "base64");
    } else {
      const text = document.chunks.map((chunk) => chunk.content).join("\n\n");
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
