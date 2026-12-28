import Link from "next/link";
import { LoginForm } from "@/app/components/login-form";
import { MeridianIcon } from "@/app/components/meridian-icon";
import { ThemeToggle } from "@/app/components/theme-toggle";
import { WaveBackdrop } from "@/app/components/wave-backdrop";
import { isDemoMode } from "@/lib/demo-mode";

export default function LoginPage() {
  const demoMode = isDemoMode();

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
          <h1>Sign in</h1>
          <p>
            {demoMode
              ? "Try the sample workspace. Changes stay in memory."
              : "Open your team workspace."}
          </p>
          <LoginForm demoMode={demoMode} />
        </section>
      </main>
    </div>
  );
}
