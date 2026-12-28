"use client";

import { useEffect, useState } from "react";
import type { ReactNode } from "react";

export function OverviewDisclosure({
  storageKey,
  label,
  summaryItems,
  children,
}: {
  storageKey: string;
  label: string;
  summaryItems: string[];
  children: ReactNode;
}) {
  const [expanded, setExpanded] = useState(false);

  useEffect(() => {
    try {
      const saved = window.localStorage.getItem(storageKey);
      if (saved === "1") {
        // Hydrate saved user preference after mount to avoid SSR mismatch.
        const id = requestAnimationFrame(() => setExpanded(true));
        return () => cancelAnimationFrame(id);
      }
    } catch {
      // Ignore storage access errors in private browsing modes.
    }
  }, [storageKey]);

  function toggle() {
    setExpanded((prev) => {
      const next = !prev;
      try {
        window.localStorage.setItem(storageKey, next ? "1" : "0");
      } catch {
        // Ignore storage write failures.
      }
      return next;
    });
  }

  return (
    <section className="overview-disclosure" aria-label={label}>
      <button
        type="button"
        className="overview-disclosure-trigger"
        aria-expanded={expanded}
        onClick={toggle}
      >
        <span className="overview-disclosure-title">
          <svg
            className={`overview-disclosure-chevron${expanded ? " open" : ""}`}
            width="14"
            height="14"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.2"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <polyline points="9 18 15 12 9 6" />
          </svg>
          <span>{label}</span>
        </span>
        <span className="overview-disclosure-meta">
          {summaryItems.map((item, idx) => (
            <span key={item} className="overview-disclosure-chip tabular">
              {idx > 0 && (
                <span aria-hidden="true" className="overview-disclosure-dot">
                  ·
                </span>
              )}
              {item}
            </span>
          ))}
          <span className="overview-disclosure-action">
            {expanded ? "Hide" : "Show"}
          </span>
        </span>
      </button>

      <div className={`overview-disclosure-panel${expanded ? " open" : ""}`}>
        <div className="overview-disclosure-inner">
          <div className="overview-disclosure-grid">{children}</div>
        </div>
      </div>
    </section>
  );
}

export function OverviewTaskPreview({
  initialCount = 3,
  items,
}: {
  initialCount?: number;
  items: ReactNode[];
}) {
  const [showAll, setShowAll] = useState(false);
  const hasMore = items.length > initialCount;
  const visible = showAll || !hasMore ? items : items.slice(0, initialCount);

  return (
    <>
      <div className="overview-task-list">{visible}</div>
      {hasMore && (
        <div className="overview-task-toggle-row">
          <button
            type="button"
            className="overview-ghost-toggle tabular"
            onClick={() => setShowAll((prev) => !prev)}
            aria-expanded={showAll}
          >
            {showAll
              ? "Show fewer"
              : `Show ${items.length - initialCount} more task${items.length - initialCount === 1 ? "" : "s"}`}
          </button>
        </div>
      )}
    </>
  );
}
