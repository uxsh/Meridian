"use client";

import { useState } from "react";
import type { FormEvent } from "react";
import { useRouter } from "next/navigation";

export function LoginForm() {
  const router = useRouter();
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setLoading(true);
    const form = new FormData(event.currentTarget);
    try {
      const response = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          email: form.get("email"),
          password: form.get("password"),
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
        "workspaceSlug" in result &&
        typeof result.workspaceSlug === "string"
      ) {
        router.push(`/w/${result.workspaceSlug}/overview`);
        router.refresh();
      } else {
        setError("Your account is not part of a workspace.");
      }
    } catch {
      setError("The sign-in service is unavailable. Try again.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <form onSubmit={submit}>
      <label className="field">
        EMAIL ADDRESS
        <input name="email" type="email" autoComplete="email" required defaultValue="alex@meridian.team" />
      </label>
      <label className="field">
        PASSWORD
        <input name="password" type="password" autoComplete="current-password" required defaultValue="meridian-demo" />
      </label>
      {error && <p className="form-error" role="alert">{error}</p>}
      <button className="button button-primary" type="submit" disabled={loading} style={{ width: "100%", marginTop: 9 }}>
        {loading ? "Signing in…" : "Continue to Meridian"} <span aria-hidden="true">→</span>
      </button>
    </form>
  );
}
