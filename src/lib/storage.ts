import { createHash, createHmac, randomUUID } from "node:crypto";
import { isDemoMode } from "@/lib/demo-mode";
import { sanitizeFileName } from "@/lib/documents";

export type S3StorageConfig = {
  endpoint: string;
  region: string;
  bucket: string;
  accessKeyId: string;
  secretAccessKey: string;
  forcePathStyle: boolean;
};

type StoredObject = {
  buffer: Buffer;
  mimeType: string;
  updatedAt: number;
};

const globalForStorage = globalThis as typeof globalThis & {
  meridianObjectStore?: Map<string, StoredObject>;
};

function getSandboxObjectStore(): Map<string, StoredObject> {
  if (!globalForStorage.meridianObjectStore) {
    globalForStorage.meridianObjectStore = new Map<string, StoredObject>();
  }
  return globalForStorage.meridianObjectStore;
}

export function resetSandboxStorage(): void {
  globalForStorage.meridianObjectStore?.clear();
}

export function getS3Config(): S3StorageConfig | null {
  const endpoint = process.env.S3_ENDPOINT?.trim() ?? "";
  const bucket = process.env.S3_BUCKET?.trim() ?? "";
  const accessKeyId = process.env.S3_ACCESS_KEY_ID?.trim() ?? "";
  const secretAccessKey = process.env.S3_SECRET_ACCESS_KEY?.trim() ?? "";
  if (!endpoint || !bucket || !accessKeyId || !secretAccessKey) {
    return null;
  }
  return {
    endpoint: endpoint.replace(/\/+$/, ""),
    region: process.env.S3_REGION?.trim() || "auto",
    bucket,
    accessKeyId,
    secretAccessKey,
    forcePathStyle: process.env.S3_FORCE_PATH_STYLE !== "false",
  };
}

export function isS3Configured(): boolean {
  return !isDemoMode() && getS3Config() !== null;
}

export function activeStorageProvider(): "s3" | "sandbox" {
  return isS3Configured() ? "s3" : "sandbox";
}

export function buildStorageKey(
  workspaceId: string,
  folder: "documents" | "thumbnails" | "emojis",
  fileName: string,
): string {
  const safe = sanitizeFileName(fileName);
  return `workspaces/${workspaceId}/${folder}/${randomUUID()}-${safe}`;
}

function sha256Hex(value: Buffer | string): string {
  return createHash("sha256").update(value).digest("hex");
}

function hmacSha256(key: Buffer | string, data: string): Buffer {
  return createHmac("sha256", key).update(data, "utf8").digest();
}

function encodeRfc3986Path(key: string): string {
  return key
    .split("/")
    .map((seg) => encodeURIComponent(seg))
    .join("/");
}

function encodeQueryParam(value: string): string {
  return encodeURIComponent(value).replace(
    /[!'()*]/g,
    (ch) => `%${ch.charCodeAt(0).toString(16).toUpperCase()}`,
  );
}

function resolveObjectTarget(config: S3StorageConfig, key: string): {
  url: URL;
  canonicalUri: string;
} {
  const cleanKey = key.replace(/^\/+/, "");
  const base = new URL(config.endpoint);
  const basePath = base.pathname.replace(/\/+$/, "");

  if (config.forcePathStyle) {
    const path = `${basePath}/${encodeURIComponent(config.bucket)}/${encodeRfc3986Path(cleanKey)}`;
    const url = new URL(`${base.origin}${path}`);
    return { url, canonicalUri: url.pathname };
  }

  const virtualOrigin = `${base.protocol}//${config.bucket}.${base.host}`;
  const path = `${basePath}/${encodeRfc3986Path(cleanKey)}`;
  const url = new URL(`${virtualOrigin}${path}`);
  return { url, canonicalUri: url.pathname };
}

function formatAmzDate(date: Date): { amzDate: string; dateStamp: string } {
  const iso = date.toISOString().replace(/[:-]|\.\d{3}/g, "");
  return {
    amzDate: iso,
    dateStamp: iso.slice(0, 8),
  };
}

function deriveSigningKey(
  secretAccessKey: string,
  dateStamp: string,
  region: string,
  service = "s3",
): Buffer {
  const kDate = hmacSha256(`AWS4${secretAccessKey}`, dateStamp);
  const kRegion = hmacSha256(kDate, region);
  const kService = hmacSha256(kRegion, service);
  return hmacSha256(kService, "aws4_request");
}

/**
 * Generates an AWS SigV4 presigned URL (PUT or GET) without requiring external AWS SDK packages.
 */
export function createSigV4PresignedUrl(input: {
  method: "PUT" | "GET" | "DELETE";
  key: string;
  expiresSeconds?: number;
  contentType?: string;
  config?: S3StorageConfig;
  now?: Date;
}): string {
  const config = input.config ?? getS3Config();
  if (!config) {
    throw new Error("S3 object storage is not configured");
  }
  const now = input.now ?? new Date();
  const expiresSeconds = Math.max(30, Math.min(input.expiresSeconds ?? 300, 3600));
  const { amzDate, dateStamp } = formatAmzDate(now);
  const { url, canonicalUri } = resolveObjectTarget(config, input.key);
  const credentialScope = `${dateStamp}/${config.region}/s3/aws4_request`;

  const queryParams: Array<[string, string]> = [
    ["X-Amz-Algorithm", "AWS4-HMAC-SHA256"],
    ["X-Amz-Credential", `${config.accessKeyId}/${credentialScope}`],
    ["X-Amz-Date", amzDate],
    ["X-Amz-Expires", String(expiresSeconds)],
    ["X-Amz-SignedHeaders", input.contentType ? "content-type;host" : "host"],
  ];
  queryParams.sort(([a], [b]) => a.localeCompare(b));

  const canonicalQuery = queryParams
    .map(([k, v]) => `${encodeQueryParam(k)}=${encodeQueryParam(v)}`)
    .join("&");

  const canonicalHeaders = input.contentType
    ? `content-type:${input.contentType}\nhost:${url.host}\n`
    : `host:${url.host}\n`;
  const signedHeaders = input.contentType ? "content-type;host" : "host";

  const canonicalRequest = [
    input.method,
    canonicalUri,
    canonicalQuery,
    canonicalHeaders,
    signedHeaders,
    "UNSIGNED-PAYLOAD",
  ].join("\n");

  const stringToSign = [
    "AWS4-HMAC-SHA256",
    amzDate,
    credentialScope,
    sha256Hex(canonicalRequest),
  ].join("\n");

  const signingKey = deriveSigningKey(
    config.secretAccessKey,
    dateStamp,
    config.region,
    "s3",
  );
  const signature = hmacSha256(signingKey, stringToSign).toString("hex");
  return `${url.origin}${canonicalUri}?${canonicalQuery}&X-Amz-Signature=${signature}`;
}

export async function putObject(
  key: string,
  buffer: Buffer,
  mimeType: string,
): Promise<{ provider: "s3" | "sandbox"; key: string }> {
  const config = !isDemoMode() ? getS3Config() : null;
  if (!config) {
    getSandboxObjectStore().set(key, {
      buffer: Buffer.from(buffer),
      mimeType,
      updatedAt: Date.now(),
    });
    return { provider: "sandbox", key };
  }

  const presignedPut = createSigV4PresignedUrl({
    method: "PUT",
    key,
    contentType: mimeType,
    config,
  });
  const response = await fetch(presignedPut, {
    method: "PUT",
    headers: {
      "content-type": mimeType,
    },
    body: new Uint8Array(buffer),
  });
  if (!response.ok) {
    const errText = await response.text().catch(() => "");
    throw new Error(`S3 PUT failed (${response.status}): ${errText.slice(0, 180)}`);
  }
  return { provider: "s3", key };
}

export async function getObject(
  key: string,
): Promise<{ buffer: Buffer; mimeType?: string } | null> {
  const config = !isDemoMode() ? getS3Config() : null;
  if (!config) {
    const entry = getSandboxObjectStore().get(key);
    return entry ? { buffer: entry.buffer, mimeType: entry.mimeType } : null;
  }

  const presignedGet = createSigV4PresignedUrl({
    method: "GET",
    key,
    config,
  });
  const response = await fetch(presignedGet, { method: "GET" });
  if (response.status === 404) return null;
  if (!response.ok) {
    throw new Error(`S3 GET failed (${response.status})`);
  }
  const arrayBuffer = await response.arrayBuffer();
  return {
    buffer: Buffer.from(arrayBuffer),
    mimeType: response.headers.get("content-type") ?? undefined,
  };
}

export async function deleteObject(key: string): Promise<void> {
  if (!key) return;
  const config = !isDemoMode() ? getS3Config() : null;
  if (!config) {
    getSandboxObjectStore().delete(key);
    return;
  }
  const presignedDelete = createSigV4PresignedUrl({
    method: "DELETE",
    key,
    config,
  });
  await fetch(presignedDelete, { method: "DELETE" }).catch(() => undefined);
}
