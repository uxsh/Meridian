"use client";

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
  const [status, setStatus] = useState("");

  async function approve(withEdits: boolean) {
    let parsed: unknown;
    if (withEdits) {
      try {
        parsed = JSON.parse(edited) as unknown;
      } catch {
        setStatus("Proposal JSON is invalid.");
        return;
      }
    }
    const response = await fetch(
      `/api/w/${slug}/proposals/${proposalId}/approve`,
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(withEdits ? { payload: parsed } : {}),
      },
    );
    if (!response.ok) {
      setStatus("Could not approve. Check the proposal and try again.");
      return;
    }
    setStatus("Proposal approved.");
    router.refresh();
  }

  return (
    <div className="stack" style={{ width: "min(100%, 410px)" }}>
      <details>
        <summary className="small-button">Review proposal payload</summary>
        <textarea
          aria-label="Editable proposal payload"
          value={edited}
          onChange={(event) => setEdited(event.currentTarget.value)}
          rows={8}
          style={{ width: "100%", marginTop: 7, border: "1px solid var(--line)", background: "var(--paper)", color: "var(--ink)", padding: 9, fontFamily: "var(--font-geist-mono), monospace", fontSize: 9 }}
        />
      </details>
      <div className="inbox-actions">
        <button className="small-button" type="button" onClick={() => void approve(true)}>Edit &amp; approve</button>
        <button className="small-button approve" type="button" onClick={() => void approve(false)}>Approve</button>
      </div>
      {status && <span className="success-message" role="status">{status}</span>}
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
    <form className="panel" style={{ padding: 16 }} onSubmit={submit}>
      <label className="field" style={{ marginTop: 0 }}>
        ASK MERIDIAN
        <textarea value={prompt} onChange={(event) => setPrompt(event.currentTarget.value)} rows={2} maxLength={4000} required placeholder="Turn a team request into a reviewable next step…" />
      </label>
      <button className="button button-primary" type="submit">Draft a suggestion <span aria-hidden="true">→</span></button>
      {status && <p className="success-message" role="status">{status}</p>}
    </form>
  );
}
