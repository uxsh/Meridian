"use client";

import { useState } from "react";
import { usePathname } from "next/navigation";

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

export function DemoBanner() {
  const pathname = usePathname();
  const [resetting, setResetting] = useState(false);
  const [error, setError] = useState("");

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

      window.location.assign(target);
    } catch {
      setError("Could not reset demo data.");
    } finally {
      setResetting(false);
    }
  }

  return (
    <div className="demo-strip" role="status">
      <span>
        {error || "Demo mode — data resets in memory and API keys are not saved."}
      </span>
      <button
        type="button"
        className="small-button"
        onClick={() => void handleReset()}
        disabled={resetting}
        style={{ padding: "4px 12px", fontSize: 12 }}
      >
        {resetting ? "Resetting…" : "Reset demo"}
      </button>
    </div>
  );
}
