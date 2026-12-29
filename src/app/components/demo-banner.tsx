"use client";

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

      pushToast("Demo data reset.", "success");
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
      <div className="demo-strip" role="region" aria-label="Demo controls">
        <div className="demo-strip-meta">
          <span>
            {error || "Demo workspace — sample data resets when you leave or restart."}
          </span>
        </div>
        <div className="demo-strip-actions">
          <button
            type="button"
            className="demo-strip-btn"
            aria-expanded={healthOpen}
            onClick={() => void inspectHealth()}
          >
            {healthOpen ? "Hide status" : "Status"}
          </button>
          <button
            type="button"
            className="demo-strip-btn"
            onClick={() => void handleReset()}
            disabled={resetting}
          >
            {resetting ? "Resetting…" : "Reset demo"}
          </button>
        </div>
      </div>

      {healthOpen && (
        <div className="demo-health-panel" role="status" aria-label="Workspace status">
          <div className="demo-health-items">
            {healthLoading ? (
              <span style={{ color: "var(--muted)" }}>Checking status…</span>
            ) : (
              <>
                <span className="demo-health-kv">
                  Status: <strong>{health?.status ?? "ok"}</strong>
                </span>
                {health?.mode && (
                  <span className="demo-health-kv">
                    Mode: <strong>{health.mode === "sandbox" ? "Demo" : health.mode}</strong>
                  </span>
                )}
                {health?.database && (
                  <span className="demo-health-kv">
                    Storage: <strong>{health.database}</strong>
                  </span>
                )}
                <span className="demo-health-kv">
                  Search:{" "}
                  <strong>{health?.vectorEnabled ? "Smart search" : "Keyword search"}</strong>
                </span>
              </>
            )}
          </div>
        </div>
      )}
    </>
  );
}
