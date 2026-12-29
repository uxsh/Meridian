"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { InboxActions } from "@/app/components/inbox-actions";
import { useToast } from "@/app/components/toast-provider";
import { formatDate, formatDateTime } from "@/lib/format-date";

export type InboxProposalRow = {
  id: string;
  status: string;
  engineUsed: string;
  model: string;
  latencyMs: number;
  createdAt: string;
  payload: unknown;
};

type FilterKey = "ALL" | "PENDING" | "APPROVED" | "REJECTED";

type StepDiffPreview = {
  id: string;
  type: string;
  verb: string;
  title: string;
  status: string;
  detail: string | null;
};

type CitationProvenance = {
  quote: string;
  documentId?: string;
  chunkId?: string;
  sectionTitle?: string;
};

function stepVerb(stepType: string): string {
  switch (stepType) {
    case "CREATE_TASK":
      return "+ CREATE";
    case "UPDATE_TASK":
      return "~ MUTATE";
    case "ADD_DEPENDENCY":
      return "→ LINK";
    case "APPEND_DOC_SECTION":
      return "§ SECTION";
    default:
      return stepType;
  }
}

function parseProposalDiff(payload: unknown): {
  type: string;
  title: string | null;
  summary: string | null;
  rationale: string;
  citations: CitationProvenance[];
  fields: Array<{ key: string; value: string }>;
  steps: StepDiffPreview[];
  isRefusal: boolean;
} {
  if (typeof payload !== "object" || payload === null) {
    return {
      type: "PROPOSAL",
      title: null,
      summary: null,
      rationale: "No rationale provided.",
      citations: [],
      fields: [],
      steps: [],
      isRefusal: false,
    };
  }
  const obj = payload as Record<string, unknown>;
  const citations: CitationProvenance[] = Array.isArray(obj.citations)
    ? obj.citations
        .filter(
          (c): c is Record<string, unknown> =>
            typeof c === "object" &&
            c !== null &&
            typeof (c as Record<string, unknown>).quote === "string",
        )
        .slice(0, 4)
        .map((c) => ({
          quote: String(c.quote),
          documentId: typeof c.documentId === "string" ? c.documentId : undefined,
          chunkId: typeof c.chunkId === "string" ? c.chunkId : undefined,
          sectionTitle: typeof c.sectionTitle === "string" ? c.sectionTitle : undefined,
        }))
    : [];

  const fields: Array<{ key: string; value: string }> = [];
  if (typeof obj.status === "string" && obj.status.trim()) {
    fields.push({ key: "Status", value: obj.status.replaceAll("_", " ") });
  }
  if (typeof obj.riskState === "string" && obj.riskState.trim()) {
    fields.push({ key: "Risk", value: obj.riskState.replaceAll("_", " ") });
  }
  if (typeof obj.dueAt === "string" && obj.dueAt.trim()) {
    const parsed = new Date(obj.dueAt);
    fields.push({
      key: "Due date",
      value: Number.isNaN(parsed.getTime()) ? obj.dueAt : formatDate(parsed),
    });
  }
  if (typeof obj.description === "string" && obj.description.trim()) {
    fields.push({ key: "Details", value: obj.description.trim() });
  }
  if (typeof obj.taskId === "string" && obj.taskId.trim()) {
    fields.push({ key: "Target ID", value: obj.taskId });
  }
  if (typeof obj.blockerTaskId === "string" && obj.blockerTaskId.trim()) {
    fields.push({ key: "Blocker ID", value: obj.blockerTaskId });
  }

  const steps: StepDiffPreview[] = Array.isArray(obj.steps)
    ? obj.steps
        .filter(
          (s): s is Record<string, unknown> =>
            typeof s === "object" && s !== null && typeof (s as Record<string, unknown>).id === "string",
        )
        .map((s) => {
          const type = typeof s.type === "string" ? s.type : "STEP";
          const title =
            typeof s.title === "string"
              ? s.title
              : typeof s.sectionTitle === "string"
                ? s.sectionTitle
                : type.replaceAll("_", " ");
          const detail =
            typeof s.description === "string" && s.description.trim()
              ? s.description.trim()
              : typeof s.content === "string" && s.content.trim()
                ? s.content.trim().slice(0, 180)
                : typeof s.taskId === "string"
                  ? `Target task ${s.taskId}`
                  : null;
          return {
            id: String(s.id),
            type,
            verb: stepVerb(type),
            title,
            status: typeof s.status === "string" ? s.status : "PENDING",
            detail,
          };
        })
    : [];

  const rationale = typeof obj.rationale === "string" ? obj.rationale : "No rationale provided.";
  const isRefusal =
    steps.length === 0 &&
    (citations.length === 0 ||
      /no matching context|insufficient context|missing context|could not find grounded/i.test(rationale));

  return {
    type: typeof obj.type === "string" ? obj.type : "PROPOSAL",
    title: typeof obj.title === "string" ? obj.title : null,
    summary: typeof obj.summary === "string" ? obj.summary : null,
    rationale,
    citations,
    fields,
    steps,
    isRefusal,
  };
}

function matchesFilter(status: string, filter: FilterKey): boolean {
  if (filter === "ALL") return true;
  if (filter === "PENDING") return status === "PENDING";
  if (filter === "APPROVED") return status === "APPROVED" || status === "EDITED_AND_APPROVED";
  return status === "REJECTED";
}

export function InboxListClient({
  slug,
  canApprove,
  proposals,
}: {
  slug: string;
  canApprove: boolean;
  proposals: InboxProposalRow[];
}) {
  const router = useRouter();
  const { pushToast } = useToast();
  const [filter, setFilter] = useState<FilterKey>("ALL");
  const [busyStepKey, setBusyStepKey] = useState<string | null>(null);

  const counts = useMemo(
    () => ({
      ALL: proposals.length,
      PENDING: proposals.filter((p) => p.status === "PENDING").length,
      APPROVED: proposals.filter(
        (p) => p.status === "APPROVED" || p.status === "EDITED_AND_APPROVED",
      ).length,
      REJECTED: proposals.filter((p) => p.status === "REJECTED").length,
    }),
    [proposals],
  );

  const visible = useMemo(
    () => proposals.filter((p) => matchesFilter(p.status, filter)),
    [proposals, filter],
  );

  const tabs: Array<{ key: FilterKey; label: string }> = [
    { key: "ALL", label: "All" },
    { key: "PENDING", label: "Pending" },
    { key: "APPROVED", label: "Approved" },
    { key: "REJECTED", label: "Rejected" },
  ];

  async function decideStep(
    proposalId: string,
    stepId: string,
    decision: "APPROVED" | "REJECTED",
  ) {
    const key = `${proposalId}:${stepId}`;
    setBusyStepKey(key);
    try {
      const response = await fetch(`/api/w/${slug}/proposals/${proposalId}/approve`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ stepAction: { stepId, decision } }),
      });
      const body = (await response.json().catch(() => ({}))) as { error?: string };
      if (!response.ok) {
        pushToast(body.error ?? `Could not ${decision.toLowerCase()} step.`, "error");
        return;
      }
      pushToast(
        decision === "APPROVED" ? "Step approved and applied." : "Step skipped.",
        decision === "APPROVED" ? "success" : "info",
      );
      router.refresh();
    } catch {
      pushToast("Network error while updating step.", "error");
    } finally {
      setBusyStepKey(null);
    }
  }

  return (
    <section className="panel glass-card-strong">
      <div className="panel-head" style={{ flexWrap: "wrap", gap: 12 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
          <h2>Drafts</h2>
          <span className="tabular" style={{ fontSize: 12.5, color: "var(--muted)" }}>
            {counts.PENDING} pending
          </span>
        </div>
        <div className="filter-chips" role="tablist" aria-label="Filter drafts by status">
          {tabs.map((tab) => (
            <button
              key={tab.key}
              type="button"
              role="tab"
              aria-selected={filter === tab.key}
              className={`filter-chip tabular${filter === tab.key ? " active" : ""}`}
              onClick={() => setFilter(tab.key)}
            >
              {tab.label}
              <span style={{ opacity: 0.7 }}>{counts[tab.key]}</span>
            </button>
          ))}
        </div>
      </div>

      {visible.length === 0 ? (
        <div className="empty-state">
          {filter === "ALL"
            ? "No drafts waiting for review."
            : `No ${filter.toLowerCase()} drafts.`}
        </div>
      ) : (
        <div className="inbox-list">
          {visible.map((proposal) => {
            const summary = parseProposalDiff(proposal.payload);
            const hasMultiSteps = summary.steps.length > 0;

            return (
              <article className="inbox-item inbox-item-stacked" key={proposal.id}>
                <div style={{ minWidth: 0 }}>
                  <div style={{ display: "flex", alignItems: "baseline", justifyContent: "space-between", gap: 10, flexWrap: "wrap" }}>
                    <h3 style={{ margin: 0 }}>
                      {summary.title ?? summary.type.replaceAll("_", " ")}
                    </h3>
                    <span className="tabular" style={{ fontSize: 11.5, color: "var(--muted)" }}>
                      {summary.type.replaceAll("_", " ")} · {proposal.status.replaceAll("_", " ")}
                    </span>
                  </div>

                  {summary.summary && (
                    <p style={{ margin: "6px 0 0", fontSize: 13.5, color: "var(--ink)" }}>
                      {summary.summary}
                    </p>
                  )}

                  {hasMultiSteps && (
                    <div className="diff-timeline" aria-label="Dry-run state transitions">
                      {summary.steps.map((step, idx) => {
                        const stepClass =
                          step.status === "APPROVED"
                            ? " approved"
                            : step.status === "REJECTED"
                              ? " rejected"
                              : "";
                        const isBusy = busyStepKey === `${proposal.id}:${step.id}`;
                        return (
                          <div className={`diff-step-card${stepClass}`} key={step.id}>
                            <div style={{ minWidth: 0, flex: 1 }}>
                              <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                                <span className="diff-verb">{step.verb}</span>
                                <strong style={{ fontSize: 13, color: "var(--ink)" }}>
                                  {idx + 1}. {step.title}
                                </strong>
                                <span className="tabular" style={{ fontSize: 11, color: "var(--muted)" }}>
                                  {step.status}
                                </span>
                              </div>
                              {step.detail && (
                                <p style={{ margin: "4px 0 0", fontSize: 12.5, color: "var(--muted)" }}>
                                  {step.detail}
                                </p>
                              )}
                            </div>

                            {proposal.status === "PENDING" &&
                              canApprove &&
                              (step.status ?? "PENDING") === "PENDING" && (
                                <div style={{ display: "flex", gap: 6, flexShrink: 0 }}>
                                  <button
                                    type="button"
                                    className="small-button approve"
                                    disabled={isBusy}
                                    onClick={() => void decideStep(proposal.id, step.id, "APPROVED")}
                                  >
                                    Approve
                                  </button>
                                  <button
                                    type="button"
                                    className="small-button reject"
                                    disabled={isBusy}
                                    onClick={() => void decideStep(proposal.id, step.id, "REJECTED")}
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

                  {summary.fields.length > 0 && (
                    <div className="proposal-diff-grid" aria-label="Proposed field mutations">
                      {summary.fields.map((field) => (
                        <div className="proposal-diff-row" key={field.key}>
                          <span className="proposal-diff-key">{field.key}</span>
                          <span
                            className="proposal-diff-val"
                            style={
                              field.key.endsWith("ID")
                                ? { fontFamily: "var(--font-geist-mono), monospace", fontSize: 11.5 }
                                : undefined
                            }
                          >
                            {field.value}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}

                  <p style={{ marginTop: 10, color: "var(--muted)", fontSize: 13 }}>
                    <em>{summary.rationale}</em>
                  </p>

                  {summary.isRefusal && (
                    <div className="refusal-callout" role="status">
                      <strong>Grounded refusal guard:</strong> Insufficient matching workspace citations were found, so no silent board or document mutations were fabricated.
                    </div>
                  )}

                  {summary.citations.length > 0 && (
                    <div style={{ marginTop: 10, display: "grid", gap: 6 }} aria-label="Grounded citations">
                      {summary.citations.map((c, idx) => (
                        <div className="diff-citation-card" key={idx}>
                          <div className="diff-citation-head">
                            <span>
                              {c.sectionTitle ? `Citation · ${c.sectionTitle}` : "Grounded citation"}
                            </span>
                            {c.documentId && (
                              <Link
                                href={`/w/${slug}/docs?doc=${encodeURIComponent(c.documentId)}${c.chunkId ? `&chunk=${encodeURIComponent(c.chunkId)}` : ""}`}
                              >
                                Inspect in Doc Studio →
                              </Link>
                            )}
                          </div>
                          <div>&ldquo;{c.quote.slice(0, 220)}&rdquo;</div>
                        </div>
                      ))}
                    </div>
                  )}

                  <div
                    style={{
                      marginTop: 12,
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "space-between",
                      flexWrap: "wrap",
                      gap: 12,
                    }}
                  >
                    <p className="tabular" style={{ margin: 0, fontSize: 11.5, color: "var(--muted)" }}>
                      {proposal.engineUsed} · {proposal.model} · {proposal.latencyMs} ms ·{" "}
                      {formatDateTime(proposal.createdAt)}
                    </p>

                    {proposal.status === "PENDING" && canApprove && (
                      <InboxActions
                        slug={slug}
                        proposalId={proposal.id}
                        payload={proposal.payload}
                        hideStepControls={hasMultiSteps}
                      />
                    )}
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
}
