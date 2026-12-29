"use client";

import Link from "next/link";
import { useState } from "react";

type TabId = "crdt" | "search" | "diff";

const TABS: Array<{ id: TabId; label: string; summary: string }> = [
  {
    id: "crdt",
    label: "Live Documents",
    summary: "Edit together in real time, save versions, and turn selected text into a draft plan.",
  },
  {
    id: "search",
    label: "Smart Search",
    summary: "Search across messages and docs with section links and private-channel privacy.",
  },
  {
    id: "diff",
    label: "Review Inbox",
    summary: "Inspect proposed task and document changes with source links before anything updates.",
  },
];

export function LandingShowcase({ demoMode }: { demoMode: boolean }) {
  const [active, setActive] = useState<TabId>("crdt");

  return (
    <section
      className="mx-auto max-w-5xl px-6 pb-16"
      aria-label="Interactive workspace preview"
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
          <div className="landing-bento-stage" role="tabpanel" aria-label="Live Documents preview">
            <div className="landing-bento-pane">
              <div className="flex items-center justify-between gap-2">
                <strong className="text-[14px]" style={{ color: "var(--ink)" }}>
                  Launch Brief — Q4 Rollout
                </strong>
                <span className="tabular text-[11.5px]" style={{ color: "var(--muted)" }}>
                  Live Document · v14 · Synced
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
                {`## Rollout Gate Checklist\n- Verify outbound webhook security before launch\n- Confirm uploaded files passed safety checks\n- Turn open checklist items into a review draft`}
              </pre>
            </div>
            <div className="landing-bento-pane">
              <strong className="text-[13px]" style={{ color: "var(--ink)" }}>
                Built for calm collaboration
              </strong>
              <div className="text-[12.5px]" style={{ color: "var(--muted)", lineHeight: 1.55 }}>
                <strong style={{ color: "var(--ink)" }}>Version history:</strong>{" "}
                Save named versions anytime and restore previous edits without losing newer work.
              </div>
              <div className="text-[12.5px]" style={{ color: "var(--muted)", lineHeight: 1.55 }}>
                <strong style={{ color: "var(--ink)" }}>Selection to plan:</strong> Highlight any passage to draft a plan for review in your Inbox.
              </div>
            </div>
          </div>
        )}

        {active === "search" && (
          <div className="landing-bento-stage" role="tabpanel" aria-label="Smart Search preview">
            <div className="landing-bento-pane">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[12px] font-semibold" style={{ color: "var(--ink)" }}>
                  Query: <code className="inline-kbd">webhook retry policy kind:doc</code>
                </span>
                <span className="text-[11.5px] font-medium" style={{ color: "var(--accent-bright)" }}>
                  Smart search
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
                  Security Guide · Delivery &rsaquo; Safe Requests
                </div>
                <div className="text-[12px]" style={{ color: "var(--muted)", lineHeight: 1.5 }}>
                  &ldquo;Outgoing webhooks verify destination addresses before sending and keep connections encrypted.&rdquo;
                </div>
              </div>
            </div>
            <div className="landing-bento-pane">
              <strong className="text-[13px]" style={{ color: "var(--ink)" }}>
                Privacy by default
              </strong>
              <div className="text-[12.5px]" style={{ color: "var(--muted)", lineHeight: 1.55 }}>
                <strong style={{ color: "var(--ink)" }}>Private stays private:</strong> Private channels and direct messages only appear in search for their members.
              </div>
              <div className="text-[12.5px]" style={{ color: "var(--muted)", lineHeight: 1.55 }}>
                <strong style={{ color: "var(--ink)" }}>Always available:</strong> Works right away with keyword search, and upgrades to smart search when a search model is connected.
              </div>
            </div>
          </div>
        )}

        {active === "diff" && (
          <div className="landing-bento-stage" role="tabpanel" aria-label="Review Inbox preview">
            <div className="landing-bento-pane">
              <div className="flex items-center justify-between gap-2">
                <strong className="text-[14px]" style={{ color: "var(--ink)" }}>
                  Launch Readiness Plan · Pending Review
                </strong>
                <span className="tabular text-[11.5px]" style={{ color: "var(--muted)" }}>
                  2 steps · 1 source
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
                  <span className="diff-verb">+ New task</span>{" "}
                  <strong>Review webhook security checks</strong>
                </div>
                <div
                  style={{
                    padding: "9px 11px",
                    borderRadius: 10,
                    border: "1px solid var(--glass-tier3-border)",
                    background: "var(--glass-tier3-bg)",
                  }}
                >
                  <span className="diff-verb">&sect; Doc update</span>{" "}
                  <strong>Launch Brief &rsaquo; Pre-flight Sign-off</strong>
                </div>
              </div>
            </div>
            <div className="landing-bento-pane">
              <strong className="text-[13px]" style={{ color: "var(--ink)" }}>
                You stay in control
              </strong>
              <div className="text-[12.5px]" style={{ color: "var(--muted)", lineHeight: 1.55 }}>
                <strong style={{ color: "var(--ink)" }}>Step-by-step review:</strong> Approve or skip individual actions, review exact changes, or edit details before applying.
              </div>
              <div className="text-[12.5px]" style={{ color: "var(--muted)", lineHeight: 1.55 }}>
                <strong style={{ color: "var(--ink)" }}>Honest answers:</strong> When there isn&apos;t enough source context, drafts clearly say so instead of guessing.
              </div>
            </div>
          </div>
        )}
      </div>
    </section>
  );
}
