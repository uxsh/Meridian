import { WorkspaceRole } from "@prisma/client";
import { z } from "zod";
import { apiHandler } from "@/lib/api";
import {
  ALLOWED_EXTENSIONS,
  MAX_UPLOAD_BYTES,
  getFileExtension,
  sanitizeFileName,
} from "@/lib/documents";
import { HttpError } from "@/lib/errors";
import { checkWorkspaceLimitAsync } from "@/lib/rate-limit";
import {
  buildStorageKey,
  createSigV4PresignedUrl,
  isS3Configured,
} from "@/lib/storage";
import { requireRole } from "@/lib/tenant";

type RouteContext = { params: Promise<{ slug: string }> };

const presignSchema = z.object({
  fileName: z.string().trim().min(1).max(180),
  fileSize: z.number().int().positive().max(MAX_UPLOAD_BYTES),
  mimeType: z.string().trim().min(1).max(120).optional(),
});

export async function POST(request: Request, context: RouteContext) {
  return apiHandler(request, async () => {
    const { slug } = await context.params;
    const { workspace } = await requireRole(slug, [
      WorkspaceRole.ADMIN,
      WorkspaceRole.MEMBER,
    ]);
    if (!(await checkWorkspaceLimitAsync(workspace.id, "ingest"))) {
      throw new HttpError(429, "Upload rate limit exceeded");
    }

    const body: unknown = await request.json();
    const input = presignSchema.parse(body);

    const safeName = sanitizeFileName(input.fileName);
    const ext = getFileExtension(safeName);
    const spec = ALLOWED_EXTENSIONS[ext];
    if (!spec) {
      throw new HttpError(
        400,
        "Unsupported file type. Allowed: .txt, .md, .csv, .json, .log, .pdf, .png, .jpg, .webp.",
      );
    }

    const storageKey = buildStorageKey(workspace.id, "documents", safeName);
    const contentType = input.mimeType ?? spec.mimeType;

    if (isS3Configured()) {
      const uploadUrl = createSigV4PresignedUrl({
        method: "PUT",
        key: storageKey,
        contentType,
        expiresSeconds: 300,
      });
      return Response.json({
        mode: "s3_presigned" as const,
        storageKey,
        uploadUrl,
        method: "PUT",
        headers: {
          "content-type": contentType,
        },
        expiresInSeconds: 300,
      });
    }

    return Response.json({
      mode: "server_upload" as const,
      storageKey,
      uploadUrl: `/api/w/${slug}/documents/upload`,
      method: "POST",
      headers: {},
      expiresInSeconds: 300,
    });
  });
}
