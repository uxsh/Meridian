import { describe, expect, it } from "vitest";
import {
  MAX_UPLOAD_BYTES,
  formatBytes,
  isImageMimeType,
  sanitizeFileName,
  validateUploadedFile,
} from "@/lib/documents";

describe("document upload validation", () => {
  it("sanitizes filenames against path traversal and control characters", () => {
    expect(sanitizeFileName("../../etc/passwd")).toBe("passwd");
    expect(sanitizeFileName("C:\\tmp\\launch brief (v2).md")).toBe("launch-brief-(v2).md");
    expect(sanitizeFileName("..hidden..file.txt")).toBe("hidden.file.txt");
  });

  it("accepts safe text and markdown files", () => {
    const res = validateUploadedFile("notes.md", Buffer.from("# Launch notes\nReady."));
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.mimeType).toBe("text/markdown");
      expect(res.category).toBe("text");
    }
  });

  it("rejects unsafe extensions like HTML, SVG, and executables", () => {
    expect(validateUploadedFile("page.html", Buffer.from("<script>alert(1)</script>")).ok).toBe(false);
    expect(validateUploadedFile("icon.svg", Buffer.from("<svg onload=alert(1)>")).ok).toBe(false);
    expect(validateUploadedFile("tool.sh", Buffer.from("#!/bin/sh")).ok).toBe(false);
  });

  it("verifies binary magic bytes for PDF and PNG uploads", () => {
    expect(validateUploadedFile("fake.pdf", Buffer.from("not a pdf")).ok).toBe(false);
    expect(validateUploadedFile("real.pdf", Buffer.from("%PDF-1.7\n...")).ok).toBe(true);

    const pngHeader = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00]);
    expect(validateUploadedFile("fake.png", Buffer.from("hello png")).ok).toBe(false);
    expect(validateUploadedFile("real.png", pngHeader).ok).toBe(true);
  });

  it("rejects empty files and files exceeding 5 MB", () => {
    expect(validateUploadedFile("empty.txt", Buffer.alloc(0)).ok).toBe(false);
    expect(validateUploadedFile("huge.txt", Buffer.alloc(MAX_UPLOAD_BYTES + 1, 0x61)).ok).toBe(false);
  });

  it("formats sizes and detects safe raster images", () => {
    expect(formatBytes(512)).toBe("512 B");
    expect(formatBytes(2048)).toBe("2.0 KB");
    expect(isImageMimeType("image/png")).toBe(true);
    expect(isImageMimeType("image/svg+xml")).toBe(false);
  });
});
