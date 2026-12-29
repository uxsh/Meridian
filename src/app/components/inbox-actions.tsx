"use client";

import { useState } from "react";
import type { FormEvent } from "react";
import { useRouter } from "next/navigation";
import { useToast } from "@/app/components/toast-provider";

type PlanStepSummary = {
  id: string;
  status: string;
  type: string;
  title?: string;
  sectionTitle?: string;
};

function extractPlanSteps(payload: unknown): PlanStepSummary[] {
  if (typeof payload !== "object" || payload === null) return [];
  const obj = payload as Record<string, unknown>;
  if (obj.type !== "MULTI_STEP_PLAN" || !Array.isArray(obj.steps)) return [];
  return obj.steps.filter(
    (s): s is PlanStepSummary =>
      typeof s === "object" &&
      s !== null &&
      typeof (s as Record<string, unknown>).id === "string" &&
      typeof (s as Record<string, unknown>).type === "string",
  );
}

const SAMPLE_PROMPTS = [
  {
    label: "Launch readiness plan",
    prompt: "Create a multi-step launch readiness plan with task dependencies and a status doc update grounded in the launch brief.",
    multiStep: true,
  },
  {
    label: "Review webhook checks",
    prompt: "Review the webhook delivery notes and draft a follow-up task if any retry or security checks are missing.",
    multiStep: false,
  },
] as const;

export function InboxActions({
  slug,
  proposalId,
  payload,
  hideStepControls = false,
}: {
  slug: string;
  proposalId: string;
  payload: unknown;
  hideStepControls?: boolean;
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

  const planSteps = extractPlanSteps(payload);
  const pendingSteps = planSteps.filter((s) => (s.status ?? "PENDING") === "PENDING");

  async function decideStep(stepId: string, decision: "APPROVED" | "REJECTED") {
    setBusy(true);
    setIsError(false);
    setStatus("");
    try {
      const response = await fetch(
        `/api/w/${slug}/proposals/${proposalId}/approve`,
        {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ stepAction: { stepId, decision } }),
        },
      );
      const body = (await response.json().catch(() => ({}))) as { error?: string };
      if (!response.ok) {
        setIsError(true);
        const msg = body.error ?? `Could not ${decision.toLowerCase()} step.`;
        setStatus(msg);
        pushToast(msg, "error");
        return;
      }
      const msg = decision === "APPROVED" ? "Step approved and applied." : "Step skipped.";
      setStatus(msg);
      pushToast(msg, decision === "APPROVED" ? "success" : "info");
      router.refresh();
    } catch {
      setIsError(true);
      setStatus("Network error while updating step.");
      pushToast("Network error while updating step.", "error");
    } finally {
      setBusy(false);
    }
  }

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
    <div className="stack" style={{ gap: 10 }}>
      {!hideStepControls && planSteps.length > 0 && (
        <div
          className="stack"
          style={{
            gap: 6,
            padding: "8px 0 12px",
            borderBottom: "1px solid var(--glass-border-subtle)",
          }}
        >
          <span
            className="tabular"
            style={{ fontSize: 11, fontWeight: 600, color: "var(--muted)", textTransform: "uppercase" }}
          >
            Per-step approval ({pendingSteps.length} pending)
          </span>
          {planSteps.map((step, index) => {
            const stepStatus = step.status || "PENDING";
            return (
              <div
                key={step.id}
                style={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  gap: 8,
                  padding: "6px 0",
                  borderTop: index > 0 ? "1px solid var(--line)" : undefined,
                }}
              >
                <div style={{ minWidth: 0, flex: 1 }}>
                  <div style={{ fontSize: 12.5, fontWeight: 600, color: "var(--ink)" }}>
                    {index + 1}. {step.title || step.sectionTitle || step.type.replaceAll("_", " ")}
                  </div>
                  <div className="tabular" style={{ fontSize: 11, color: "var(--muted)" }}>
                    {step.type.replaceAll("_", " ")} · {stepStatus}
                  </div>
                </div>
                {stepStatus === "PENDING" && (
                  <div style={{ display: "flex", gap: 6 }}>
                    <button
                      className="small-button approve"
                      type="button"
                      disabled={busy}
                      onClick={() => void decideStep(step.id, "APPROVED")}
                    >
                      Approve
                    </button>
                    <button
                      className="small-button reject"
                      type="button"
                      disabled={busy}
                      onClick={() => void decideStep(step.id, "REJECTED")}
                    >
                      Skip
                    </button>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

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
            background: "var(--glass-surface-fallback)",
            color: "var(--ink)",
            padding: 12,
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
            background: "var(--glass-surface-fallback)",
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
              background: "var(--glass-tier3-bg)",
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

      <div className="inbox-actions" style={{ justifyContent: "flex-end" }}>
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
            {planSteps.length > 0 ? "Approve remaining" : "Approve"}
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
  const [multiStep, setMultiStep] = useState(false);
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
          multiStep,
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
      const engineName =
        data.proposal?.engineUsed === "POLLINATIONS"
          ? "Pollinations.ai"
          : data.proposal?.engineUsed === "FALLBACK"
            ? "built-in backup"
            : data.proposal?.engineUsed;
      const msg = engineName
        ? `Draft ready for review (${engineName}).`
        : "Draft ready for review.";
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
    <form className="panel glass-card-strong stack" style={{ padding: 18, gap: 12 }} onSubmit={submit}>
      <label className="field" style={{ margin: 0 }}>
        NEW DRAFT
        <textarea
          value={prompt}
          onChange={(event) => setPrompt(event.currentTarget.value)}
          rows={2}
          maxLength={4000}
          required
          disabled={busy}
          placeholder="Describe a task or multi-step workflow to draft for review…"
        />
      </label>
      <div className="sample-prompt-row" aria-label="Sample prompts">
        <span style={{ fontSize: 11.5, color: "var(--muted)" }}>Try sample:</span>
        {SAMPLE_PROMPTS.map((sample) => (
          <button
            key={sample.label}
            type="button"
            className="sample-prompt-btn"
            disabled={busy}
            onClick={() => {
              setPrompt(sample.prompt);
              setMultiStep(sample.multiStep);
            }}
          >
            {sample.label}
          </button>
        ))}
      </div>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: 12 }}>
        <label style={{ display: "inline-flex", alignItems: "center", gap: 8, fontSize: 13, color: "var(--ink)" }}>
          <input
            type="checkbox"
            checked={multiStep}
            onChange={(event) => setMultiStep(event.currentTarget.checked)}
            disabled={busy}
          />
          Multi-step plan (tasks + doc update)
        </label>
        <button className="button button-primary" type="submit" disabled={busy || !prompt.trim()}>
          {busy ? "Drafting…" : "Create draft"}
        </button>
      </div>
      {status && (
        <p className={isError ? "form-error" : "success-message"} role="status" style={{ margin: 0 }}>
          {status}
        </p>
      )}
    </form>
  );
}
