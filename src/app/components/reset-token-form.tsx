"use client";

import Link from "next/link";
import { useState } from "react";
import type { FormEvent } from "react";
import { useSearchParams } from "next/navigation";

export function ResetTokenForm() {
  const searchParams = useSearchParams();
  const [token, setToken] = useState(searchParams.get("token") ?? "");
  const [displayName, setDisplayName] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [doneMessage, setDoneMessage] = useState("");
  const [loading, setLoading] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setDoneMessage("");
    setLoading(true);
    try {
      const res = await fetch("/api/auth/redeem-token", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          token: token.trim(),
          ...(displayName.trim() ? { displayName: displayName.trim() } : {}),
          password,
        }),
      });
      const data = (await res.json()) as { ok?: boolean; purpose?: string; email?: string; error?: string };
      if (!res.ok) {
        setError(data.error ?? "Could not redeem this link.");
        return;
      }
      setDoneMessage(
        data.purpose === "PASSWORD_RESET"
          ? `Password updated for ${data.email}. You can sign in now.`
          : `Account ready for ${data.email}. You can sign in now.`,
      );
      setPassword("");
    } catch {
      setError("Network error. Try again.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <form onSubmit={submit}>
      <label className="field">
        INVITE OR RESET TOKEN
        <input
          value={token}
          onChange={(e) => setToken(e.currentTarget.value)}
          required
          minLength={16}
          placeholder="Paste the token from your link"
        />
      </label>
      <label className="field">
        DISPLAY NAME (OPTIONAL FOR NEW INVITES)
        <input
          value={displayName}
          onChange={(e) => setDisplayName(e.currentTarget.value)}
          minLength={2}
          maxLength={80}
          placeholder="Your name"
        />
      </label>
      <label className="field">
        NEW PASSWORD (8+ CHARACTERS)
        <input
          type="password"
          value={password}
          onChange={(e) => setPassword(e.currentTarget.value)}
          required
          minLength={8}
          maxLength={200}
        />
      </label>
      {error && <p className="form-error" role="alert">{error}</p>}
      {doneMessage && <p className="success-message" role="status">{doneMessage}</p>}
      <button className="button button-primary" type="submit" disabled={loading} style={{ width: "100%", marginTop: 8 }}>
        {loading ? "Saving…" : "Continue"}
      </button>
      <div style={{ marginTop: 12, textAlign: "center", fontSize: 12.5 }}>
        <Link href="/login" style={{ color: "var(--accent-bright)" }}>Back to sign in</Link>
      </div>
    </form>
  );
}
