"use client";

import Link from "next/link";

export function OverviewQuickFlows({
  slug,
  pendingProposals,
  documentCount,
}: {
  slug: string;
  pendingProposals: number;
  documentCount: number;
}) {
  return (
    <section
      className="overview-flows meridian-enter meridian-enter-2"
      aria-label="Core workspace workflows"
    >
      <button
        type="button"
        className="overview-flow-card"
        onClick={() => window.dispatchEvent(new CustomEvent("meridian:open-palette"))}
      >
        <div>
          <strong>Hybrid Workspace Search</strong>
          <span>Filter messages &amp; docs with RRF citations</span>
        </div>
        <kbd className="inline-kbd">⌘K</kbd>
      </button>

      <Link href={`/w/${slug}/docs`} className="overview-flow-card">
        <div>
          <strong>CRDT Doc Studio</strong>
          <span className="tabular">
            {documentCount} indexed doc{documentCount === 1 ? "" : "s"} · live snapshots
          </span>
        </div>
        <span style={{ color: "var(--accent-bright)", fontSize: 13, fontWeight: 600 }}>
          Open →
        </span>
      </Link>

      <Link href={`/w/${slug}/inbox`} className="overview-flow-card">
        <div>
          <strong>Approval Diff Inbox</strong>
          <span className="tabular">
            {pendingProposals} draft{pendingProposals === 1 ? "" : "s"} awaiting human review
          </span>
        </div>
        <span style={{ color: "var(--accent-bright)", fontSize: 13, fontWeight: 600 }}>
          Review →
        </span>
      </Link>
    </section>
  );
}
