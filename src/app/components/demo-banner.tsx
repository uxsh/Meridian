"use client";

import Link from "next/link";
import { useState } from "react";
import { usePathname } from "next/navigation";
import { useToast } from "@/app/components/toast-provider";

const SAFE_STATIC_SEGMENTS = new Set([
  "overview",
  "activity",
  "board",
  "inbox",
  "docs",
  "audit",
  "settings/ai",
  "settings/members",
  "settings/security",
]);

type HealthSnapshot = {
  status?: string;
  mode?: string;
  database?: string;
  realtime?: string;
  vectorEnabled?: boolean;
};

export function DemoBanner() {
  const pathname = usePathname();
  const { pushToast } = useToast();
  const [resetting, setResetting] = useState(false);
  const [error, setError] = useState("");
  const [healthOpen, setHealthOpen] = useState(false);
  const [healthLoading, setHealthLoading] = useState(false);
  const [health, setHealth] = useState<HealthSnapshot | null>(null);

  const match = pathname.match(/^\/w\/([^/]+)/);
  const currentSlug = match?.[1] ?? "meridian";

  async function inspectHealth() {
    if (healthOpen) {
      setHealthOpen(false);
      return;
    }
    setHealthOpen(true);
    if (health) return;
    setHealthLoading(true);
    try {
      const res = await fetch("/api/health");
      const data = (await res.json().catch(() => ({}))) as HealthSnapshot;
      setHealth(data);
    } catch {
      setHealth({ status: "unavailable" });
    } finally {
      setHealthLoading(false);
    }
  }

  async function handleReset() {
    setResetting(true);
    setError("");
    try {
      const response = await fetch("/api/demo/reset", { method: "POST" });
      const data: unknown = await response.json().catch(() => null);
      if (!response.ok) {
        const message =
          typeof data === "object" &&
          data !== null &&
          "error" in data &&
          typeof data.error === "string"
            ? data.error
            : "Could not reset demo data.";
        setError(message);
        pushToast(message, "error");
        return;
      }
      const workspaceSlug =
        typeof data === "object" &&
        data !== null &&
        "workspaceSlug" in data &&
        typeof data.workspaceSlug === "string"
          ? data.workspaceSlug
          : "meridian";

      const prefix = `/w/${workspaceSlug}/`;
      const relative = pathname.startsWith(prefix)
        ? pathname.slice(prefix.length).replace(/\/+$/, "")
        : "";

      const target =
        pathname.startsWith(prefix) && SAFE_STATIC_SEGMENTS.has(relative)
          ? `${prefix}${relative}`
          : `${prefix}overview`;

      pushToast("Sandbox data reset to initial snapshot.", "success");
      window.location.assign(target);
    } catch {
      setError("Could not reset demo data.");
      pushToast("Could not reset demo data.", "error");
    } finally {
      setResetting(false);
    }
  }

  return (
    <>
      <div className="demo-strip" role="region" aria-label="Sandbox controls">
        <div className="demo-strip-meta">
          <span>
            {error || "Sandbox mode — sample data stays in memory and BYOK keys are never persisted."}
          </span>
        </div>
        <div className="demo-strip-actions">
          <button
            type="button"
            className="small-button"
            onClick={() => window.dispatchEvent(new CustomEvent("meridian:open-palette"))}
            style={{ padding: "4px 10px", fontSize: 11.5 }}
          >
            Search ⌘K
          </button>
          <Link
            href={`/w/${currentSlug}/docs`}
            className="small-button"
            style={{ padding: "4px 10px", fontSize: 11.5 }}
          >
            Doc Studio
          </Link>
          <Link
            href={`/w/${currentSlug}/inbox`}
            className="small-button"
            style={{ padding: "4px 10px", fontSize: 11.5 }}
          >
            Inbox Diffs
          </Link>
          <button
            type="button"
            className="small-button"
            aria-expanded={healthOpen}
            onClick={() => void inspectHealth()}
            style={{ padding: "4px 10px", fontSize: 11.5 }}
          >
            {healthOpen ? "Hide health" : "Readiness"}
          </button>
          <button
            type="button"
            className="small-button"
            onClick={() => void handleReset()}
            disabled={resetting}
            style={{ padding: "4px 11px", fontSize: 11.5 }}
          >
            {resetting ? "Resetting…" : "Reset demo"}
          </button>
        </div>
      </div>

      {healthOpen && (
        <div className="demo-health-panel" role="status" aria-label="Runtime readiness">
          <div className="demo-health-items">
            {healthLoading ? (
              <span style={{ color: "var(--muted)" }}>Checking /api/health…</span>
            ) : (
              <>
                <span className="demo-health-kv">
                  Status: <strong>{health?.status ?? "ok"}</strong>
                </span>
                {health?.mode && (
                  <span className="demo-health-kv">
                    Mode: <strong>{health.mode}</strong>
                  </span>
                )}
                {health?.database && (
                  <span className="demo-health-kv">
                    Database: <strong>{health.database}</strong>
                  </span>
                )}
                {health?.realtime && (
                  <span className="demo-health-kv">
                    Realtime: <strong>{health.realtime}</strong>
                  </span>
                )}
                <span className="demo-health-kv">
                  pgvector:{" "}
                  <strong>{health?.vectorEnabled ? "enabled" : "lexical fallback"}</strong>
                </span>
              </>
            )}
          </div>
          <Link
            href="/api/health"
            className="overview-subtle-link"
            style={{ fontSize: 11.5 }}
          >
            /api/health JSON →
          </Link>
        </div>
      )}
    </>
  );
}
