"use client";

import Link from "next/link";
import { useState } from "react";

type TabId = "crdt" | "search" | "diff";

const TABS: Array<{ id: TabId; label: string; summary: string }> = [
  {
    id: "crdt",
    label: "CRDT Doc Studio",
    summary: "Real-time Yjs co-editing, sequence snapshots, and direct selection-to-proposal.",
  },
  {
    id: "search",
    label: "Hybrid RRF Search",
    summary: "Fused pgvector cosine + tsvector lexical search with section breadcrumbs and private-channel isolation.",
  },
  {
    id: "diff",
    label: "Multi-Step Approval Diffs",
    summary: "Human-in-the-loop Inbox with per-step dry-run state transitions, citations, and missing-context refusals.",
  },
];

export function LandingShowcase({ demoMode }: { demoMode: boolean }) {
  const [active, setActive] = useState<TabId>("crdt");

  return (
    <section
      className="mx-auto max-w-5xl px-6 pb-16"
      aria-label="Interactive workspace architecture preview"
    >
      <div className="landing-bento-shell">
        <div className="landing-bento-bar">
          <div className="landing-bento-tabs" role="tablist" aria-label="Core workspace flows">
            {TABS.map((tab) => (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={active === tab.id}
                className={`landing-bento-tab${active === tab.id ? " active" : ""}`}
                onClick={() => setActive(tab.id)}
              >
                {tab.label}
              </button>
            ))}
          </div>
          <Link href="/login" className="small-button">
            {demoMode ? "Try live in demo →" : "Open workspace →"}
          </Link>
        </div>

        {active === "crdt" && (
          <div className="landing-bento-stage" role="tabpanel" aria-label="CRDT Doc Studio preview">
            <div className="landing-bento-pane">
              <div className="flex items-center justify-between gap-2">
                <strong className="text-[14px]" style={{ color: "var(--ink)" }}>
                  Launch Brief — Q4 Rollout
                </strong>
                <span className="tabular text-[11.5px]" style={{ color: "var(--muted)" }}>
                  Yjs CRDT · v14 · Synced
                </span>
              </div>
              <pre
                style={{
                  margin: 0,
                  padding: "12px 14px",
                  borderRadius: 12,
                  border: "1px solid var(--glass-tier3-border)",
                  background: "var(--glass-tier3-bg)",
                  color: "var(--ink)",
                  fontFamily: "var(--font-geist-mono), monospace",
                  fontSize: 12,
                  lineHeight: 1.6,
                  whiteSpace: "pre-wrap",
                }}
              >
                {`## Rollout Gate Checklist\n- Verify outbound webhook TLS pinning before GA\n- Confirm S3 presigned media scan status: VERIFIED\n- Convert unresolved checklist items into Inbox proposal`}
              </pre>
            </div>
            <div className="landing-bento-pane">
              <strong className="text-[13px]" style={{ color: "var(--ink)" }}>
                Doc Studio guarantees
              </strong>
              <div className="text-[12.5px]" style={{ color: "var(--muted)", lineHeight: 1.55 }}>
                <strong style={{ color: "var(--ink)" }}>Monotonic versioning:</strong>{" "}
                <code className="inline-kbd">docVersion</code> &amp; <code className="inline-kbd">snapshotSeq</code> prevent background chunking from overwriting newer edits.
              </div>
              <div className="text-[12.5px]" style={{ color: "var(--muted)", lineHeight: 1.55 }}>
                <strong style={{ color: "var(--ink)" }}>Selection to plan:</strong> Highlight any section to draft a grounded <code className="inline-kbd">MULTI_STEP_PLAN</code> in Inbox.
              </div>
            </div>
          </div>
        )}

        {active === "search" && (
          <div className="landing-bento-stage" role="tabpanel" aria-label="Hybrid RRF Search preview">
            <div className="landing-bento-pane">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[12px] font-semibold" style={{ color: "var(--ink)" }}>
                  Query: <code className="inline-kbd">webhook retry policy kind:doc</code>
                </span>
                <span className="text-[11.5px] font-medium" style={{ color: "var(--accent-bright)" }}>
                  Hybrid vector + lexical (RRF)
                </span>
              </div>
              <div
                style={{
                  padding: "11px 13px",
                  borderRadius: 12,
                  border: "1px solid var(--glass-tier3-border)",
                  background: "var(--glass-tier3-bg)",
                  display: "grid",
                  gap: 4,
                }}
              >
                <div className="text-[12.5px] font-semibold" style={{ color: "var(--ink)" }}>
                  Architecture &amp; Security Runbook · Delivery &rsaquo; SSRF Guard
                </div>
                <div className="text-[12px]" style={{ color: "var(--muted)", lineHeight: 1.5 }}>
                  &ldquo;Outbound webhooks validate pinned DNS answers against private/loopback CIDRs and preserve TLS SNI over HTTPS.&rdquo;
                </div>
              </div>
            </div>
            <div className="landing-bento-pane">
              <strong className="text-[13px]" style={{ color: "var(--ink)" }}>
                Retrieval boundaries
              </strong>
              <div className="text-[12.5px]" style={{ color: "var(--muted)", lineHeight: 1.55 }}>
                <strong style={{ color: "var(--ink)" }}>Strict tenant &amp; DM isolation:</strong> Private channel chunks remain scoped to explicit channel members.
              </div>
              <div className="text-[12.5px]" style={{ color: "var(--muted)", lineHeight: 1.55 }}>
                <strong style={{ color: "var(--ink)" }}>Honest fallback:</strong> When embeddings aren&apos;t 768-d compatible, search cleanly falls back to <code className="inline-kbd">tsvector</code> lexical ranking.
              </div>
            </div>
          </div>
        )}

        {active === "diff" && (
          <div className="landing-bento-stage" role="tabpanel" aria-label="Multi-Step Diff Review preview">
            <div className="landing-bento-pane">
              <div className="flex items-center justify-between gap-2">
                <strong className="text-[14px]" style={{ color: "var(--ink)" }}>
                  Launch Readiness Plan · Pending Review
                </strong>
                <span className="tabular text-[11.5px]" style={{ color: "var(--muted)" }}>
                  2 steps · 1 citation
                </span>
              </div>
              <div
                style={{
                  display: "grid",
                  gap: 6,
                  fontSize: 12.5,
                  color: "var(--ink)",
                }}
              >
                <div
                  style={{
                    padding: "9px 11px",
                    borderRadius: 10,
                    border: "1px solid var(--glass-tier3-border)",
                    background: "var(--glass-tier3-bg)",
                  }}
                >
                  <span className="diff-verb">+ CREATE_TASK</span>{" "}
                  <strong>Audit webhook TLS pinning</strong>
                </div>
                <div
                  style={{
                    padding: "9px 11px",
                    borderRadius: 10,
                    border: "1px solid var(--glass-tier3-border)",
                    background: "var(--glass-tier3-bg)",
                  }}
                >
                  <span className="diff-verb">&sect; APPEND_DOC_SECTION</span>{" "}
                  <strong>Launch Brief &rsaquo; Pre-flight Sign-off</strong>
                </div>
              </div>
            </div>
            <div className="landing-bento-pane">
              <strong className="text-[13px]" style={{ color: "var(--ink)" }}>
                Human-in-the-loop control
              </strong>
              <div className="text-[12.5px]" style={{ color: "var(--muted)", lineHeight: 1.55 }}>
                <strong style={{ color: "var(--ink)" }}>Per-step approval:</strong> Approve or skip individual actions, inspect exact field diffs, or edit JSON before execution.
              </div>
              <div className="text-[12.5px]" style={{ color: "var(--muted)", lineHeight: 1.55 }}>
                <strong style={{ color: "var(--ink)" }}>Calm refusals:</strong> Insufficient grounded context refuses cleanly instead of fabricating mutations.
              </div>
            </div>
          </div>
        )}
      </div>
    </section>
  );
}
