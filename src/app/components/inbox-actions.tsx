"use client";

import { useState } from "react";
import type { FormEvent } from "react";
import { useRouter } from "next/navigation";
import { useToast } from "@/app/components/toast-provider";

export function InboxActions({
  slug,
  proposalId,
  payload,
}: {
  slug: string;
  proposalId: string;
  payload: unknown;
}) {
  const router = useRouter();
  const { pushToast } = useToast();
  const [showJson, setShowJson] = useState(false);
  const [edited, setEdited] = useState(JSON.stringify(payload, null, 2));
  const [rejectOpen, setRejectOpen] = useState(false);
  const [rejectReason, setRejectReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState("");
  const [isError, setIsError] = useState(false);

  async function approve(withEdits: boolean) {
    let parsed: unknown;
    if (withEdits) {
      try {
        parsed = JSON.parse(edited) as unknown;
      } catch {
        setIsError(true);
        setStatus("Proposal JSON is invalid.");
        pushToast("Proposal JSON is invalid.", "error");
        return;
      }
    }
    setBusy(true);
    setIsError(false);
    setStatus("");
    try {
      const response = await fetch(
        `/api/w/${slug}/proposals/${proposalId}/approve`,
        {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(withEdits ? { payload: parsed } : {}),
        },
      );
      const body = (await response.json().catch(() => ({}))) as { error?: string };
      if (!response.ok) {
        setIsError(true);
        const msg = body.error ?? "Could not approve. Check the proposal and try again.";
        setStatus(msg);
        pushToast(msg, "error");
        return;
      }
      setStatus("Proposal approved.");
      pushToast("Proposal approved.", "success");
      router.refresh();
    } catch {
      setIsError(true);
      setStatus("Network error while approving proposal.");
      pushToast("Network error while approving proposal.", "error");
    } finally {
      setBusy(false);
    }
  }

  async function reject() {
    setBusy(true);
    setIsError(false);
    setStatus("");
    try {
      const response = await fetch(
        `/api/w/${slug}/proposals/${proposalId}/reject`,
        {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(
            rejectReason.trim() ? { reason: rejectReason.trim() } : {},
          ),
        },
      );
      const body = (await response.json().catch(() => ({}))) as { error?: string };
      if (!response.ok) {
        setIsError(true);
        const msg = body.error ?? "Could not reject proposal.";
        setStatus(msg);
        pushToast(msg, "error");
        return;
      }
      setRejectOpen(false);
      setRejectReason("");
      setStatus("Proposal rejected.");
      pushToast("Proposal rejected.", "info");
      router.refresh();
    } catch {
      setIsError(true);
      setStatus("Network error while rejecting proposal.");
      pushToast("Network error while rejecting proposal.", "error");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="stack" style={{ width: "min(100%, 420px)", gap: 10 }}>
      {showJson && (
        <textarea
          aria-label="Editable proposal payload"
          value={edited}
          onChange={(event) => setEdited(event.currentTarget.value)}
          rows={8}
          style={{
            width: "100%",
            border: "1px solid var(--glass-tier3-border)",
            borderRadius: 11,
            background: "var(--glass-tier3-bg)",
            color: "var(--ink)",
            padding: 10,
            fontFamily: "var(--font-geist-mono), monospace",
            fontSize: 12,
          }}
        />
      )}

      {rejectOpen && (
        <div
          className="stack"
          style={{
            gap: 8,
            padding: 10,
            border: "1px solid color-mix(in srgb, var(--danger) 40%, transparent)",
            borderRadius: 12,
            background: "var(--glass-tier3-bg)",
          }}
        >
          <input
            type="text"
            value={rejectReason}
            onChange={(event) => setRejectReason(event.currentTarget.value)}
            maxLength={1000}
            placeholder="Optional rejection reason…"
            aria-label="Rejection reason"
            style={{
              width: "100%",
              border: "1px solid var(--glass-tier3-border)",
              borderRadius: 9,
              background: "var(--glass-input-bg)",
              color: "var(--ink)",
              padding: "8px 11px",
              fontSize: 13,
            }}
          />
          <div className="inbox-actions">
            <button
              className="small-button reject"
              type="button"
              disabled={busy}
              onClick={() => void reject()}
            >
              Confirm reject
            </button>
            <button
              className="small-button"
              type="button"
              disabled={busy}
              onClick={() => setRejectOpen(false)}
            >
              Cancel
            </button>
          </div>
        </div>
      )}

      <div className="inbox-actions">
        <button
          className="small-button"
          type="button"
          aria-expanded={showJson}
          onClick={() => setShowJson((prev) => !prev)}
        >
          {showJson ? "Hide JSON" : "Edit JSON"}
        </button>
        <button
          className="small-button reject"
          type="button"
          disabled={busy}
          onClick={() => setRejectOpen((open) => !open)}
        >
          Reject
        </button>
        {showJson ? (
          <button
            className="small-button approve"
            type="button"
            disabled={busy}
            onClick={() => void approve(true)}
          >
            Save &amp; approve
          </button>
        ) : (
          <button
            className="small-button approve"
            type="button"
            disabled={busy}
            onClick={() => void approve(false)}
          >
            Approve
          </button>
        )}
      </div>
      {status && (
        <span
          className={isError ? "form-error" : "success-message"}
          role="status"
        >
          {status}
        </span>
      )}
    </div>
  );
}

export function ProposalComposer({ slug }: { slug: string }) {
  const router = useRouter();
  const { pushToast } = useToast();
  const [prompt, setPrompt] = useState("");
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState("");
  const [isError, setIsError] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!prompt.trim() || busy) return;
    setBusy(true);
    setIsError(false);
    setStatus("Drafting a reviewable proposal…");
    try {
      const response = await fetch(`/api/w/${slug}/proposals`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          prompt: prompt.trim(),
          idempotencyKey: `web-${crypto.randomUUID()}`,
        }),
      });
      const data = (await response.json().catch(() => ({}))) as {
        proposal?: { engineUsed?: string; model?: string };
        error?: string;
      };
      if (!response.ok) {
        setIsError(true);
        const msg = data.error ?? "Could not create a proposal.";
        setStatus(msg);
        pushToast(msg, "error");
        return;
      }
      setPrompt("");
      const engineLabel = data.proposal?.engineUsed
        ? ` via ${data.proposal.engineUsed}`
        : "";
      const msg = `Proposal is ready for review${engineLabel}.`;
      setStatus(msg);
      pushToast(msg, "success");
      router.refresh();
    } catch {
      setIsError(true);
      setStatus("Network error while creating proposal.");
      pushToast("Network error while creating proposal.", "error");
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="panel glass-card-strong" style={{ padding: 18 }} onSubmit={submit}>
      <label className="field" style={{ marginTop: 0 }}>
        NEW DRAFT
        <textarea
          value={prompt}
          onChange={(event) => setPrompt(event.currentTarget.value)}
          rows={2}
          maxLength={4000}
          required
          disabled={busy}
          placeholder="Describe a task or update to draft for review…"
        />
      </label>
      <button className="button button-primary" type="submit" disabled={busy || !prompt.trim()}>
        {busy ? "Drafting…" : "Create draft"}
      </button>
      {status && (
        <p className={isError ? "form-error" : "success-message"} role="status">
          {status}
        </p>
      )}
    </form>
  );
}
