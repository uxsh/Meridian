"use client";

import Link from "next/link";
import { useRef, useState } from "react";
import type { DragEvent, FormEvent } from "react";
import { useRouter } from "next/navigation";
import { useToast } from "@/app/components/toast-provider";
import { formatDate } from "@/lib/format-date";
import { useFocusTrap } from "@/app/components/use-focus-trap";
import {
  ACCEPT_ATTRIBUTE,
  MAX_UPLOAD_BYTES,
  formatBytes,
  isImageMimeType,
} from "@/lib/documents";

export type SavedDocumentItem = {
  id: string;
  title: string;
  kind: string;
  fileName: string | null;
  mimeType: string | null;
  fileSize: number | null;
  contentHash: string;
  chunkCount: number;
  createdAt: string;
};

type Citation = {
  chunkId: string;
  documentId: string;
  messageId?: string;
  channelSlug?: string;
  title: string;
  kind: string;
  quote: string;
};

type PreviewDoc = {
  id: string;
  title: string;
  kind: string;
  fileName: string | null;
  mimeType: string | null;
  fileSize: number | null;
  contentHash: string;
  chunks: Array<{ id: string; ordinal: number; content: string }>;
};

export function DocumentTools({
  slug,
  canEdit,
  initialDocuments,
}: {
  slug: string;
  canEdit: boolean;
  initialDocuments: SavedDocumentItem[];
}) {
  const router = useRouter();
  const { pushToast } = useToast();
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const addModalRef = useRef<HTMLDivElement | null>(null);
  const previewModalRef = useRef<HTMLDivElement | null>(null);

  const [showAddModal, setShowAddModal] = useState(false);
  const [mode, setMode] = useState<"upload" | "paste">("upload");
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [dragging, setDragging] = useState(false);
  const [uploadTitle, setUploadTitle] = useState("");
  const [uploadKind, setUploadKind] = useState("LAUNCH_BRIEF");
  const [uploadNotes, setUploadNotes] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [results, setResults] = useState<Citation[]>([]);
  const [searchedQuery, setSearchedQuery] = useState("");
  const [message, setMessage] = useState("");
  const [isError, setIsError] = useState(false);
  const [documents, setDocuments] = useState<SavedDocumentItem[]>(initialDocuments);
  const [savedDocIds, setSavedDocIds] = useState<Set<string>>(() => new Set());
  const [previewDoc, setPreviewDoc] = useState<PreviewDoc | null>(null);
  const [previewLoading, setPreviewLoading] = useState(false);

  useFocusTrap(addModalRef, showAddModal, () => setShowAddModal(false));
  useFocusTrap(previewModalRef, Boolean(previewDoc), () => setPreviewDoc(null));

  async function copyHash(hash: string) {
    try {
      await navigator.clipboard.writeText(hash);
      pushToast("Copied SHA-256 hash.", "success");
    } catch {
      pushToast("Could not copy hash to clipboard.", "error");
    }
  }

  async function toggleSaveDoc(documentId: string) {
    try {
      const response = await fetch(`/api/w/${slug}/saved`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ documentId }),
      });
      if (!response.ok) return;
      const data = (await response.json()) as { saved: boolean };
      setSavedDocIds((prev) => {
        const next = new Set(prev);
        if (data.saved) next.add(documentId);
        else next.delete(documentId);
        return next;
      });
      pushToast(data.saved ? "Saved to your bookmarks." : "Removed from bookmarks.", "info");
    } catch {
      pushToast("Could not update bookmark.", "error");
    }
  }

  function pickFile(file: File | null) {
    setMessage("");
    setIsError(false);
    if (!file) {
      setSelectedFile(null);
      return;
    }
    if (file.size === 0) {
      setSelectedFile(null);
      setIsError(true);
      setMessage("That file is empty.");
      return;
    }
    if (file.size > MAX_UPLOAD_BYTES) {
      setSelectedFile(null);
      setIsError(true);
      setMessage("File exceeds the 5 MB upload limit.");
      return;
    }
    setSelectedFile(file);
    if (!uploadTitle.trim()) {
      setUploadTitle(file.name.replace(/\.[^.]+$/, "").replace(/[-_]+/g, " ").trim());
    }
  }

  function handleDrop(event: DragEvent<HTMLDivElement>) {
    event.preventDefault();
    setDragging(false);
    const file = event.dataTransfer.files?.[0] ?? null;
    pickFile(file);
  }

  async function handleUpload(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selectedFile) {
      setIsError(true);
      setMessage("Choose a file from your device first.");
      return;
    }
    setSubmitting(true);
    setMessage("");
    setIsError(false);
    try {
      const formData = new FormData();
      formData.append("file", selectedFile);
      formData.append("title", uploadTitle.trim());
      formData.append("kind", uploadKind);
      formData.append("notes", uploadNotes.trim());

      const response = await fetch(`/api/w/${slug}/documents/upload`, {
        method: "POST",
        body: formData,
      });
      const data = (await response.json()) as {
        document?: {
          id: string;
          title: string;
          kind: string;
          fileName: string | null;
          mimeType: string | null;
          fileSize: number | null;
          contentHash: string;
          createdAt: string;
        };
        duplicate?: boolean;
        error?: string;
      };
      if (!response.ok || !data.document) {
        const msg = data.error ?? "File could not be uploaded.";
        setIsError(true);
        setMessage(msg);
        pushToast(msg, "error");
        return;
      }
      if (!data.duplicate) {
        setDocuments((prev) => [
          {
            id: data.document!.id,
            title: data.document!.title,
            kind: data.document!.kind,
            fileName: data.document!.fileName,
            mimeType: data.document!.mimeType,
            fileSize: data.document!.fileSize,
            contentHash: data.document!.contentHash,
            chunkCount: 1,
            createdAt: data.document!.createdAt,
          },
          ...prev,
        ]);
      }
      const msg = data.duplicate
        ? "This exact file is already saved in the workspace."
        : `Uploaded "${data.document.fileName ?? data.document.title}" and indexed for search.`;
      setMessage(msg);
      pushToast(msg, data.duplicate ? "info" : "success");
      setSelectedFile(null);
      setUploadTitle("");
      setUploadNotes("");
      if (fileInputRef.current) fileInputRef.current.value = "";
      setShowAddModal(false);
      router.refresh();
    } catch {
      setIsError(true);
      setMessage("Network error while uploading file.");
      pushToast("Network error while uploading file.", "error");
    } finally {
      setSubmitting(false);
    }
  }

  async function handlePasteIngest(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    setSubmitting(true);
    setMessage("");
    setIsError(false);
    try {
      const response = await fetch(`/api/w/${slug}/ingest`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          title: data.get("title"),
          content: data.get("content"),
          kind: data.get("kind"),
        }),
      });
      const result = (await response.json()) as {
        document?: {
          id: string;
          title: string;
          kind: string;
          contentHash: string;
          createdAt: string;
        };
        duplicate?: boolean;
        error?: string;
      };
      if (!response.ok || !result.document) {
        const msg = result.error ?? "Document could not be added.";
        setIsError(true);
        setMessage(msg);
        pushToast(msg, "error");
        return;
      }
      if (!result.duplicate) {
        setDocuments((prev) => [
          {
            id: result.document!.id,
            title: result.document!.title,
            kind: result.document!.kind,
            fileName: null,
            mimeType: "text/plain",
            fileSize: null,
            contentHash: result.document!.contentHash,
            chunkCount: 1,
            createdAt: result.document!.createdAt,
          },
          ...prev,
        ]);
      }
      const msg = result.duplicate
        ? "This exact document is already in the workspace."
        : "Document added and indexed.";
      setMessage(msg);
      pushToast(msg, result.duplicate ? "info" : "success");
      form.reset();
      setShowAddModal(false);
      router.refresh();
    } catch {
      setIsError(true);
      setMessage("Network error while saving document.");
      pushToast("Network error while saving document.", "error");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleSearch(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const q = String(new FormData(event.currentTarget).get("q") ?? "").trim();
    if (!q) return;
    setMessage("");
    setIsError(false);
    setSearchedQuery(q);
    try {
      const response = await fetch(`/api/w/${slug}/search?q=${encodeURIComponent(q)}`);
      const result = (await response.json()) as { results?: Citation[]; error?: string };
      if (!response.ok) {
        setIsError(true);
        setMessage(result.error ?? "Search failed.");
        return;
      }
      setResults(result.results ?? []);
      if ((result.results ?? []).length === 0) {
        setMessage(`No matches found for "${q}".`);
      }
    } catch {
      setIsError(true);
      setMessage("Search service is unavailable.");
    }
  }

  async function openPreview(documentId: string) {
    setPreviewLoading(true);
    setMessage("");
    setIsError(false);
    try {
      const response = await fetch(`/api/w/${slug}/documents/${documentId}`);
      const data = (await response.json()) as { document?: PreviewDoc; error?: string };
      if (!response.ok || !data.document) {
        setIsError(true);
        setMessage(data.error ?? "Could not load document preview.");
        return;
      }
      setPreviewDoc(data.document);
    } catch {
      setIsError(true);
      setMessage("Could not load document preview.");
    } finally {
      setPreviewLoading(false);
    }
  }

  async function handleDelete(doc: SavedDocumentItem) {
    if (!canEdit) return;
    setDeletingId(doc.id);
    setMessage("");
    setIsError(false);
    try {
      const response = await fetch(`/api/w/${slug}/documents/${doc.id}`, {
        method: "DELETE",
      });
      const data = (await response.json()) as { error?: string };
      if (!response.ok) {
        const msg = data.error ?? "Could not delete document.";
        setIsError(true);
        setMessage(msg);
        pushToast(msg, "error");
        return;
      }
      setDocuments((prev) => prev.filter((item) => item.id !== doc.id));
      if (previewDoc?.id === doc.id) setPreviewDoc(null);
      const msg = `Deleted "${doc.title}".`;
      setMessage(msg);
      pushToast(msg, "info");
      router.refresh();
    } catch {
      setIsError(true);
      setMessage("Network error while deleting document.");
      pushToast("Network error while deleting document.", "error");
    } finally {
      setDeletingId(null);
    }
  }

  return (
    <div className="stack" style={{ marginBottom: 17 }}>
      {/* Search & Primary Action lead the Docs screen */}
      <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
        <form className="toolbar" onSubmit={handleSearch} style={{ flex: 1, minWidth: 240, margin: 0 }}>
          <input
            className="search-input"
            name="q"
            placeholder="Search messages and docs (try in:#general, from:alex, kind:doc)…"
            aria-label="Search workspace knowledge"
            required
          />
          <button className="small-button" type="submit">Search</button>
        </form>
        {canEdit && (
          <button
            type="button"
            className="button button-primary"
            onClick={() => {
              setMessage("");
              setIsError(false);
              setShowAddModal(true);
            }}
          >
            + Add document
          </button>
        )}
      </div>

      <p style={{ margin: "-6px 0 0", color: "var(--muted)", fontSize: 12 }}>
        Filters: <code className="inline-kbd">in:#general</code> <code className="inline-kbd">from:alex</code> <code className="inline-kbd">kind:message</code> <code className="inline-kbd">kind:doc</code> <code className="inline-kbd">kind:saved</code>
      </p>

      {!canEdit && (
        <div className="callout" role="status">
          Viewer role: you can search, preview, and download documents. Ask a Member or Admin to upload new files.
        </div>
      )}

      {message && (
        <p className={isError ? "form-error" : "success-message"} role="status" style={{ margin: 0 }}>
          {message}
        </p>
      )}

      {results.length > 0 && (
        <section className="panel glass-card-strong" aria-label="Search results">
          <div className="panel-head">
            <h2>Search results for &ldquo;{searchedQuery}&rdquo;</h2>
            <span className="tabular">{results.length} found</span>
          </div>
          {results.map((result) => (
            <article className="doc-item" key={`${result.kind}-${result.chunkId}`}>
              <div style={{ minWidth: 0 }}>
                <h3>{result.title}</h3>
                <p>{result.quote}</p>
              </div>
              <div style={{ display: "flex", alignItems: "center", gap: 8, flexShrink: 0, flexWrap: "wrap" }}>
                <span className="pill">{result.kind.replaceAll("_", " ")}</span>
                {result.kind === "MESSAGE" && result.channelSlug ? (
                  <Link
                    href={`/w/${slug}/channels/${result.channelSlug}${result.messageId ? `?msg=${encodeURIComponent(result.messageId)}` : ""}`}
                    className="small-button"
                  >
                    Open chat
                  </Link>
                ) : (
                  <button
                    type="button"
                    className="small-button"
                    onClick={() => void openPreview(result.documentId)}
                  >
                    Preview
                  </button>
                )}
              </div>
            </article>
          ))}
        </section>
      )}

      <section className="panel glass-card-strong">
        <div className="panel-head">
          <h2>Saved documents</h2>
          <span className="tabular">{documents.length} saved</span>
        </div>
        {documents.length === 0 ? (
          <div className="empty-state" style={{ display: "grid", gap: 12, justifyItems: "center", padding: 36 }}>
            <span>No documents yet.</span>
            {canEdit && (
              <button
                type="button"
                className="button button-primary"
                onClick={() => setShowAddModal(true)}
              >
                + Add document
              </button>
            )}
          </div>
        ) : (
          <div className="doc-list">
            {documents.map((document) => (
              <article className="doc-item" key={document.id}>
                <div style={{ minWidth: 0 }}>
                  <h3>{document.title}</h3>
                  <p className="tabular">
                    {document.kind.replaceAll("_", " ").toLowerCase()}
                    {document.fileName ? ` · ${document.fileName}` : ""}
                    {document.fileSize ? ` · ${formatBytes(document.fileSize)}` : ""}
                    {` · ${document.chunkCount} chunk${document.chunkCount === 1 ? "" : "s"} · ${formatDate(document.createdAt)}`}
                  </p>
                </div>
                <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap", flexShrink: 0 }}>
                  <button
                    type="button"
                    className="sha-chip"
                    onClick={() => void copyHash(document.contentHash)}
                    aria-label={`Copy SHA-256 hash for ${document.title}`}
                    title={`Copy full SHA-256: ${document.contentHash}`}
                  >
                    sha256:{document.contentHash.slice(0, 8)}
                  </button>
                  <button
                    type="button"
                    className={savedDocIds.has(document.id) ? "small-button approve" : "small-button"}
                    onClick={() => void toggleSaveDoc(document.id)}
                  >
                    {savedDocIds.has(document.id) ? "Saved" : "Save"}
                  </button>
                  <button
                    type="button"
                    className="small-button"
                    disabled={previewLoading}
                    onClick={() => void openPreview(document.id)}
                  >
                    Preview
                  </button>
                  <a
                    className="small-button"
                    href={`/api/w/${slug}/documents/${document.id}/download`}
                    download={document.fileName ?? `${document.title}.txt`}
                  >
                    Download
                  </a>
                  {canEdit && (
                    <button
                      type="button"
                      className="small-button reject"
                      disabled={deletingId === document.id}
                      onClick={() => void handleDelete(document)}
                    >
                      {deletingId === document.id ? "Deleting…" : "Delete"}
                    </button>
                  )}
                </div>
              </article>
            ))}
          </div>
        )}
      </section>

      {showAddModal && canEdit && (
        <div
          className="modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label="Add document"
          onClick={(event) => {
            if (event.target === event.currentTarget) setShowAddModal(false);
          }}
        >
          <div ref={addModalRef} className="modal-card glass-modal stack" style={{ maxWidth: 640 }}>
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, flexWrap: "wrap" }}>
              <h2 style={{ margin: 0 }}>Add document</h2>
              <div style={{ display: "inline-flex", gap: 6, alignItems: "center" }}>
                <button
                  type="button"
                  className={mode === "upload" ? "filter-chip active" : "filter-chip"}
                  onClick={() => {
                    setMode("upload");
                    setMessage("");
                    setIsError(false);
                  }}
                >
                  Upload file
                </button>
                <button
                  type="button"
                  className={mode === "paste" ? "filter-chip active" : "filter-chip"}
                  onClick={() => {
                    setMode("paste");
                    setMessage("");
                    setIsError(false);
                  }}
                >
                  Paste text
                </button>
                <button
                  type="button"
                  className="small-button"
                  aria-label="Close add document modal"
                  onClick={() => setShowAddModal(false)}
                >
                  Close
                </button>
              </div>
            </div>

            {mode === "upload" ? (
              <form className="stack" onSubmit={handleUpload}>
                <div
                  onDragOver={(event) => {
                    event.preventDefault();
                    setDragging(true);
                  }}
                  onDragLeave={() => setDragging(false)}
                  onDrop={handleDrop}
                  onClick={() => fileInputRef.current?.click()}
                  role="button"
                  tabIndex={0}
                  onKeyDown={(event) => {
                    if (event.key === "Enter" || event.key === " ") {
                      event.preventDefault();
                      fileInputRef.current?.click();
                    }
                  }}
                  aria-label="Choose a file to upload from your device"
                  style={{
                    border: `1.5px dashed ${dragging || selectedFile ? "var(--accent-bright)" : "var(--glass-tier3-border)"}`,
                    borderRadius: 14,
                    padding: "22px 18px",
                    textAlign: "center",
                    cursor: "pointer",
                    background: dragging ? "var(--accent-soft)" : "var(--glass-tier3-bg)",
                  }}
                >
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept={ACCEPT_ATTRIBUTE}
                    style={{ display: "none" }}
                    onChange={(event) => pickFile(event.currentTarget.files?.[0] ?? null)}
                  />
                  {selectedFile ? (
                    <div>
                      <strong style={{ display: "block", fontSize: 14, color: "var(--ink)" }}>
                        {selectedFile.name}
                      </strong>
                      <span className="tabular" style={{ fontSize: 12, color: "var(--muted)" }}>
                        {formatBytes(selectedFile.size)} · click to choose a different file
                      </span>
                    </div>
                  ) : (
                    <div>
                      <strong style={{ display: "block", fontSize: 14, color: "var(--ink)" }}>
                        Drop a file here or click to browse
                      </strong>
                      <span style={{ fontSize: 12, color: "var(--muted)" }}>
                        Max 5 MB · .txt, .md, .csv, .json, .log, .pdf, .png, .jpg, .webp
                      </span>
                    </div>
                  )}
                </div>

                <div className="form-row">
                  <label className="field" style={{ margin: 0 }}>
                    DOCUMENT TITLE (OPTIONAL)
                    <input
                      value={uploadTitle}
                      onChange={(event) => setUploadTitle(event.currentTarget.value)}
                      maxLength={180}
                      placeholder="Uses file name if left blank"
                    />
                  </label>
                  <label className="field" style={{ margin: 0 }}>
                    DOCUMENT TYPE
                    <select
                      value={uploadKind}
                      onChange={(event) => setUploadKind(event.currentTarget.value)}
                    >
                      <option value="LAUNCH_BRIEF">Launch brief</option>
                      <option value="MEETING_TRANSCRIPT">Meeting transcript</option>
                      <option value="STATUS_UPDATE">Status update</option>
                    </select>
                  </label>
                </div>
                <label className="field" style={{ margin: 0 }}>
                  NOTES (OPTIONAL — PDF &amp; TEXT FILES ARE INDEXED AUTOMATICALLY)
                  <textarea
                    value={uploadNotes}
                    onChange={(event) => setUploadNotes(event.currentTarget.value)}
                    rows={2}
                    maxLength={4000}
                    placeholder="Add a short summary or keywords for this file…"
                  />
                </label>
                <div style={{ display: "flex", justifyContent: "flex-end", gap: 8 }}>
                  <button type="button" className="small-button" onClick={() => setShowAddModal(false)}>
                    Cancel
                  </button>
                  <button
                    className="button button-primary"
                    type="submit"
                    disabled={submitting || !selectedFile}
                  >
                    {submitting ? "Uploading…" : "Upload to workspace"}
                  </button>
                </div>
              </form>
            ) : (
              <form className="stack" onSubmit={handlePasteIngest}>
                <div className="form-row">
                  <label className="field" style={{ margin: 0 }}>
                    DOCUMENT TITLE
                    <input
                      name="title"
                      required
                      maxLength={180}
                      placeholder="Launch brief — autumn release"
                    />
                  </label>
                  <label className="field" style={{ margin: 0 }}>
                    DOCUMENT TYPE
                    <select name="kind" defaultValue="LAUNCH_BRIEF">
                      <option value="LAUNCH_BRIEF">Launch brief</option>
                      <option value="MEETING_TRANSCRIPT">Meeting transcript</option>
                      <option value="STATUS_UPDATE">Status update</option>
                    </select>
                  </label>
                </div>
                <label className="field" style={{ margin: 0 }}>
                  SOURCE CONTENT
                  <textarea
                    name="content"
                    required
                    rows={5}
                    maxLength={100000}
                    placeholder="Paste team notes or briefs to index for search and proposals."
                  />
                </label>
                <div style={{ display: "flex", justifyContent: "flex-end", gap: 8 }}>
                  <button type="button" className="small-button" onClick={() => setShowAddModal(false)}>
                    Cancel
                  </button>
                  <button className="button button-primary" type="submit" disabled={submitting}>
                    {submitting ? "Saving…" : "Save to workspace"}
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>
      )}

      {previewDoc && (
        <div
          className="modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label={`Preview ${previewDoc.title}`}
          onClick={(event) => {
            if (event.target === event.currentTarget) setPreviewDoc(null);
          }}
        >
          <div ref={previewModalRef} className="modal-card glass-modal stack" style={{ maxWidth: 720, maxHeight: "82vh", overflowY: "auto" }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 12, flexWrap: "wrap" }}>
              <div style={{ minWidth: 0 }}>
                <h2 style={{ margin: 0 }}>{previewDoc.title}</h2>
                <div style={{ display: "flex", alignItems: "center", gap: 8, marginTop: 6, flexWrap: "wrap" }}>
                  <span className="tabular" style={{ color: "var(--muted)", fontSize: 12.5 }}>
                    {previewDoc.fileName ? `${previewDoc.fileName}` : previewDoc.kind.replaceAll("_", " ").toLowerCase()}
                    {previewDoc.fileSize ? ` · ${formatBytes(previewDoc.fileSize)}` : ""}
                  </span>
                  <button
                    type="button"
                    className="sha-chip"
                    onClick={() => void copyHash(previewDoc.contentHash)}
                    aria-label="Copy SHA-256 hash"
                    title={`Copy full SHA-256: ${previewDoc.contentHash}`}
                  >
                    SHA-256 {previewDoc.contentHash.slice(0, 12)}
                  </button>
                </div>
              </div>
              <div style={{ display: "flex", gap: 8, flexShrink: 0 }}>
                <a
                  className="small-button"
                  href={`/api/w/${slug}/documents/${previewDoc.id}/download`}
                  download={previewDoc.fileName ?? `${previewDoc.title}.txt`}
                >
                  Download
                </a>
                <button
                  type="button"
                  className="small-button"
                  onClick={() => setPreviewDoc(null)}
                >
                  Close
                </button>
              </div>
            </div>

            {isImageMimeType(previewDoc.mimeType) && (
              <img
                src={`/api/w/${slug}/documents/${previewDoc.id}/download?inline=1`}
                alt={previewDoc.title}
                style={{
                  width: "100%",
                  maxHeight: 380,
                  objectFit: "contain",
                  borderRadius: 12,
                  border: "1px solid var(--glass-tier3-border)",
                  background: "var(--glass-tier3-bg)",
                }}
              />
            )}

            <div
              style={{
                whiteSpace: "pre-wrap",
                wordBreak: "break-word",
                fontSize: 13.5,
                lineHeight: 1.6,
                padding: 14,
                borderRadius: 12,
                border: "1px solid var(--glass-tier3-border)",
                background: "var(--glass-tier3-bg)",
                color: "var(--ink)",
                fontFamily: "var(--font-geist-mono), monospace",
              }}
            >
              {previewDoc.chunks.map((chunk) => chunk.content).join("\n\n")}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
