import { createHash } from "node:crypto";
import { DocumentKind, WorkspaceRole } from "@prisma/client";
import { z } from "zod";
import { apiHandler } from "@/lib/api";
import { MAX_UPLOAD_BYTES, validateUploadedFile } from "@/lib/documents";
import { HttpError } from "@/lib/errors";
import { chunkDocumentWithMetadata } from "@/lib/ingestion";
import { scanBufferForThreats } from "@/lib/media-scan";
import { extractPdfText } from "@/lib/pdf";
import { prisma } from "@/lib/prisma";
import { enqueue } from "@/lib/queue";
import { checkWorkspaceLimitAsync } from "@/lib/rate-limit";
import {
  activeStorageProvider,
  buildStorageKey,
  getObject,
  putObject,
} from "@/lib/storage";
import { requireRole } from "@/lib/tenant";

type RouteContext = { params: Promise<{ slug: string }> };

const kindSchema = z.nativeEnum(DocumentKind).catch(DocumentKind.LAUNCH_BRIEF);

const finalizeSchema = z.object({
  storageKey: z.string().trim().min(5).max(500),
  fileName: z.string().trim().min(1).max(180),
  title: z.string().trim().max(180).optional(),
  kind: kindSchema.optional(),
  notes: z.string().trim().max(4000).optional(),
});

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
    let fileName = "";
    let rawTitle = "";
    let notes = "";
    let kind: DocumentKind = DocumentKind.LAUNCH_BRIEF;
    let bytes: Buffer;
    let storageKey: string;
    let storageProvider: "s3" | "sandbox";

    if (contentType.toLowerCase().includes("application/json")) {
      const body: unknown = await request.json();
      const input = finalizeSchema.parse(body);
      const expectedPrefix = `workspaces/${workspace.id}/documents/`;
      if (!input.storageKey.startsWith(expectedPrefix)) {
        throw new HttpError(403, "Invalid workspace storage key");
      }
      const stored = await getObject(input.storageKey);
      if (!stored) {
        throw new HttpError(404, "Uploaded object not found in storage");
      }
      if (stored.buffer.byteLength > MAX_UPLOAD_BYTES) {
        throw new HttpError(413, "File exceeds the 5 MB upload limit.");
      }
      fileName = input.fileName;
      rawTitle = input.title ?? "";
      notes = input.notes ?? "";
      kind = input.kind ?? DocumentKind.LAUNCH_BRIEF;
      bytes = stored.buffer;
      storageKey = input.storageKey;
      storageProvider = activeStorageProvider();
    } else if (contentType.toLowerCase().includes("multipart/form-data")) {
      const formData = await request.formData();
      const rawFile = formData.get("file");
      if (!(rawFile instanceof File)) {
        throw new HttpError(400, "Choose a file to upload.");
      }
      if (rawFile.size > MAX_UPLOAD_BYTES) {
        throw new HttpError(413, "File exceeds the 5 MB upload limit.");
      }
      bytes = Buffer.from(await rawFile.arrayBuffer());
      fileName = rawFile.name;
      rawTitle = String(formData.get("title") ?? "").trim();
      notes = String(formData.get("notes") ?? "").trim().slice(0, 4000);
      kind = kindSchema.parse(formData.get("kind") ?? DocumentKind.LAUNCH_BRIEF);

      const preValidated = validateUploadedFile(fileName, bytes);
      if (!preValidated.ok) {
        throw new HttpError(preValidated.status, preValidated.error);
      }

      const targetKey = buildStorageKey(workspace.id, "documents", preValidated.safeName);
      const putRes = await putObject(targetKey, bytes, preValidated.mimeType);
      storageKey = putRes.key;
      storageProvider = putRes.provider;
    } else {
      throw new HttpError(400, "Expected multipart/form-data or JSON upload finalize");
    }

    const validated = validateUploadedFile(fileName, bytes);
    if (!validated.ok) {
      throw new HttpError(validated.status, validated.error);
    }

    const quickScan = scanBufferForThreats(
      validated.safeName,
      validated.mimeType,
      bytes,
    );
    if (quickScan.status === "QUARANTINED") {
      throw new HttpError(400, `Upload rejected: ${quickScan.detail}`);
    }

    const defaultTitle = validated.safeName
      .replace(/\.[^.]+$/, "")
      .replace(/[-_]+/g, " ")
      .trim();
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

    const chunks = chunkDocumentWithMetadata(chunkSource);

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
          docVersion: true,
          indexingStatus: true,
          scanStatus: true,
          thumbnailKey: true,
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
          fileData: null,
          storageKey,
          storageProvider,
          scanStatus: "PENDING",
          collaborativeContent: extractedText || chunkSource,
          contentHash,
          chunks: {
            create: chunks.map((chunk) => ({
              ordinal: chunk.ordinal,
              content: chunk.content,
              searchText: chunk.searchText,
              sectionTitle: chunk.sectionTitle,
              headingPath: chunk.headingPath ? [chunk.headingPath] : [],
              tokenCount: chunk.tokenCount,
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
          docVersion: true,
          indexingStatus: true,
          scanStatus: true,
          thumbnailKey: true,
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
            storageProvider,
          },
        },
      });

      return { document, duplicate: false };
    });

    if (!outcome.duplicate) {
      await enqueue({
        workspaceId: workspace.id,
        jobType: "SCAN_AND_THUMBNAIL",
        payload: { documentId: outcome.document.id },
        requestId,
      });
    }

    return Response.json(outcome, { status: outcome.duplicate ? 200 : 201 });
  });
}
