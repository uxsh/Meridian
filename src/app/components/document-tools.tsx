"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import type { DragEvent, FormEvent } from "react";
import { useRouter } from "next/navigation";
import { useToast } from "@/app/components/toast-provider";
import { formatDate } from "@/lib/format-date";
import { useFocusTrap } from "@/app/components/use-focus-trap";
import { DocCollaborativeEditor } from "@/app/components/doc-collaborative-editor";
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
  docVersion?: number;
  indexingStatus?: string;
  scanStatus?: string;
  thumbnailKey?: string | null;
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
  sectionTitle?: string | null;
  headingPath?: string | null;
};

type PreviewDoc = {
  id: string;
  title: string;
  kind: string;
  fileName: string | null;
  mimeType: string | null;
  fileSize: number | null;
  contentHash: string;
  docVersion?: number;
  indexingStatus?: string;
  scanStatus?: string;
  chunks: Array<{
    id: string;
    ordinal: number;
    content: string;
    sectionTitle?: string | null;
    headingPath?: string | null;
  }>;
};

const QUICK_FILTERS = [
  "in:#general",
  "from:alex",
  "kind:doc",
  "kind:message",
  "kind:saved",
] as const;

export function DocumentTools({
  slug,
  canEdit,
  initialDocuments,
  initialSelectedDocId,
  initialChunkId,
  initialQuery,
}: {
  slug: string;
  canEdit: boolean;
  initialDocuments: SavedDocumentItem[];
  initialSelectedDocId?: string;
  initialChunkId?: string;
  initialQuery?: string;
}) {
  const router = useRouter();
  const { pushToast } = useToast();
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const addModalRef = useRef<HTMLDivElement | null>(null);

  const [showAddModal, setShowAddModal] = useState(false);
  const [mode, setMode] = useState<"upload" | "paste">("upload");
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [dragging, setDragging] = useState(false);
  const [uploadTitle, setUploadTitle] = useState("");
  const [uploadKind, setUploadKind] = useState("LAUNCH_BRIEF");
  const [uploadNotes, setUploadNotes] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const [searchQuery, setSearchQuery] = useState(initialQuery ?? "");
  const [results, setResults] = useState<Citation[]>([]);
  const [searchedQuery, setSearchedQuery] = useState("");
  const [retrievalMode, setRetrievalMode] = useState<"hybrid_rrf" | "lexical_fallback" | null>(null);
  const [searching, setSearching] = useState(false);

  const [message, setMessage] = useState("");
  const [isError, setIsError] = useState(false);
  const [documents, setDocuments] = useState<SavedDocumentItem[]>(initialDocuments);
  const [savedDocIds, setSavedDocIds] = useState<Set<string>>(() => new Set());
  const [activeDoc, setActiveDoc] = useState<PreviewDoc | null>(null);
  const [activeLoading, setActiveLoading] = useState(
    Boolean(initialSelectedDocId || initialDocuments[0]?.id),
  );
  const [embeddingWarning, setEmbeddingWarning] = useState<string | null>(null);
  const [activeChunkId, setActiveChunkId] = useState<string | null>(initialChunkId ?? null);
  const [highlightSnippet, setHighlightSnippet] = useState<string | undefined>(undefined);
  const [jumpSignal, setJumpSignal] = useState(0);

  useFocusTrap(addModalRef, showAddModal, () => setShowAddModal(false));

  const openDocumentInStudio = useCallback(
    async (documentId: string, jumpToChunkId?: string, fallbackQuote?: string) => {
      setActiveLoading(true);
      setMessage("");
      setIsError(false);
      try {
        const response = await fetch(`/api/w/${slug}/documents/${documentId}`);
        const data = (await response.json()) as { document?: PreviewDoc; error?: string };
        if (!response.ok || !data.document) {
          setIsError(true);
          setMessage(data.error ?? "Could not open document.");
          return;
        }
        setActiveDoc(data.document);
        const matchedChunk = jumpToChunkId
          ? data.document.chunks.find((c) => c.id === jumpToChunkId)
          : undefined;
        if (matchedChunk) {
          setActiveChunkId(matchedChunk.id);
          setHighlightSnippet(matchedChunk.content);
          setJumpSignal((s) => s + 1);
        } else if (fallbackQuote) {
          setActiveChunkId(null);
          setHighlightSnippet(fallbackQuote);
          setJumpSignal((s) => s + 1);
        } else {
          setActiveChunkId(null);
          setHighlightSnippet(undefined);
        }
      } catch {
        setIsError(true);
        setMessage("Could not open document.");
      } finally {
        setActiveLoading(false);
      }
    },
    [slug],
  );

  const runSearch = useCallback(
    async (raw: string) => {
      const q = raw.trim();
      if (!q) return;
      setSearching(true);
      setMessage("");
      setIsError(false);
      setSearchedQuery(q);
      try {
        const response = await fetch(`/api/w/${slug}/search?q=${encodeURIComponent(q)}`);
        const result = (await response.json()) as {
          results?: Citation[];
          retrievalMode?: "hybrid_rrf" | "lexical_fallback";
          embeddingWarning?: string | null;
          error?: string;
        };
        if (!response.ok) {
          setIsError(true);
          setMessage(result.error ?? "Search failed.");
          return;
        }
        setResults(result.results ?? []);
        setRetrievalMode(result.retrievalMode ?? null);
        setEmbeddingWarning(result.embeddingWarning ?? null);
        if ((result.results ?? []).length === 0) {
          setMessage(`No matches found for "${q}".`);
        }
      } catch {
        setIsError(true);
        setMessage("Search service is unavailable.");
      } finally {
        setSearching(false);
      }
    },
    [slug],
  );

  useEffect(() => {
    const targetDocId = initialSelectedDocId || initialDocuments[0]?.id;
    const timer = setTimeout(() => {
      if (targetDocId) {
        void openDocumentInStudio(targetDocId, initialChunkId);
      }
      if (initialQuery?.trim()) {
        void runSearch(initialQuery);
      }
    }, 0);
    return () => clearTimeout(timer);
    // Only auto-open on initial mount / deep-link param changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialSelectedDocId, initialChunkId, initialQuery, slug]);

  async function copyHash(hash: string) {
    try {
      await navigator.clipboard.writeText(hash);
      pushToast("File checksum copied.", "success");
    } catch {
      pushToast("Could not copy checksum.", "error");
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

  function toggleFilterToken(token: string) {
    const parts = searchQuery.trim().split(/\s+/).filter(Boolean);
    const exists = parts.some((p) => p.toLowerCase() === token.toLowerCase());
    const nextParts = exists
      ? parts.filter((p) => p.toLowerCase() !== token.toLowerCase())
      : [...parts, token];
    setSearchQuery(nextParts.length > 0 ? `${nextParts.join(" ")} ` : "");
    searchInputRef.current?.focus();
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
      let response: Response;
      const presignRes = await fetch(`/api/w/${slug}/documents/presign`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          fileName: selectedFile.name,
          fileSize: selectedFile.size,
          mimeType: selectedFile.type || undefined,
        }),
      });
      const presignData = presignRes.ok
        ? ((await presignRes.json()) as {
            mode?: "s3_presigned" | "server_upload";
            storageKey?: string;
            uploadUrl?: string;
            headers?: Record<string, string>;
          })
        : null;

      if (presignData?.mode === "s3_presigned" && presignData.uploadUrl && presignData.storageKey) {
        const putRes = await fetch(presignData.uploadUrl, {
          method: "PUT",
          headers: presignData.headers,
          body: selectedFile,
        });
        if (!putRes.ok) {
          throw new Error(`Direct storage upload failed (${putRes.status})`);
        }
        response = await fetch(`/api/w/${slug}/documents/upload`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            storageKey: presignData.storageKey,
            fileName: selectedFile.name,
            title: uploadTitle.trim() || undefined,
            kind: uploadKind,
            notes: uploadNotes.trim() || undefined,
          }),
        });
      } else {
        const formData = new FormData();
        formData.append("file", selectedFile);
        formData.append("title", uploadTitle.trim());
        formData.append("kind", uploadKind);
        formData.append("notes", uploadNotes.trim());

        response = await fetch(`/api/w/${slug}/documents/upload`, {
          method: "POST",
          body: formData,
        });
      }
      const data = (await response.json()) as {
        document?: {
          id: string;
          title: string;
          kind: string;
          fileName: string | null;
          mimeType: string | null;
          fileSize: number | null;
          contentHash: string;
          docVersion?: number;
          indexingStatus?: string;
          scanStatus?: string;
          thumbnailKey?: string | null;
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
            docVersion: data.document!.docVersion,
            indexingStatus: data.document!.indexingStatus,
            scanStatus: data.document!.scanStatus,
            thumbnailKey: data.document!.thumbnailKey,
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
      void openDocumentInStudio(data.document.id);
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
            docVersion: 1,
            indexingStatus: "READY",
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
      void openDocumentInStudio(result.document.id);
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
    await runSearch(searchQuery);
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
      const nextDocs = documents.filter((item) => item.id !== doc.id);
      setDocuments(nextDocs);
      if (activeDoc?.id === doc.id) {
        if (nextDocs[0]) {
          void openDocumentInStudio(nextDocs[0].id);
        } else {
          setActiveDoc(null);
        }
      }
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
    <div className="stack" style={{ marginBottom: 18 }}>
      {/* Hybrid Search & Add Document Toolbar */}
      <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
        <form className="toolbar" onSubmit={handleSearch} style={{ flex: 1, minWidth: 260, margin: 0 }}>
          <input
            ref={searchInputRef}
            className="search-input"
            name="q"
            value={searchQuery}
            onChange={(event) => setSearchQuery(event.currentTarget.value)}
            placeholder="Search across docs and chat (e.g., webhook retry kind:doc)…"
            aria-label="Search documents and messages"
            required
          />
          <button className="small-button" type="submit" disabled={searching}>
            {searching ? "Searching…" : "Search"}
          </button>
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

      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: 8 }}>
        <div className="palette-filter-chips" role="group" aria-label="Search filter shortcuts">
          {QUICK_FILTERS.map((token) => {
            const active = searchQuery.toLowerCase().includes(token.toLowerCase());
            return (
              <button
                key={token}
                type="button"
                aria-pressed={active}
                className={`palette-filter-btn${active ? " active" : ""}`}
                onClick={() => toggleFilterToken(token)}
              >
                {token}
              </button>
            );
          })}
        </div>
        {retrievalMode && searchedQuery && (
          <span className="palette-provenance">
            {retrievalMode === "hybrid_rrf"
              ? "Smart search"
              : "Keyword search"}
          </span>
        )}
      </div>

      {!canEdit && (
        <div className="callout" role="status">
          Viewer role: you can search, read, and download documents. Ask a Member or Admin to edit or upload new files.
        </div>
      )}

      {message && (
        <p className={isError ? "form-error" : "success-message"} role="status" style={{ margin: 0 }}>
          {message}
        </p>
      )}

      {embeddingWarning && (
        <div className="callout" role="status">
          {embeddingWarning}
        </div>
      )}

      {/* Split-pane document list and editor */}
      <div className="doc-studio-grid">
        <div className="doc-studio-rail">
          {results.length > 0 && (
            <section className="panel glass-card-strong" aria-label="Search results">
              <div className="panel-head">
                <h2>Matches for &ldquo;{searchedQuery}&rdquo;</h2>
                <span className="tabular">{results.length} found</span>
              </div>
              {results.map((result) => {
                const crumbs = [
                  result.kind.replaceAll("_", " ").toLowerCase(),
                  result.sectionTitle,
                  result.headingPath,
                ]
                  .filter(Boolean)
                  .join(" · ");

                return (
                  <article className="doc-studio-row" key={`${result.kind}-${result.chunkId}`}>
                    <div style={{ minWidth: 0, flex: 1 }}>
                      <div style={{ fontSize: 13.5, fontWeight: 600, color: "var(--ink)" }}>
                        {result.title}
                      </div>
                      {crumbs && (
                        <div style={{ fontSize: 11.5, color: "var(--accent-bright)", marginTop: 2 }}>
                          {crumbs}
                        </div>
                      )}
                      <p style={{ margin: "4px 0 0", fontSize: 12.5, color: "var(--muted)", lineHeight: 1.48 }}>
                        {result.quote}
                      </p>
                    </div>
                    <div style={{ flexShrink: 0 }}>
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
                          onClick={() =>
                            void openDocumentInStudio(result.documentId, result.chunkId, result.quote)
                          }
                        >
                          Jump to quote
                        </button>
                      )}
                    </div>
                  </article>
                );
              })}
            </section>
          )}

          <section className="panel glass-card-strong" aria-label="Workspace documents">
            <div className="panel-head">
              <h2>Saved documents</h2>
              <span className="tabular">{documents.length} total</span>
            </div>
            {documents.length === 0 ? (
              <div className="empty-state" style={{ display: "grid", gap: 12, justifyItems: "center", padding: 32 }}>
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
              <div>
                {documents.map((document) => {
                  const isActive = activeDoc?.id === document.id;
                  return (
                    <article
                      className={`doc-studio-row${isActive ? " active" : ""}`}
                      key={document.id}
                    >
                      <button
                        type="button"
                        className="doc-studio-select"
                        onClick={() => void openDocumentInStudio(document.id)}
                      >
                        <div style={{ display: "flex", alignItems: "center", gap: 10, minWidth: 0 }}>
                          {document.thumbnailKey && document.scanStatus !== "QUARANTINED" && (
                            <img
                              src={`/api/w/${slug}/documents/${document.id}/download?variant=thumbnail`}
                              alt=""
                              width={38}
                              height={38}
                              style={{
                                width: 38,
                                height: 38,
                                objectFit: "cover",
                                borderRadius: 8,
                                border: "1px solid var(--glass-tier3-border)",
                                flexShrink: 0,
                              }}
                            />
                          )}
                          <div style={{ minWidth: 0 }}>
                            <h3>{document.title}</h3>
                            <p className="tabular">
                              {document.kind.replaceAll("_", " ").toLowerCase()}
                              {document.fileName ? ` · ${document.fileName}` : ""}
                              {document.fileSize ? ` · ${formatBytes(document.fileSize)}` : ""}
                              {typeof document.docVersion === "number" ? ` · v${document.docVersion}` : ""}
                              {document.indexingStatus ? ` · ${document.indexingStatus.toLowerCase()}` : ""}
                              {` · ${document.chunkCount} section${document.chunkCount === 1 ? "" : "s"} · ${formatDate(document.createdAt)}`}
                            </p>
                          </div>
                        </div>
                      </button>

                      <div style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap", flexShrink: 0 }}>
                        <button
                          type="button"
                          className={savedDocIds.has(document.id) ? "small-button approve" : "small-button"}
                          onClick={() => void toggleSaveDoc(document.id)}
                        >
                          {savedDocIds.has(document.id) ? "Saved" : "Save"}
                        </button>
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
                  );
                })}
              </div>
            )}
          </section>
        </div>

        {/* Right split pane: bright high-contrast document editor */}
        <section className="panel glass-card-strong doc-studio-canvas" aria-label="Document editor">
          {activeLoading ? (
            <div style={{ padding: 22 }} className="stack" role="status" aria-label="Loading document">
              <div className="skeleton-line" style={{ width: "44%" }} />
              <div className="skeleton-line" style={{ width: "78%" }} />
              <div className="skeleton-line" style={{ width: "100%", height: 260 }} />
            </div>
          ) : !activeDoc ? (
            <div className="empty-state" style={{ padding: 48 }}>
              Select a document to view, edit, or turn passages into a draft plan.
            </div>
          ) : (
            <div>
              <div className="panel-head" style={{ flexWrap: "wrap", gap: 12 }}>
                <div style={{ minWidth: 0 }}>
                  <h2>{activeDoc.title}</h2>
                  <span className="tabular" style={{ fontWeight: 500 }}>
                    {activeDoc.fileName ?? activeDoc.kind.replaceAll("_", " ").toLowerCase()}
                    {activeDoc.fileSize ? ` · ${formatBytes(activeDoc.fileSize)}` : ""}
                    {activeDoc.scanStatus === "VERIFIED"
                      ? " · Checked"
                      : activeDoc.scanStatus === "QUARANTINED"
                        ? " · Flagged"
                        : ""}
                  </span>
                </div>
                <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                  <button
                    type="button"
                    className="sha-chip"
                    onClick={() => void copyHash(activeDoc.contentHash)}
                    aria-label={`Copy file checksum for ${activeDoc.title}`}
                    title={`Copy file checksum: ${activeDoc.contentHash}`}
                  >
                    Checksum {activeDoc.contentHash.slice(0, 8)}
                  </button>
                  {activeDoc.scanStatus === "QUARANTINED" ? (
                    <span className="tabular" style={{ fontSize: 12, color: "var(--danger)" }}>
                      Quarantined
                    </span>
                  ) : (
                    <a
                      className="small-button"
                      href={`/api/w/${slug}/documents/${activeDoc.id}/download`}
                      download={activeDoc.fileName ?? `${activeDoc.title}.txt`}
                    >
                      Download
                    </a>
                  )}
                </div>
              </div>

              <div style={{ padding: 18, display: "grid", gap: 16 }}>
                {isImageMimeType(activeDoc.mimeType) ? (
                  <img
                    src={`/api/w/${slug}/documents/${activeDoc.id}/download?inline=1`}
                    alt={activeDoc.title}
                    style={{
                      width: "100%",
                      maxHeight: 420,
                      objectFit: "contain",
                      borderRadius: 12,
                      border: "1px solid var(--glass-tier3-border)",
                      background: "var(--glass-surface-fallback)",
                    }}
                  />
                ) : (
                  <DocCollaborativeEditor
                    key={activeDoc.id}
                    slug={slug}
                    documentId={activeDoc.id}
                    canEdit={canEdit}
                    highlightSnippet={highlightSnippet}
                    jumpSignal={jumpSignal}
                    onVersionChange={(version, indexStatus) => {
                      setDocuments((prev) =>
                        prev.map((d) =>
                          d.id === activeDoc.id
                            ? { ...d, docVersion: version, indexingStatus: indexStatus }
                            : d,
                        ),
                      );
                    }}
                  />
                )}

                {activeDoc.chunks.length > 0 && (
                  <div className="stack" style={{ gap: 8 }}>
                    <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
                      <strong style={{ fontSize: 12.5 }}>
                        Sections ({activeDoc.chunks.length})
                      </strong>
                      <span style={{ fontSize: 11.5, color: "var(--muted)" }}>
                        Select a section to highlight it in the editor
                      </span>
                    </div>
                    <div className="doc-chunk-list">
                      {activeDoc.chunks.map((chunk) => {
                        const heading = [chunk.sectionTitle, chunk.headingPath]
                          .filter(Boolean)
                          .join(" › ");
                        return (
                          <button
                            key={chunk.id}
                            type="button"
                            className={`doc-chunk-jump${activeChunkId === chunk.id ? " active" : ""}`}
                            onClick={() => {
                              setActiveChunkId(chunk.id);
                              setHighlightSnippet(chunk.content);
                              setJumpSignal((s) => s + 1);
                            }}
                          >
                            {heading && (
                              <div style={{ fontSize: 11, fontWeight: 600, color: "var(--accent-bright)", marginBottom: 3 }}>
                                {heading}
                              </div>
                            )}
                            <div style={{ color: "var(--muted)" }}>
                              {chunk.content.slice(0, 180)}
                              {chunk.content.length > 180 ? "…" : ""}
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}
        </section>
      </div>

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
    </div>
  );
}
