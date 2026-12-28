"use client";

import { useMemo, useState } from "react";
import { InboxActions } from "@/app/components/inbox-actions";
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

function parseProposalDiff(payload: unknown): {
  type: string;
  title: string | null;
  rationale: string;
  citations: Array<{ quote: string }>;
  fields: Array<{ key: string; value: string }>;
} {
  if (typeof payload !== "object" || payload === null) {
    return {
      type: "PROPOSAL",
      title: null,
      rationale: "No rationale provided.",
      citations: [],
      fields: [],
    };
  }
  const obj = payload as Record<string, unknown>;
  const citations = Array.isArray(obj.citations)
    ? obj.citations
        .filter(
          (c): c is { quote: string } =>
            typeof c === "object" &&
            c !== null &&
            typeof (c as Record<string, unknown>).quote === "string",
        )
        .slice(0, 3)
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

  return {
    type: typeof obj.type === "string" ? obj.type : "PROPOSAL",
    title: typeof obj.title === "string" ? obj.title : null,
    rationale: typeof obj.rationale === "string" ? obj.rationale : "No rationale provided.",
    citations,
    fields,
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
  const [filter, setFilter] = useState<FilterKey>("ALL");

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

  return (
    <section className="panel glass-card-strong">
      <div className="panel-head" style={{ flexWrap: "wrap", gap: 12 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
          <h2>Drafts</h2>
          <span className="pill pill-risk tabular">
            <span className="pill-dot" aria-hidden="true" />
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
            const pillClass =
              proposal.status === "PENDING"
                ? "pill pill-risk"
                : proposal.status === "APPROVED" || proposal.status === "EDITED_AND_APPROVED"
                  ? "pill pill-done"
                  : "pill pill-danger";

            return (
              <article className="inbox-item" key={proposal.id}>
                <div style={{ minWidth: 0, flex: 1 }}>
                  <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                    <h3 style={{ margin: 0 }}>
                      {summary.title ?? summary.type.replaceAll("_", " ")}
                    </h3>
                    <span className="pill pill-sapphire" style={{ fontSize: 10.5 }}>
                      {summary.type.replaceAll("_", " ")}
                    </span>
                  </div>

                  {summary.fields.length > 0 && (
                    <div className="proposal-diff-grid" aria-label="Proposed changes summary">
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

                  <p style={{ marginTop: 8 }}>
                    <em>{summary.rationale}</em>
                  </p>

                  {summary.citations.length > 0 && (
                    <div style={{ marginTop: 8, display: "grid", gap: 4 }}>
                      {summary.citations.map((c, idx) => (
                        <blockquote
                          key={idx}
                          style={{
                            margin: 0,
                            padding: "6px 10px",
                            border: "1px solid var(--glass-tier3-border)",
                            fontSize: 12,
                            color: "var(--muted)",
                            background: "var(--glass-input-bg)",
                            borderRadius: 10,
                          }}
                        >
                          &ldquo;{c.quote.slice(0, 200)}&rdquo;
                        </blockquote>
                      ))}
                    </div>
                  )}

                  <p className="tabular" style={{ marginTop: 8, fontSize: 11.5, color: "var(--muted)" }}>
                    {proposal.engineUsed} · {proposal.model} · {proposal.latencyMs} ms ·{" "}
                    {formatDateTime(proposal.createdAt)}
                  </p>
                </div>

                {proposal.status === "PENDING" && canApprove ? (
                  <InboxActions
                    slug={slug}
                    proposalId={proposal.id}
                    payload={proposal.payload}
                  />
                ) : (
                  <span className={pillClass}>
                    <span className="pill-dot" aria-hidden="true" />
                    {proposal.status.replaceAll("_", " ")}
                  </span>
                )}
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
}
