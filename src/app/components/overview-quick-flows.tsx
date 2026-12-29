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
          <strong>Smart Search</strong>
          <span>Search messages and docs with source links</span>
        </div>
        <kbd className="inline-kbd">⌘K</kbd>
      </button>

      <Link href={`/w/${slug}/docs`} className="overview-flow-card">
        <div>
          <strong>Live Documents</strong>
          <span className="tabular">
            {documentCount} document{documentCount === 1 ? "" : "s"} · version history
          </span>
        </div>
        <span style={{ color: "var(--muted)", fontSize: 13, fontWeight: 500 }}>
          Open →
        </span>
      </Link>

      <Link href={`/w/${slug}/inbox`} className="overview-flow-card">
        <div>
          <strong>Review Inbox</strong>
          <span className="tabular">
            {pendingProposals} draft{pendingProposals === 1 ? "" : "s"} awaiting review
          </span>
        </div>
        <span style={{ color: "var(--muted)", fontSize: 13, fontWeight: 500 }}>
          Review →
        </span>
      </Link>
    </section>
  );
}
