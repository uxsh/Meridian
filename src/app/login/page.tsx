import Link from "next/link";
import { LoginForm } from "@/app/components/login-form";
import { MeridianIcon } from "@/app/components/meridian-icon";
import { ThemeToggle } from "@/app/components/theme-toggle";

export default function LoginPage() {
  return (
    <main className="login-wrap">
      <section className="login-card glass-card">
        <div className="login-card-top">
          <Link className="wordmark" href="/">
            <MeridianIcon size={28} /> Meridian
          </Link>
          <ThemeToggle />
        </div>
        <h1>Welcome back.</h1>
        <p>Sign in to pick up where your team left off.</p>
        <LoginForm />
        <div className="demo-credentials">
          Demo workspace access<br />
          <span className="tabular">alex@meridian.team / meridian-demo</span>
        </div>
      </section>
    </main>
  );
}
