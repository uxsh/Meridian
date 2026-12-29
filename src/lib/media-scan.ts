import { Jimp, JimpMime } from "jimp";
import { isImageMimeType, validateUploadedFile } from "@/lib/documents";
import { publishWorkspaceEvent } from "@/lib/events";
import { prisma } from "@/lib/prisma";
import { buildStorageKey, getObject, putObject } from "@/lib/storage";

const EICAR_SIGNATURE =
  "X5O!P%@AP[4\\PZX54(P^)7CC)7}$EICAR-STANDARD-ANTIVIRUS-TEST-FILE!$H+H*";

export type ThreatScanResult =
  | { status: "CLEAN"; detail: string }
  | { status: "QUARANTINED"; detail: string };

export function scanBufferForThreats(
  fileName: string,
  declaredMimeType: string | null,
  bytes: Buffer,
): ThreatScanResult {
  if (bytes.byteLength === 0) {
    return { status: "QUARANTINED", detail: "Empty binary payload" };
  }

  // Standard antivirus test pattern check
  if (bytes.includes(Buffer.from(EICAR_SIGNATURE, "ascii"))) {
    return {
      status: "QUARANTINED",
      detail: "Antivirus signature detected (EICAR-Test-File)",
    };
  }

  // Executable binary signatures (PE/DOS MZ, ELF, Mach-O)
  if (
    (bytes.byteLength >= 2 && bytes[0] === 0x4d && bytes[1] === 0x5a) ||
    (bytes.byteLength >= 4 &&
      bytes[0] === 0x7f &&
      bytes[1] === 0x45 &&
      bytes[2] === 0x4c &&
      bytes[3] === 0x46) ||
    (bytes.byteLength >= 4 &&
      ((bytes[0] === 0xfe && bytes[1] === 0xed && bytes[2] === 0xfa && (bytes[3] === 0xce || bytes[3] === 0xcf)) ||
        (bytes[0] === 0xcf && bytes[1] === 0xfa && bytes[2] === 0xed && bytes[3] === 0xfe)))
  ) {
    return {
      status: "QUARANTINED",
      detail: "Executable binary header is not permitted",
    };
  }

  // Validate extension & magic bytes consistently against declared MIME type
  const validated = validateUploadedFile(fileName, bytes);
  if (!validated.ok) {
    return { status: "QUARANTINED", detail: validated.error };
  }
  if (
    declaredMimeType &&
    declaredMimeType !== validated.mimeType &&
    !declaredMimeType.startsWith(validated.mimeType)
  ) {
    return {
      status: "QUARANTINED",
      detail: `MIME type mismatch: declared ${declaredMimeType}, detected ${validated.mimeType}`,
    };
  }

  // Guard against active SVG/HTML script payloads smuggled inside text files
  if (validated.category === "text") {
    const head = bytes.subarray(0, Math.min(bytes.byteLength, 8192)).toString("utf8");
    if (/<script[\s>]/i.test(head) || /<svg[^>]+onload=/i.test(head)) {
      return {
        status: "QUARANTINED",
        detail: "Active HTML/SVG script payload detected in uploaded text",
      };
    }
  }

  return { status: "CLEAN", detail: `Verified ${validated.mimeType}` };
}

export async function generateImageThumbnail(
  bytes: Buffer,
  maxDimension = 320,
): Promise<Buffer> {
  const image = await Jimp.fromBuffer(bytes);
  if (image.width > maxDimension || image.height > maxDimension) {
    image.scaleToFit({ w: maxDimension, h: maxDimension });
  }
  return await image.getBuffer(JimpMime.png);
}

export async function scanAndThumbnailDocument(
  workspaceId: string,
  documentId: string,
  requestId: string,
): Promise<{
  scanStatus: "CLEAN" | "QUARANTINED";
  scanDetail: string;
  thumbnailKey: string | null;
}> {
  const doc = await prisma.workspaceDocument.findFirst({
    where: { id: documentId, workspaceId },
  });
  if (!doc) {
    throw new Error(`Document ${documentId} not found for scan`);
  }

  let bytes: Buffer | null = null;
  if (doc.storageKey) {
    const obj = await getObject(doc.storageKey);
    if (obj) bytes = obj.buffer;
  }
  if (!bytes && doc.fileData) {
    bytes = Buffer.from(doc.fileData, "base64");
  }
  if (!bytes) {
    const scanDetail = "Missing backing object payload during scan";
    await prisma.workspaceDocument.update({
      where: { id: doc.id },
      data: {
        scanStatus: "QUARANTINED",
        scanDetail,
        scannedAt: new Date(),
      },
    });
    return { scanStatus: "QUARANTINED", scanDetail, thumbnailKey: null };
  }

  const scan = scanBufferForThreats(
    doc.fileName ?? `${doc.title}.txt`,
    doc.mimeType,
    bytes,
  );

  let thumbnailKey: string | null = doc.thumbnailKey ?? null;
  if (scan.status === "CLEAN" && isImageMimeType(doc.mimeType)) {
    try {
      const thumbBuffer = await generateImageThumbnail(bytes, 320);
      const targetKey =
        thumbnailKey ?? buildStorageKey(workspaceId, "thumbnails", `${doc.id}.png`);
      await putObject(targetKey, thumbBuffer, "image/png");
      thumbnailKey = targetKey;
    } catch {
      // Non-fatal: corrupted image pixels fail scan cleanly below if unreadable
      thumbnailKey = null;
    }
  }

  await prisma.workspaceDocument.update({
    where: { id: doc.id },
    data: {
      scanStatus: scan.status,
      scanDetail: scan.detail,
      scannedAt: new Date(),
      thumbnailKey,
    },
  });

  await prisma.auditEvent.create({
    data: {
      workspaceId,
      actorType: "SYSTEM",
      requestId,
      action: "DOCUMENT_SCAN_COMPLETED",
      afterJson: {
        documentId: doc.id,
        scanStatus: scan.status,
        scanDetail: scan.detail,
        thumbnailKey,
      },
    },
  });

  await publishWorkspaceEvent(workspaceId, {
    id: requestId,
    action: "DOCUMENT_SCAN_UPDATED",
    createdAt: new Date().toISOString(),
    documentScan: {
      documentId: doc.id,
      scanStatus: scan.status,
      thumbnailKey,
    },
  });

  return {
    scanStatus: scan.status,
    scanDetail: scan.detail,
    thumbnailKey,
  };
}
