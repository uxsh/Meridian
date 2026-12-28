import Link from "next/link";
import { Suspense } from "react";
import { MeridianIcon } from "@/app/components/meridian-icon";
import { ResetTokenForm } from "@/app/components/reset-token-form";
import { ThemeToggle } from "@/app/components/theme-toggle";
import { WaveBackdrop } from "@/app/components/wave-backdrop";

export default function ResetPage() {
  return (
    <div className="wave-stage">
      <WaveBackdrop />
      <main className="login-wrap">
        <section className="login-card wave-glass-card">
          <div className="login-card-top">
            <Link className="wordmark" href="/" style={{ color: "var(--ink)" }}>
              <MeridianIcon size={28} />
              <span>Meridian</span>
            </Link>
            <ThemeToggle />
          </div>
          <h1>Accept invite or reset password</h1>
          <p>Use your single-use link to set a password and sign in.</p>
          <Suspense fallback={<p className="empty-state">Loading…</p>}>
            <ResetTokenForm />
          </Suspense>
        </section>
      </main>
    </div>
  );
}
