"use client";

import { useEffect, useRef, useState } from "react";
import * as Y from "yjs";
import { useRouter } from "next/navigation";
import { GlassSheet } from "@/app/components/glass-sheet";
import { useToast } from "@/app/components/toast-provider";
import { formatDateTime } from "@/lib/format-date";
import { connectWorkspaceRealtime } from "@/lib/realtime-client";

type SnapshotItem = {
  id: string;
  seq: number;
  label: string;
  createdById: string;
  createdAt: string;
};

type CollaboratorCursor = {
  userId: string;
  displayName: string;
  offset: number;
  updatedAt: number;
};

export function DocCollaborativeEditor({
  slug,
  documentId,
  canEdit,
  highlightSnippet,
  jumpSignal,
  onVersionChange,
}: {
  slug: string;
  documentId: string;
  canEdit: boolean;
  highlightSnippet?: string;
  jumpSignal?: number;
  onVersionChange?: (docVersion: number, indexingStatus: string) => void;
}) {
  const router = useRouter();
  const { pushToast } = useToast();
  const ydocRef = useRef<Y.Doc | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const onVersionChangeRef = useRef(onVersionChange);

  useEffect(() => {
    onVersionChangeRef.current = onVersionChange;
  }, [onVersionChange]);

  const [loading, setLoading] = useState(true);
  const [content, setContent] = useState("");
  const [docVersion, setDocVersion] = useState(1);
  const [indexingStatus, setIndexingStatus] = useState("READY");
  const [saving, setSaving] = useState(false);
  const [snapshots, setSnapshots] = useState<SnapshotItem[]>([]);
  const [snapshotLabel, setSnapshotLabel] = useState("");
  const [creatingSnap, setCreatingSnap] = useState(false);
  const [restoringId, setRestoringId] = useState<string | null>(null);
  const [selectedExcerpt, setSelectedExcerpt] = useState("");
  const [converting, setConverting] = useState(false);
  const [collaborators, setCollaborators] = useState<CollaboratorCursor[]>([]);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    let cancelled = false;
    const ydoc = new Y.Doc();
    ydocRef.current = ydoc;

    async function load() {
      try {
        const [crdtRes, snapRes] = await Promise.all([
          fetch(`/api/w/${slug}/documents/${documentId}/crdt`),
          fetch(`/api/w/${slug}/documents/${documentId}/snapshots`),
        ]);
        if (cancelled) return;
        if (crdtRes.ok) {
          const data = (await crdtRes.json()) as {
            stateBase64: string;
            content: string;
            docVersion: number;
            indexingStatus: string;
          };
          if (data.stateBase64) {
            const raw = Uint8Array.from(atob(data.stateBase64), (c) => c.charCodeAt(0));
            Y.applyUpdate(ydoc, raw);
          }
          setContent(data.content);
          setDocVersion(data.docVersion);
          setIndexingStatus(data.indexingStatus);
          onVersionChangeRef.current?.(data.docVersion, data.indexingStatus);
        }
        if (snapRes.ok) {
          const sData = (await snapRes.json()) as { snapshots?: SnapshotItem[] };
          setSnapshots(sData.snapshots ?? []);
        }
      } catch {
        if (!cancelled) setError("Could not load document.");
      } finally {
        if (!cancelled) setLoading(false);
      }
    }

    void load();

    const realtime = connectWorkspaceRealtime(slug, {
      onEvent(eventName, rawPayload) {
        if (eventName !== "document_crdt_updated") return;
        const payload = rawPayload as {
          documentId: string;
          docVersion: number;
          updateBase64: string;
          content: string;
          actorId: string;
        };
        if (payload.documentId !== documentId) return;
        if (payload.updateBase64 && ydocRef.current) {
          const raw = Uint8Array.from(atob(payload.updateBase64), (c) => c.charCodeAt(0));
          Y.applyUpdate(ydocRef.current, raw);
          setContent(ydocRef.current.getText("content").toString());
        } else {
          setContent(payload.content);
        }
        setDocVersion(payload.docVersion);
        setIndexingStatus("INDEXING");
        setCollaborators((prev) => {
          const filtered = prev.filter((c) => c.userId !== payload.actorId);
          return [
            ...filtered,
            {
              userId: payload.actorId,
              displayName: payload.actorId.slice(0, 10),
              offset: payload.content.length,
              updatedAt: Date.now(),
            },
          ];
        });
        onVersionChangeRef.current?.(payload.docVersion, "INDEXING");
      },
    });
    void realtime.sendPresenceLease({ documentId });

    return () => {
      cancelled = true;
      realtime.close();
      ydoc.destroy();
      ydocRef.current = null;
    };
  }, [slug, documentId]);

  useEffect(() => {
    if (loading || !highlightSnippet) return;
    const el = textareaRef.current;
    if (!el || !content) return;
    const needle = highlightSnippet.trim().slice(0, 64);
    if (!needle) return;
    const idx = content.toLowerCase().indexOf(needle.toLowerCase());
    if (idx >= 0) {
      const end = Math.min(content.length, idx + Math.min(highlightSnippet.length, 240));
      const matched = content.slice(idx, end).trim();
      const timer = setTimeout(() => {
        el.focus({ preventScroll: true });
        el.setSelectionRange(idx, end);
        setSelectedExcerpt(matched);
      }, 0);
      return () => clearTimeout(timer);
    }
  }, [content, highlightSnippet, jumpSignal, loading]);

  async function saveUpdate(nextText: string) {
    if (!canEdit) return;
    setSaving(true);
    setError("");
    try {
      const response = await fetch(`/api/w/${slug}/documents/${documentId}/crdt`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ plainText: nextText }),
      });
      const data = (await response.json()) as {
        content?: string;
        docVersion?: number;
        indexingStatus?: string;
        error?: string;
      };
      if (!response.ok) {
        setError(data.error ?? "Failed to save document update.");
        return;
      }
      if (typeof data.docVersion === "number") setDocVersion(data.docVersion);
      if (data.indexingStatus) setIndexingStatus(data.indexingStatus);
      onVersionChangeRef.current?.(
        data.docVersion ?? docVersion,
        data.indexingStatus ?? indexingStatus,
      );
      pushToast(`Saved v${data.docVersion ?? docVersion}.`, "success");
    } catch {
      setError("Network error while saving document.");
    } finally {
      setSaving(false);
    }
  }

  async function createSnapshot() {
    if (!canEdit || creatingSnap) return;
    setCreatingSnap(true);
    setError("");
    try {
      const response = await fetch(
        `/api/w/${slug}/documents/${documentId}/snapshots`,
        {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ label: snapshotLabel.trim() || undefined }),
        },
      );
      const data = (await response.json()) as {
        snapshot?: SnapshotItem;
        error?: string;
      };
      if (!response.ok || !data.snapshot) {
        setError(data.error ?? "Could not save version.");
        return;
      }
      setSnapshots((prev) => [data.snapshot!, ...prev]);
      setSnapshotLabel("");
      pushToast(`Saved ${data.snapshot.label}.`, "success");
    } catch {
      setError("Network error while saving version.");
    } finally {
      setCreatingSnap(false);
    }
  }

  async function restoreSnapshot(snapshotId: string) {
    if (!canEdit || restoringId) return;
    setRestoringId(snapshotId);
    setError("");
    try {
      const response = await fetch(
        `/api/w/${slug}/documents/${documentId}/snapshots`,
        {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ restoreSnapshotId: snapshotId }),
        },
      );
      const data = (await response.json()) as {
        restored?: { content: string; docVersion: number; indexingStatus: string };
        error?: string;
      };
      if (!response.ok || !data.restored) {
        setError(data.error ?? "Could not restore version.");
        return;
      }
      setContent(data.restored.content);
      setDocVersion(data.restored.docVersion);
      setIndexingStatus(data.restored.indexingStatus);
      onVersionChangeRef.current?.(data.restored.docVersion, data.restored.indexingStatus);
      pushToast(`Restored version (now v${data.restored.docVersion}).`, "info");
      router.refresh();
    } catch {
      setError("Network error while restoring version.");
    } finally {
      setRestoringId(null);
    }
  }

  function handleSelectionChange() {
    const el = textareaRef.current;
    if (!el) return;
    const selected = el.value.slice(el.selectionStart, el.selectionEnd).trim();
    if (selected) {
      setSelectedExcerpt(selected.slice(0, 1200));
    }
  }

  async function convertSelectionToProposal() {
    if (!canEdit || converting) return;
    const excerpt = selectedExcerpt || content.trim().slice(0, 600);
    if (!excerpt) return;
    setConverting(true);
    setError("");
    try {
      const response = await fetch(`/api/w/${slug}/proposals`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          prompt: `Convert this document section into an actionable workspace task plan:\n${excerpt}`,
          idempotencyKey: `doc-prop-${documentId}-${crypto.randomUUID().slice(0, 8)}`,
          documentId,
          selectedText: excerpt,
          multiStep: true,
        }),
      });
      const data = (await response.json()) as { error?: string };
      if (!response.ok) {
        setError(data.error ?? "Could not convert section to proposal.");
        return;
      }
      pushToast("Drafted a plan in Inbox from your selection.", "success");
    } catch {
      setError("Network error while converting section to draft.");
    } finally {
      setConverting(false);
    }
  }

  if (loading) {
    return (
      <div className="stack" style={{ gap: 10 }} role="status" aria-label="Loading document editor">
        <div className="skeleton-line" style={{ width: "42%" }} />
        <div className="skeleton-line" style={{ width: "100%", height: 220 }} />
      </div>
    );
  }

  return (
    <div className="stack" style={{ gap: 12 }}>
      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          flexWrap: "wrap",
          gap: 8,
        }}
      >
        <span className="tabular" style={{ fontSize: 12, color: "var(--muted)" }}>
          Live Document · v{docVersion} · {indexingStatus.toLowerCase()}
          {collaborators.length > 0
            ? ` · ${collaborators.map((c) => c.displayName).join(", ")} active`
            : ""}
        </span>
        <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
          <button
            type="button"
            className="small-button tabular"
            onClick={() => setHistoryOpen(true)}
            aria-expanded={historyOpen}
          >
            History ({snapshots.length})
          </button>
          {canEdit && (
            <button
              type="button"
              className="small-button approve"
              disabled={saving}
              onClick={() => void saveUpdate(content)}
            >
              {saving ? "Saving…" : "Save changes"}
            </button>
          )}
          {canEdit && (
            <button
              type="button"
              className="small-button"
              disabled={converting || (!selectedExcerpt && !content.trim())}
              onClick={() => void convertSelectionToProposal()}
            >
              {converting
                ? "Drafting…"
                : selectedExcerpt
                  ? "Turn selection into plan"
                  : "Turn doc into plan"}
            </button>
          )}
        </div>
      </div>

      <textarea
        ref={textareaRef}
        aria-label="Live document editor"
        className="doc-crdt-editor"
        value={content}
        readOnly={!canEdit}
        onChange={(e) => setContent(e.currentTarget.value)}
        onSelect={handleSelectionChange}
        onKeyUp={handleSelectionChange}
        rows={14}
      />

      {selectedExcerpt && (
        <div
          style={{
            fontSize: 12,
            color: "var(--muted)",
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            gap: 8,
          }}
        >
          <span>
            Selection ready ({selectedExcerpt.length} chars) — turn it into a review draft in Inbox.
          </span>
          <button
            type="button"
            className="small-button"
            style={{ padding: "2px 8px", fontSize: 11 }}
            onClick={() => setSelectedExcerpt("")}
          >
            Clear
          </button>
        </div>
      )}

      {error && (
        <p className="form-error" role="alert" style={{ margin: 0 }}>
          {error}
        </p>
      )}

      <GlassSheet
        open={historyOpen}
        onClose={() => setHistoryOpen(false)}
        title="Version history"
        subtitle={`Currently viewing v${docVersion} · ${snapshots.length} saved version${snapshots.length === 1 ? "" : "s"}`}
        ariaLabel="Version history sheet"
        width="min(460px, 94vw)"
      >
        <div className="inbox-drawer-stack">
          {canEdit && (
            <div className="inbox-drawer-section">
              <span className="inbox-drawer-label">Save current version</span>
              <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
                <input
                  type="text"
                  value={snapshotLabel}
                  onChange={(e) => setSnapshotLabel(e.currentTarget.value)}
                  placeholder="Optional label (e.g., Pre-launch edits)"
                  aria-label="Version label"
                  maxLength={120}
                  style={{
                    flex: 1,
                    border: "1px solid var(--glass-tier3-border)",
                    borderRadius: 10,
                    padding: "8px 11px",
                    fontSize: 13,
                    background: "var(--glass-surface-fallback)",
                    color: "var(--ink)",
                  }}
                />
                <button
                  type="button"
                  className="button button-primary"
                  style={{ minHeight: 36, padding: "0 14px" }}
                  disabled={creatingSnap}
                  onClick={() => void createSnapshot()}
                >
                  {creatingSnap ? "Saving…" : "Save"}
                </button>
              </div>
            </div>
          )}

          <div className="inbox-drawer-section">
            <span className="inbox-drawer-label">Saved versions</span>
            {snapshots.length === 0 ? (
              <p style={{ margin: 0, fontSize: 13, color: "var(--muted)" }}>
                No versions saved yet. Save a version anytime to restore it later.
              </p>
            ) : (
              <div style={{ display: "grid", gap: 0 }}>
                {snapshots.map((snap, index) => (
                  <div
                    key={snap.id}
                    style={{
                      display: "flex",
                      justifyContent: "space-between",
                      alignItems: "center",
                      gap: 12,
                      padding: "12px 0",
                      borderTop: index > 0 ? "1px solid var(--glass-border-subtle)" : undefined,
                    }}
                  >
                    <div style={{ minWidth: 0 }}>
                      <div style={{ fontSize: 13.5, fontWeight: 600, color: "var(--ink)" }}>
                        {snap.label}
                      </div>
                      <div className="tabular" style={{ fontSize: 12, color: "var(--muted)", marginTop: 2 }}>
                        v{snap.seq} · {formatDateTime(snap.createdAt)}
                      </div>
                    </div>
                    {canEdit && (
                      <button
                        type="button"
                        className="small-button"
                        disabled={restoringId === snap.id}
                        onClick={() => {
                          void restoreSnapshot(snap.id);
                          setHistoryOpen(false);
                        }}
                      >
                        {restoringId === snap.id ? "Restoring…" : "Restore"}
                      </button>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </GlassSheet>
    </div>
  );
}
