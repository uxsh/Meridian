import Link from "next/link";
import { Suspense } from "react";
import { MeridianIcon } from "@/app/components/meridian-icon";
import { ResetTokenForm } from "@/app/components/reset-token-form";
import { ThemeToggle } from "@/app/components/theme-toggle";

export default function ResetPage() {
  return (
    <div className="lp-page" style={{ display: "flex", flexDirection: "column" }}>
      <header className="lp-nav">
        <div className="lp-nav-inner">
          <Link className="lp-brand" href="/">
            <MeridianIcon size={24} />
            <span>Meridian</span>
          </Link>
          <div style={{ display: "flex", alignItems: "center", gap: 14 }}>
            <Link href="/login" className="lp-link-quiet" style={{ fontSize: 13 }}>
              ← Sign in
            </Link>
            <ThemeToggle />
          </div>
        </div>
      </header>

      <main className="login-wrap" style={{ flex: 1 }}>
        <section
          className="login-card"
          style={{
            borderRadius: 22,
            border: "1px solid var(--lp-line)",
            background: "var(--lp-surface)",
            boxShadow: "var(--lp-shadow)",
          }}
        >
          <h1 style={{ marginTop: 0 }}>Set your password</h1>
          <p>Use your single-use link to accept an invite or reset access.</p>
          <Suspense fallback={<p className="empty-state">Loading…</p>}>
            <ResetTokenForm />
          </Suspense>
        </section>
      </main>
    </div>
  );
}
