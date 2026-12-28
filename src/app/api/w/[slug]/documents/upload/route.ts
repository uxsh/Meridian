import { createHash } from "node:crypto";
import { DocumentKind, WorkspaceRole } from "@prisma/client";
import { z } from "zod";
import { apiHandler } from "@/lib/api";
import { MAX_UPLOAD_BYTES, validateUploadedFile } from "@/lib/documents";
import { HttpError } from "@/lib/errors";
import { splitDocumentContent } from "@/lib/ingestion";
import { extractPdfText } from "@/lib/pdf";
import { prisma } from "@/lib/prisma";
import { enqueue } from "@/lib/queue";
import { checkWorkspaceLimitAsync } from "@/lib/rate-limit";
import { requireRole } from "@/lib/tenant";

type RouteContext = { params: Promise<{ slug: string }> };

const kindSchema = z.nativeEnum(DocumentKind).catch(DocumentKind.LAUNCH_BRIEF);

export async function POST(request: Request, context: RouteContext) {
  return apiHandler(request, async (requestId) => {
    const { slug } = await context.params;
    const { user, workspace } = await requireRole(slug, [
      WorkspaceRole.ADMIN,
      WorkspaceRole.MEMBER,
    ]);
    if (!(await checkWorkspaceLimitAsync(workspace.id, "ingest"))) {
      throw new HttpError(429, "Upload rate limit exceeded");
    }

    const contentType = request.headers.get("content-type") ?? "";
    if (!contentType.toLowerCase().includes("multipart/form-data")) {
      throw new HttpError(400, "Expected multipart/form-data upload");
    }

    const formData = await request.formData();
    const rawFile = formData.get("file");
    if (!(rawFile instanceof File)) {
      throw new HttpError(400, "Choose a file to upload.");
    }
    if (rawFile.size > MAX_UPLOAD_BYTES) {
      throw new HttpError(413, "File exceeds the 5 MB upload limit.");
    }

    const bytes = Buffer.from(await rawFile.arrayBuffer());
    const validated = validateUploadedFile(rawFile.name, bytes);
    if (!validated.ok) {
      throw new HttpError(validated.status, validated.error);
    }

    const rawTitle = String(formData.get("title") ?? "").trim();
    const notes = String(formData.get("notes") ?? "").trim().slice(0, 4000);
    const kind = kindSchema.parse(formData.get("kind") ?? DocumentKind.LAUNCH_BRIEF);
    const defaultTitle = validated.safeName.replace(/\.[^.]+$/, "").replace(/[-_]+/g, " ").trim();
    const title = (rawTitle || defaultTitle || validated.safeName).slice(0, 180);

    const contentHash = createHash("sha256").update(bytes).digest("hex");
    let extractedText = "";
    if (validated.category === "text") {
      extractedText = bytes.toString("utf8").trim().slice(0, 100_000);
    } else if (validated.category === "pdf") {
      extractedText = await extractPdfText(bytes);
    }
    const chunkSource = [
      extractedText,
      notes,
      !extractedText && !notes
        ? `Uploaded file: ${validated.safeName} (${validated.mimeType}, ${bytes.byteLength} bytes)`
        : "",
    ]
      .filter(Boolean)
      .join("\n\n");

    const chunks = splitDocumentContent(chunkSource);
    const fileData = bytes.toString("base64");

    const outcome = await prisma.$transaction(async (tx) => {
      const existing = await tx.workspaceDocument.findUnique({
        where: {
          workspaceId_contentHash: {
            workspaceId: workspace.id,
            contentHash,
          },
        },
        select: {
          id: true,
          title: true,
          kind: true,
          fileName: true,
          mimeType: true,
          fileSize: true,
          contentHash: true,
          createdAt: true,
        },
      });
      if (existing) return { document: existing, duplicate: true };

      const document = await tx.workspaceDocument.create({
        data: {
          workspaceId: workspace.id,
          title,
          kind,
          fileName: validated.safeName,
          mimeType: validated.mimeType,
          fileSize: bytes.byteLength,
          fileData,
          contentHash,
          chunks: {
            create: chunks.map((content, ordinal) => ({
              ordinal,
              content,
              searchText: content.toLowerCase(),
            })),
          },
        },
        select: {
          id: true,
          title: true,
          kind: true,
          fileName: true,
          mimeType: true,
          fileSize: true,
          contentHash: true,
          createdAt: true,
        },
      });

      await tx.auditEvent.create({
        data: {
          workspaceId: workspace.id,
          actorType: "USER",
          actorId: user.id,
          requestId,
          action: "DOCUMENT_UPLOADED",
          afterJson: {
            documentId: document.id,
            fileName: validated.safeName,
            mimeType: validated.mimeType,
            fileSize: bytes.byteLength,
          },
        },
      });

      return { document, duplicate: false };
    });

    if (!outcome.duplicate) {
      await enqueue({
        workspaceId: workspace.id,
        jobType: "SCAN",
        payload: { documentId: outcome.document.id },
        requestId,
      });
    }

    return Response.json(outcome, { status: outcome.duplicate ? 200 : 201 });
  });
}
