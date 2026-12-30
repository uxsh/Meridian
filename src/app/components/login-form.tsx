"use client";

import Link from "next/link";
import { useState } from "react";
import type { FormEvent } from "react";

const DEMO_ACCOUNTS = [
  { name: "Alex Morgan", email: "alex@meridian.team", role: "Admin · Product Lead" },
  { name: "Sam Rivera", email: "sam@meridian.team", role: "Member · Frontend" },
  { name: "Maya Patel", email: "maya@meridian.team", role: "Member · Backend" },
  { name: "Devon Brooks", email: "devon@meridian.team", role: "Member · Design" },
  { name: "Priya Nair", email: "priya@meridian.team", role: "Member · QA & Release" },
  { name: "Jules Chen", email: "jules@meridian.team", role: "Viewer · Stakeholder" },
];

export function LoginForm({ demoMode = false }: { demoMode?: boolean }) {
  const [email, setEmail] = useState(demoMode ? "alex@meridian.team" : "");
  const [password, setPassword] = useState(demoMode ? "meridian-demo" : "");
  const [totpCode, setTotpCode] = useState("");
  const [requiresTotp, setRequiresTotp] = useState(false);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setLoading(true);
    let navigating = false;
    try {
      const response = await fetch("/api/auth/login", {
        method: "POST",
        credentials: "same-origin",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          email,
          password,
          ...(requiresTotp && totpCode.trim() ? { totpCode: totpCode.trim() } : {}),
        }),
      });
      const result: unknown = await response.json();
      if (!response.ok) {
        const message =
          typeof result === "object" &&
          result !== null &&
          "error" in result &&
          typeof result.error === "string"
            ? result.error
            : "Unable to sign in";
        setError(message);
        return;
      }
      if (
        typeof result === "object" &&
        result !== null &&
        "requiresTotp" in result &&
        (result as { requiresTotp?: boolean }).requiresTotp
      ) {
        setRequiresTotp(true);
        return;
      }
      if (
        typeof result === "object" &&
        result !== null &&
        "workspaceSlug" in result &&
        typeof result.workspaceSlug === "string"
      ) {
        navigating = true;
        window.location.assign(`/w/${result.workspaceSlug}/overview`);
        return;
      } else {
        setError("Your account is not part of a workspace.");
      }
    } catch {
      setError("The sign-in service is unavailable. Try again.");
    } finally {
      if (!navigating) setLoading(false);
    }
  }

  return (
    <form onSubmit={submit}>
      <label className="field">
        Email address
        <input
          name="email"
          type="email"
          autoComplete="email"
          required
          value={email}
          disabled={requiresTotp}
          onChange={(event) => setEmail(event.currentTarget.value)}
        />
      </label>
      <label className="field">
        Password
        <input
          name="password"
          type="password"
          autoComplete="current-password"
          required
          value={password}
          disabled={requiresTotp}
          onChange={(event) => setPassword(event.currentTarget.value)}
        />
      </label>
      {requiresTotp && (
        <label className="field">
          Authenticator code (6 digits)
          <input
            name="totpCode"
            type="text"
            inputMode="numeric"
            autoComplete="one-time-code"
            pattern="\d{6}"
            maxLength={6}
            required
            value={totpCode}
            onChange={(event) => setTotpCode(event.currentTarget.value.replace(/\D/g, ""))}
            placeholder="123456"
          />
        </label>
      )}
      {error && <p className="form-error" role="alert">{error}</p>}
      <button className="button button-primary" type="submit" disabled={loading} style={{ width: "100%", marginTop: 9 }}>
        {loading ? "Signing in…" : requiresTotp ? "Verify & sign in" : "Sign in"}
      </button>
      <div style={{ marginTop: 10, display: "flex", justifyContent: "space-between", fontSize: 12 }}>
        {requiresTotp ? (
          <button
            type="button"
            className="small-button"
            onClick={() => {
              setRequiresTotp(false);
              setTotpCode("");
              setError("");
            }}
          >
            Back
          </button>
        ) : <span />}
        <Link href="/reset" style={{ color: "var(--accent-bright)" }}>
          Have an invite or reset link?
        </Link>
      </div>
      {demoMode && !requiresTotp && (
        <div className="demo-credentials" style={{ marginTop: 14 }}>
          <strong>Demo accounts</strong>{" "}
          <span style={{ color: "var(--muted)", fontSize: 12 }}>
            (password: <code className="inline-kbd">meridian-demo</code>)
          </span>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(145px, 1fr))", gap: 6, marginTop: 8 }}>
            {DEMO_ACCOUNTS.map((acct) => (
              <button
                key={acct.email}
                type="button"
                className="small-button"
                onClick={() => {
                  setEmail(acct.email);
                  setPassword("meridian-demo");
                  setError("");
                }}
                style={{
                  textAlign: "left",
                  display: "flex",
                  flexDirection: "column",
                  alignItems: "flex-start",
                  gap: 1,
                  padding: "6px 9px",
                  borderColor: email === acct.email ? "var(--accent-bright)" : undefined,
                }}
              >
                <span style={{ fontWeight: 600, fontSize: 12 }}>{acct.name}</span>
                <span style={{ fontSize: 10.5, color: "var(--muted)" }}>{acct.role}</span>
              </button>
            ))}
          </div>
        </div>
      )}
    </form>
  );
}
