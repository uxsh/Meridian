"use client";

import { useState } from "react";
import type { FormEvent } from "react";
import { useRouter } from "next/navigation";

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
      if (!response.ok) {
        setIsError(true);
        setStatus("Could not approve. Check the proposal and try again.");
        return;
      }
      setStatus("Proposal approved.");
      router.refresh();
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
      if (!response.ok) {
        setIsError(true);
        setStatus("Could not reject proposal.");
        return;
      }
      setRejectOpen(false);
      setRejectReason("");
      setStatus("Proposal rejected.");
      router.refresh();
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="stack" style={{ width: "min(100%, 420px)", gap: 10 }}>
      <details>
        <summary className="small-button">Review proposal payload</summary>
        <textarea
          aria-label="Editable proposal payload"
          value={edited}
          onChange={(event) => setEdited(event.currentTarget.value)}
          rows={8}
          style={{
            width: "100%",
            marginTop: 7,
            border: "1px solid var(--glass-border-subtle)",
            borderRadius: 11,
            background: "var(--glass-input-bg)",
            color: "var(--ink)",
            padding: 10,
            fontFamily: "var(--font-geist-mono), monospace",
            fontSize: 12,
          }}
        />
      </details>

      {rejectOpen && (
        <div
          className="stack"
          style={{
            gap: 8,
            padding: 10,
            border: "1px solid color-mix(in srgb, var(--danger) 40%, transparent)",
            borderRadius: 12,
            background: "color-mix(in srgb, var(--glass-surface-strong) 88%, transparent)",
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
              border: "1px solid var(--glass-border-subtle)",
              borderRadius: 9,
              background: "var(--glass-input-bg)",
              color: "var(--ink)",
              padding: "8px 11px",
              fontSize: 13,
            }}
          />
          <div className="inbox-actions">
            <button
              className="small-button"
              type="button"
              disabled={busy}
              style={{ borderColor: "var(--danger)", color: "var(--danger)" }}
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
          disabled={busy}
          style={{ borderColor: "var(--danger)", color: "var(--danger)" }}
          onClick={() => setRejectOpen((open) => !open)}
        >
          Reject
        </button>
        <button
          className="small-button"
          type="button"
          disabled={busy}
          onClick={() => void approve(true)}
        >
          Edit &amp; approve
        </button>
        <button
          className="small-button approve"
          type="button"
          disabled={busy}
          onClick={() => void approve(false)}
        >
          Approve
        </button>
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
  const [prompt, setPrompt] = useState("");
  const [status, setStatus] = useState("");

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setStatus("Preparing a reviewable suggestion…");
    const response = await fetch(`/api/w/${slug}/proposals`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        prompt,
        idempotencyKey: `web-${crypto.randomUUID()}`,
      }),
    });
    if (!response.ok) {
      setStatus("Could not create a proposal.");
      return;
    }
    setPrompt("");
    setStatus("Proposal is ready for review.");
    router.refresh();
  }

  return (
    <form className="panel glass-card-strong" style={{ padding: 18 }} onSubmit={submit}>
      <label className="field" style={{ marginTop: 0 }}>
        ASK MERIDIAN
        <textarea
          value={prompt}
          onChange={(event) => setPrompt(event.currentTarget.value)}
          rows={2}
          maxLength={4000}
          required
          placeholder="Turn a team request into a reviewable next step…"
        />
      </label>
      <button className="button button-primary" type="submit">
        Draft a suggestion <span aria-hidden="true">→</span>
      </button>
      {status && (
        <p className="success-message" role="status">
          {status}
        </p>
      )}
    </form>
  );
}
