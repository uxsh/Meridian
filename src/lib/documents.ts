export const MAX_UPLOAD_BYTES = 5 * 1024 * 1024; // 5 MB

type AllowedFileSpec = {
  mimeType: string;
  category: "text" | "pdf" | "image";
};

export const ALLOWED_EXTENSIONS: Record<string, AllowedFileSpec> = {
  ".txt": { mimeType: "text/plain", category: "text" },
  ".md": { mimeType: "text/markdown", category: "text" },
  ".markdown": { mimeType: "text/markdown", category: "text" },
  ".csv": { mimeType: "text/csv", category: "text" },
  ".json": { mimeType: "application/json", category: "text" },
  ".log": { mimeType: "text/plain", category: "text" },
  ".pdf": { mimeType: "application/pdf", category: "pdf" },
  ".png": { mimeType: "image/png", category: "image" },
  ".jpg": { mimeType: "image/jpeg", category: "image" },
  ".jpeg": { mimeType: "image/jpeg", category: "image" },
  ".webp": { mimeType: "image/webp", category: "image" },
};

export const ACCEPT_ATTRIBUTE = Object.keys(ALLOWED_EXTENSIONS).join(",");

export function getFileExtension(name: string): string {
  const clean = name.trim().toLowerCase();
  const idx = clean.lastIndexOf(".");
  if (idx <= 0 || idx === clean.length - 1) return "";
  return clean.slice(idx);
}

export function sanitizeFileName(raw: string): string {
  const base = raw
    .replace(/\\/g, "/")
    .split("/")
    .pop() ?? "document";
  const cleaned = base
    .replace(/[\u0000-\u001f\u007f"<>:|?*]/g, "")
    .replace(/\s+/g, "-")
    .replace(/\.{2,}/g, ".")
    .replace(/^[.-]+/, "")
    .slice(0, 120);
  return cleaned || "document";
}

export function toAsciiHeaderFileName(raw: string): string {
  return sanitizeFileName(raw).replace(/[^\x20-\x7e]/g, "_");
}

export function validateUploadedFile(
  fileName: string,
  bytes: Buffer,
):
  | { ok: true; safeName: string; mimeType: string; category: "text" | "pdf" | "image" }
  | { ok: false; status: number; error: string } {
  const safeName = sanitizeFileName(fileName);
  if (bytes.byteLength === 0) {
    return { ok: false, status: 400, error: "File is empty." };
  }
  if (bytes.byteLength > MAX_UPLOAD_BYTES) {
    return { ok: false, status: 413, error: "File exceeds the 5 MB upload limit." };
  }
  const ext = getFileExtension(safeName);
  const spec = ALLOWED_EXTENSIONS[ext];
  if (!spec) {
    return {
      ok: false,
      status: 400,
      error: "Unsupported file type. Allowed: .txt, .md, .csv, .json, .log, .pdf, .png, .jpg, .webp.",
    };
  }

  // Verify binary magic bytes for non-text uploads.
  if (spec.category === "pdf") {
    if (bytes.subarray(0, 5).toString("ascii") !== "%PDF-") {
      return { ok: false, status: 400, error: "File does not appear to be a valid PDF." };
    }
  } else if (spec.mimeType === "image/png") {
    const sig = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    if (bytes.byteLength < 8 || !bytes.subarray(0, 8).equals(sig)) {
      return { ok: false, status: 400, error: "File does not appear to be a valid PNG image." };
    }
  } else if (spec.mimeType === "image/jpeg") {
    if (bytes.byteLength < 3 || bytes[0] !== 0xff || bytes[1] !== 0xd8 || bytes[2] !== 0xff) {
      return { ok: false, status: 400, error: "File does not appear to be a valid JPEG image." };
    }
  } else if (spec.mimeType === "image/webp") {
    if (
      bytes.byteLength < 12 ||
      bytes.subarray(0, 4).toString("ascii") !== "RIFF" ||
      bytes.subarray(8, 12).toString("ascii") !== "WEBP"
    ) {
      return { ok: false, status: 400, error: "File does not appear to be a valid WebP image." };
    }
  } else if (spec.category === "text") {
    // Reject binary payloads masquerading as text.
    const sample = bytes.subarray(0, Math.min(bytes.byteLength, 4096));
    if (sample.includes(0x00)) {
      return { ok: false, status: 400, error: "Text files cannot contain binary data." };
    }
  }

  return { ok: true, safeName, mimeType: spec.mimeType, category: spec.category };
}

export function isImageMimeType(mimeType: string | null | undefined): boolean {
  return mimeType === "image/png" || mimeType === "image/jpeg" || mimeType === "image/webp";
}

export function isTextMimeType(mimeType: string | null | undefined): boolean {
  if (!mimeType) return false;
  return (
    mimeType.startsWith("text/") ||
    mimeType === "application/json"
  );
}

export function formatBytes(bytes: number | null | undefined): string {
  if (bytes === null || bytes === undefined || Number.isNaN(bytes)) return "";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}
