import { WorkspaceRole } from "@prisma/client";
import { z } from "zod";
import { apiHandler } from "@/lib/api";
import { validateUploadedFile } from "@/lib/documents";
import { HttpError } from "@/lib/errors";
import { scanBufferForThreats } from "@/lib/media-scan";
import { prisma } from "@/lib/prisma";
import {
  buildStorageKey,
  deleteObject,
  getObject,
  putObject,
} from "@/lib/storage";
import { requireRole, requireWorkspace } from "@/lib/tenant";

type RouteContext = { params: Promise<{ slug: string }> };

const MAX_EMOJI_BYTES = 256 * 1024; // 256 KB
const shortcodeSchema = z
  .string()
  .trim()
  .toLowerCase()
  .regex(
    /^[a-z0-9][a-z0-9_-]{1,28}[a-z0-9]$/,
    "Shortcode must be 3-30 chars (letters, numbers, _, -)",
  );

const deleteSchema = z.object({ id: z.string().min(1) });

async function resolveEmojiDataUrl(row: {
  imageData: string | null;
  storageKey: string | null;
  mimeType: string;
}): Promise<string> {
  if (row.storageKey) {
    const obj = await getObject(row.storageKey);
    if (obj) {
      return `data:${row.mimeType};base64,${obj.buffer.toString("base64")}`;
    }
  }
  return `data:${row.mimeType};base64,${row.imageData ?? ""}`;
}

export async function GET(request: Request, context: RouteContext) {
  return apiHandler(request, async () => {
    const { slug } = await context.params;
    const { workspace } = await requireWorkspace(slug);
    const rows = await prisma.customEmoji.findMany({
      where: { workspaceId: workspace.id },
      orderBy: { shortcode: "asc" },
    });
    const emojis = await Promise.all(
      rows.map(async (row) => ({
        id: row.id,
        shortcode: row.shortcode,
        mimeType: row.mimeType,
        dataUrl: await resolveEmojiDataUrl(row),
        createdById: row.createdById,
      })),
    );
    return Response.json({ emojis });
  });
}

export async function POST(request: Request, context: RouteContext) {
  return apiHandler(request, async (requestId) => {
    const { slug } = await context.params;
    const { user, workspace } = await requireRole(slug, [
      WorkspaceRole.ADMIN,
      WorkspaceRole.MEMBER,
    ]);

    const contentType = request.headers.get("content-type") ?? "";
    if (!contentType.toLowerCase().includes("multipart/form-data")) {
      throw new HttpError(400, "Expected multipart/form-data upload");
    }

    const formData = await request.formData();
    const shortcode = shortcodeSchema.parse(String(formData.get("shortcode") ?? ""));
    const rawFile = formData.get("file");
    if (!(rawFile instanceof File)) {
      throw new HttpError(400, "Choose an image file for the emoji.");
    }
    if (rawFile.size > MAX_EMOJI_BYTES) {
      throw new HttpError(413, "Custom emoji images must be 256 KB or smaller.");
    }

    const bytes = Buffer.from(await rawFile.arrayBuffer());
    const validated = validateUploadedFile(rawFile.name, bytes);
    if (!validated.ok) {
      throw new HttpError(validated.status, validated.error);
    }
    if (validated.category !== "image") {
      throw new HttpError(400, "Custom emojis must be PNG, JPEG, or WebP images.");
    }

    const scan = scanBufferForThreats(
      validated.safeName,
      validated.mimeType,
      bytes,
    );
    if (scan.status === "QUARANTINED") {
      throw new HttpError(400, `Emoji rejected: ${scan.detail}`);
    }

    const existing = await prisma.customEmoji.findUnique({
      where: { workspaceId_shortcode: { workspaceId: workspace.id, shortcode } },
    });
    if (existing) {
      throw new HttpError(409, `:${shortcode}: already exists in this workspace.`);
    }

    const targetKey = buildStorageKey(workspace.id, "emojis", `${shortcode}-${validated.safeName}`);
    const stored = await putObject(targetKey, bytes, validated.mimeType);

    const created = await prisma.customEmoji.create({
      data: {
        workspaceId: workspace.id,
        shortcode,
        mimeType: validated.mimeType,
        imageData: null,
        storageKey: stored.key,
        storageProvider: stored.provider,
        scanStatus: "CLEAN",
        createdById: user.id,
      },
    });

    await prisma.auditEvent.create({
      data: {
        workspaceId: workspace.id,
        actorType: "USER",
        actorId: user.id,
        requestId,
        action: "CUSTOM_EMOJI_CREATED",
        afterJson: { shortcode, storageProvider: stored.provider },
      },
    });

    return Response.json(
      {
        emoji: {
          id: created.id,
          shortcode: created.shortcode,
          mimeType: created.mimeType,
          dataUrl: `data:${created.mimeType};base64,${bytes.toString("base64")}`,
          createdById: created.createdById,
        },
      },
      { status: 201 },
    );
  });
}

export async function DELETE(request: Request, context: RouteContext) {
  return apiHandler(request, async () => {
    const { slug } = await context.params;
    const { user, membership, workspace } = await requireWorkspace(slug);
    const body: unknown = await request.json();
    const input = deleteSchema.parse(body);

    const existing = await prisma.customEmoji.findFirst({
      where: { id: input.id, workspaceId: workspace.id },
    });
    if (!existing) throw new HttpError(404, "Emoji not found");
    if (membership.role !== WorkspaceRole.ADMIN && existing.createdById !== user.id) {
      throw new HttpError(403, "Only an Admin or the emoji creator can delete it.");
    }

    await prisma.customEmoji.delete({ where: { id: existing.id } });
    if (existing.storageKey) {
      await deleteObject(existing.storageKey);
    }
    return Response.json({ ok: true });
  });
}
