"use client";

import { useEffect, useRef, useState } from "react";
import * as Y from "yjs";
import { useRouter } from "next/navigation";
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
        if (!cancelled) setError("Could not load collaborative document state.");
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
        setError(data.error ?? "Failed to sync document update.");
        return;
      }
      if (typeof data.docVersion === "number") setDocVersion(data.docVersion);
      if (data.indexingStatus) setIndexingStatus(data.indexingStatus);
      onVersionChangeRef.current?.(
        data.docVersion ?? docVersion,
        data.indexingStatus ?? indexingStatus,
      );
      pushToast(`Synced v${data.docVersion ?? docVersion}.`, "success");
    } catch {
      setError("Network error while saving collaborative edit.");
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
        setError(data.error ?? "Could not create snapshot.");
        return;
      }
      setSnapshots((prev) => [data.snapshot!, ...prev]);
      setSnapshotLabel("");
      pushToast(`Saved ${data.snapshot.label}.`, "success");
    } catch {
      setError("Network error while saving snapshot.");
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
        setError(data.error ?? "Could not restore snapshot.");
        return;
      }
      setContent(data.restored.content);
      setDocVersion(data.restored.docVersion);
      setIndexingStatus(data.restored.indexingStatus);
      onVersionChangeRef.current?.(data.restored.docVersion, data.restored.indexingStatus);
      pushToast(`Restored snapshot (now v${data.restored.docVersion}).`, "info");
      router.refresh();
    } catch {
      setError("Network error while restoring snapshot.");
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
      pushToast("Drafted multi-step proposal in Inbox from document section.", "success");
    } catch {
      setError("Network error while converting section to proposal.");
    } finally {
      setConverting(false);
    }
  }

  if (loading) {
    return (
      <div className="stack" style={{ gap: 10 }} role="status" aria-label="Loading collaborative editor">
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
          Yjs CRDT · v{docVersion} · Index: {indexingStatus.toLowerCase()}
          {collaborators.length > 0
            ? ` · ${collaborators.map((c) => c.displayName).join(", ")} active`
            : ""}
        </span>
        <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
          {canEdit && (
            <button
              type="button"
              className="small-button approve"
              disabled={saving}
              onClick={() => void saveUpdate(content)}
            >
              {saving ? "Syncing…" : "Sync edit"}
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
                  ? "Convert selection to plan"
                  : "Convert doc to plan"}
            </button>
          )}
        </div>
      </div>

      <textarea
        ref={textareaRef}
        aria-label="Collaborative Yjs document editor"
        className="doc-crdt-editor"
        value={content}
        readOnly={!canEdit}
        onChange={(e) => setContent(e.currentTarget.value)}
        onSelect={handleSelectionChange}
        onKeyUp={handleSelectionChange}
        rows={12}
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
            Selection ready ({selectedExcerpt.length} chars) — click &ldquo;Convert selection to plan&rdquo; to draft tasks in Inbox.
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

      <div
        className="stack"
        style={{
          gap: 8,
          padding: 12,
          borderRadius: 12,
          border: "1px solid var(--glass-tier3-border)",
          background: "var(--glass-surface-fallback)",
        }}
      >
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
          <strong style={{ fontSize: 12.5 }}>Version snapshots ({snapshots.length})</strong>
          {canEdit && (
            <div style={{ display: "flex", gap: 6, alignItems: "center" }}>
              <input
                type="text"
                value={snapshotLabel}
                onChange={(e) => setSnapshotLabel(e.currentTarget.value)}
                placeholder="Snapshot label…"
                aria-label="Snapshot label"
                maxLength={120}
                style={{
                  border: "1px solid var(--glass-tier3-border)",
                  borderRadius: 8,
                  padding: "4px 8px",
                  fontSize: 12,
                  background: "var(--glass-tier3-bg)",
                  color: "var(--ink)",
                }}
              />
              <button
                type="button"
                className="small-button"
                disabled={creatingSnap}
                onClick={() => void createSnapshot()}
              >
                {creatingSnap ? "Saving…" : "Save snapshot"}
              </button>
            </div>
          )}
        </div>

        {snapshots.length === 0 ? (
          <span style={{ fontSize: 12, color: "var(--muted)" }}>
            No snapshots saved yet.
          </span>
        ) : (
          <div style={{ display: "grid", gap: 6, maxHeight: 140, overflowY: "auto" }}>
            {snapshots.map((snap) => (
              <div
                key={snap.id}
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "center",
                  gap: 8,
                  fontSize: 12,
                }}
              >
                <span className="tabular">
                  <strong>{snap.label}</strong> · v{snap.seq} · {formatDateTime(snap.createdAt)}
                </span>
                {canEdit && (
                  <button
                    type="button"
                    className="small-button"
                    disabled={restoringId === snap.id}
                    onClick={() => void restoreSnapshot(snap.id)}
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
  );
}
