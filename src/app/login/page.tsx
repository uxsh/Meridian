import Link from "next/link";
import { LoginForm } from "@/app/components/login-form";
import { MeridianIcon } from "@/app/components/meridian-icon";
import { ThemeToggle } from "@/app/components/theme-toggle";
import { isDemoMode } from "@/lib/demo-mode";

export const dynamic = "force-dynamic";

export default function LoginPage() {
  const demoMode = isDemoMode();

  return (
    <div className="lp-page" style={{ display: "flex", flexDirection: "column" }}>
      <header className="lp-nav">
        <div className="lp-nav-inner">
          <Link className="lp-brand" href="/">
            <MeridianIcon size={24} />
            <span>Meridian</span>
          </Link>
          <div style={{ display: "flex", alignItems: "center", gap: 14 }}>
            <Link href="/" className="lp-link-quiet" style={{ fontSize: 13 }}>
              ← Back home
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
          <h1 style={{ marginTop: 0 }}>Sign in</h1>
          <p>
            {demoMode
              ? "Explore the sample workspace. Nothing you change is permanent."
              : "Open your team workspace."}
          </p>
          <LoginForm demoMode={demoMode} />
        </section>
      </main>
    </div>
  );
}
