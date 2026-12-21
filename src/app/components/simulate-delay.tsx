"use client";

import { useState } from "react";

export function SimulateDelay({ slug }: { slug: string }) {
  const [status, setStatus] = useState("");

  async function simulate() {
    setStatus("Simulating backend delay…");
    try {
      const response = await fetch(`/api/w/${slug}/simulate-delay`, { method: "POST" });
      if (!response.ok) throw new Error("Simulation failed");
      setStatus("Backend delay recorded in the audit log.");
    } catch {
      setStatus("Unable to run the simulation. Try again.");
    }
  }

  return (
    <div>
      <button className="button button-outline" type="button" onClick={simulate} disabled={status.startsWith("Simulating")}>
        {status.startsWith("Simulating") ? "Working…" : "Simulate Backend Delay"}
      </button>
      {status && <p className={status.startsWith("Unable") ? "form-error" : "success-message"} role="status">{status}</p>}
    </div>
  );
}
