"use client";

import { useMemo, useState } from "react";
import { formatDateTime } from "@/lib/format-date";

export type AuditEventRow = {
  id: string;
  action: string;
  actorType: string;
  actorName: string | null;
  requestId: string;
  userAgent: string | null;
  ipHash: string | null;
  createdAt: string;
};

type CategoryKey =
  | "ALL"
  | "TASKS"
  | "CHANNELS"
  | "DOCS"
  | "PROPOSALS"
  | "SECURITY"
  | "AI";

function classifyAction(action: string): Exclude<CategoryKey, "ALL"> {
  const upper = action.toUpperCase();
  if (upper.includes("TASK") || upper.includes("DEPENDENCY")) return "TASKS";
  if (
    upper.includes("CHANNEL") ||
    upper.includes("MESSAGE") ||
    upper.includes("REACTION") ||
    upper.includes("EMOJI")
  ) {
    return "CHANNELS";
  }
  if (upper.includes("DOC") || upper.includes("INGEST") || upper.includes("EXPORT")) {
    return "DOCS";
  }
  if (upper.includes("PROPOSAL")) return "PROPOSALS";
  if (upper.includes("AI_") || upper.includes("PROVIDER")) return "AI";
  return "SECURITY";
}

const CHIPS: Array<{ key: CategoryKey; label: string }> = [
  { key: "ALL", label: "All" },
  { key: "TASKS", label: "Tasks" },
  { key: "CHANNELS", label: "Channels" },
  { key: "DOCS", label: "Docs" },
  { key: "PROPOSALS", label: "Proposals" },
  { key: "SECURITY", label: "Auth & security" },
  { key: "AI", label: "AI" },
];

export function AuditTableClient({
  slug,
  events: initialEvents,
  initialNextCursor = null,
  initialHasMore = false,
}: {
  slug?: string;
  events: AuditEventRow[];
  initialNextCursor?: string | null;
  initialHasMore?: boolean;
}) {
  const [events, setEvents] = useState<AuditEventRow[]>(initialEvents);
  const [nextCursor, setNextCursor] = useState<string | null>(initialNextCursor);
  const [hasMore, setHasMore] = useState(initialHasMore);
  const [loadingMore, setLoadingMore] = useState(false);
  const [category, setCategory] = useState<CategoryKey>("ALL");
  const [query, setQuery] = useState("");

  async function loadMore() {
    if (!slug || !nextCursor || loadingMore) return;
    setLoadingMore(true);
    try {
      const response = await fetch(
        `/api/w/${slug}/audit?cursor=${encodeURIComponent(nextCursor)}&limit=50`,
      );
      if (!response.ok) return;
      const data = (await response.json()) as {
        events?: AuditEventRow[];
        nextCursor?: string | null;
        hasMore?: boolean;
      };
      if (data.events && data.events.length > 0) {
        setEvents((prev) => {
          const seen = new Set(prev.map((e) => e.id));
          return [...prev, ...data.events!.filter((e) => !seen.has(e.id))];
        });
      }
      setNextCursor(data.nextCursor ?? null);
      setHasMore(Boolean(data.hasMore));
    } finally {
      setLoadingMore(false);
    }
  }

  const counts = useMemo(() => {
    const map: Record<CategoryKey, number> = {
      ALL: events.length,
      TASKS: 0,
      CHANNELS: 0,
      DOCS: 0,
      PROPOSALS: 0,
      SECURITY: 0,
      AI: 0,
    };
    for (const ev of events) {
      map[classifyAction(ev.action)] += 1;
    }
    return map;
  }, [events]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return events.filter((ev) => {
      if (category !== "ALL" && classifyAction(ev.action) !== category) {
        return false;
      }
      if (!q) return true;
      return (
        ev.action.toLowerCase().includes(q) ||
        (ev.actorName?.toLowerCase().includes(q) ?? false) ||
        ev.actorType.toLowerCase().includes(q) ||
        ev.requestId.toLowerCase().includes(q)
      );
    });
  }, [events, category, query]);

  return (
    <div className="stack" style={{ gap: 14 }}>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, flexWrap: "wrap" }}>
        <div className="filter-chips" role="tablist" aria-label="Filter activity events">
          {CHIPS.map((chip) => (
            <button
              key={chip.key}
              type="button"
              role="tab"
              aria-selected={category === chip.key}
              className={`filter-chip tabular${category === chip.key ? " active" : ""}`}
              onClick={() => setCategory(chip.key)}
            >
              {chip.label}
              <span style={{ opacity: 0.7 }}>{counts[chip.key]}</span>
            </button>
          ))}
        </div>
        <input
          className="search-input"
          type="search"
          value={query}
          onChange={(e) => setQuery(e.currentTarget.value)}
          placeholder="Filter by action, actor, or request ID…"
          aria-label="Filter activity"
          style={{ width: "min(100%, 280px)", minHeight: 36 }}
        />
      </div>

      <section className="panel glass-card-strong">
        {filtered.length === 0 ? (
          <div className="empty-state">
            {events.length === 0
              ? "No activity has been recorded yet."
              : "No matching events for this filter."}
          </div>
        ) : (
          <div className="table-scroll" style={{ maxHeight: 620, overflowY: "auto" }}>
            <table className="audit-table">
              <thead>
                <tr>
                  <th>Activity</th>
                  <th>Actor</th>
                  <th>Request ID</th>
                  <th>Client</th>
                  <th>Recorded</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((event) => (
                  <tr key={event.id}>
                    <td style={{ textTransform: "capitalize" }}>
                      {event.action.replaceAll("_", " ").toLowerCase()}
                    </td>
                    <td style={{ fontSize: 12, fontWeight: 600, color: "var(--accent-bright)" }}>
                      {event.actorName ? `${event.actorName} (${event.actorType})` : event.actorType}
                    </td>
                    <td
                      className="tabular"
                      style={{
                        color: "var(--muted)",
                        fontFamily: "var(--font-geist-mono), monospace",
                        fontSize: 12,
                      }}
                    >
                      {event.requestId}
                    </td>
                    <td
                      style={{
                        color: "var(--muted)",
                        fontSize: 11.5,
                        maxWidth: 200,
                        overflow: "hidden",
                        textOverflow: "ellipsis",
                        whiteSpace: "nowrap",
                      }}
                      title={event.userAgent ?? ""}
                    >
                      {event.userAgent ? event.userAgent.slice(0, 36) : "—"}
                      {event.ipHash ? ` · #${event.ipHash.slice(0, 6)}` : ""}
                    </td>
                    <td className="tabular" style={{ color: "var(--muted)", whiteSpace: "nowrap" }}>
                      {formatDateTime(event.createdAt)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {hasMore && nextCursor && (
          <div style={{ padding: 14, textAlign: "center", borderTop: "1px solid var(--line)" }}>
            <button
              type="button"
              className="small-button"
              disabled={loadingMore}
              onClick={() => void loadMore()}
            >
              {loadingMore ? "Loading older events…" : "Load older events"}
            </button>
          </div>
        )}
      </section>
    </div>
  );
}
