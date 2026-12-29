import { Jimp, JimpMime } from "jimp";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { resetSandboxData } from "./demo-mode";
import {
  generateImageThumbnail,
  scanAndThumbnailDocument,
  scanBufferForThreats,
} from "./media-scan";
import { prisma } from "./prisma";
import {
  buildStorageKey,
  createSigV4PresignedUrl,
  deleteObject,
  getObject,
  putObject,
  resetSandboxStorage,
} from "./storage";

describe("S3 SigV4 storage adapter and media scanning", () => {
  beforeEach(() => {
    vi.stubEnv("DEMO_MODE", "true");
    delete process.env.DATABASE_URL;
    resetSandboxData();
    resetSandboxStorage();
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("produces deterministic AWS SigV4 presigned URLs for PUT and GET", () => {
    const fixedNow = new Date("2026-12-28T15:30:00.000Z");
    const url = createSigV4PresignedUrl({
      method: "PUT",
      key: "workspaces/ws_1/documents/brief.pdf",
      contentType: "application/pdf",
      expiresSeconds: 300,
      now: fixedNow,
      config: {
        endpoint: "https://s3.us-east-1.amazonaws.com",
        region: "us-east-1",
        bucket: "meridian-media",
        accessKeyId: "AKIAIOSFODNN7EXAMPLE",
        secretAccessKey: "wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY",
        forcePathStyle: true,
      },
    });

    const parsed = new URL(url);
    expect(parsed.origin).toBe("https://s3.us-east-1.amazonaws.com");
    expect(parsed.pathname).toBe("/meridian-media/workspaces/ws_1/documents/brief.pdf");
    expect(parsed.searchParams.get("X-Amz-Algorithm")).toBe("AWS4-HMAC-SHA256");
    expect(parsed.searchParams.get("X-Amz-Credential")).toBe(
      "AKIAIOSFODNN7EXAMPLE/20261228/us-east-1/s3/aws4_request",
    );
    expect(parsed.searchParams.get("X-Amz-Date")).toBe("20261228T153000Z");
    expect(parsed.searchParams.get("X-Amz-Expires")).toBe("300");
    expect(parsed.searchParams.get("X-Amz-SignedHeaders")).toBe("content-type;host");
    expect(parsed.searchParams.get("X-Amz-Signature")).toMatch(/^[0-9a-f]{64}$/);
  });

  it("stores, fetches, and deletes binary objects in sandbox store", async () => {
    const key = buildStorageKey("ws_1", "documents", "notes.txt");
    const put = await putObject(key, Buffer.from("hello s3"), "text/plain");
    expect(put.provider).toBe("sandbox");

    const obj = await getObject(key);
    expect(obj?.buffer.toString("utf8")).toBe("hello s3");
    expect(obj?.mimeType).toBe("text/plain");

    await deleteObject(key);
    expect(await getObject(key)).toBeNull();
  });

  it("quarantines EICAR signature, PE executables, and active HTML script payloads", () => {
    const eicar = scanBufferForThreats(
      "notes.txt",
      "text/plain",
      Buffer.from("X5O!P%@AP[4\\PZX54(P^)7CC)7}$EICAR-STANDARD-ANTIVIRUS-TEST-FILE!$H+H*"),
    );
    expect(eicar.status).toBe("QUARANTINED");

    const exe = scanBufferForThreats(
      "payload.png",
      "image/png",
      Buffer.from([0x4d, 0x5a, 0x90, 0x00]),
    );
    expect(exe.status).toBe("QUARANTINED");

    const scriptText = scanBufferForThreats(
      "notes.txt",
      "text/plain",
      Buffer.from("Hello <script>fetch('https://evil.test')</script>"),
    );
    expect(scriptText.status).toBe("QUARANTINED");
  });

  it("resizes large PNG images into <= 320px thumbnails and persists CLEAN scan status", async () => {
    const img = new Jimp({ width: 640, height: 320, color: 0x3b82f6ff });
    const rawPng = await img.getBuffer(JimpMime.png);

    const thumb = await generateImageThumbnail(rawPng, 320);
    const thumbImg = await Jimp.fromBuffer(thumb);
    expect(thumbImg.width).toBe(320);
    expect(thumbImg.height).toBe(160);

    const ws = await prisma.workspace.create({
      data: { name: "Media", slug: "media-ws" },
    });
    const key = buildStorageKey(ws.id, "documents", "diagram.png");
    await putObject(key, rawPng, "image/png");

    const doc = await prisma.workspaceDocument.create({
      data: {
        workspaceId: ws.id,
        title: "Architecture Diagram",
        kind: "LAUNCH_BRIEF",
        fileName: "diagram.png",
        mimeType: "image/png",
        fileSize: rawPng.byteLength,
        storageKey: key,
        storageProvider: "sandbox",
        scanStatus: "PENDING",
        contentHash: "hash-png",
      },
    });

    const scan = await scanAndThumbnailDocument(ws.id, doc.id, "req-scan");
    expect(scan.scanStatus).toBe("CLEAN");
    expect(scan.thumbnailKey).toBeTruthy();

    const storedThumb = await getObject(scan.thumbnailKey!);
    expect(storedThumb).not.toBeNull();
    expect(storedThumb?.mimeType).toBe("image/png");
  });
});
