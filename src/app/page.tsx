import Link from "next/link";
import { MeridianIcon } from "@/app/components/meridian-icon";
import { ThemeToggle } from "@/app/components/theme-toggle";
import { WaveBackdrop } from "@/app/components/wave-backdrop";
import { isDemoMode } from "@/lib/demo-mode";

const features = [
  {
    index: "01",
    title: "Channels and threads",
    body: "Talk in team channels with live updates and replies stored in Postgres. No 90-day cutoff.",
  },
  {
    index: "02",
    title: "Task board",
    body: "Track planned, active, blocked, and done tasks. Links block cycles and flag downstream risk.",
  },
  {
    index: "03",
    title: "Review before changes",
    body: "AI drafts go to Inbox as pending suggestions. Nothing changes until a Member or Admin approves it.",
  },
  {
    index: "04",
    title: "Shared documents",
    body: "Paste briefs or meeting notes and search across documents and channel messages.",
  },
  {
    index: "05",
    title: "Bring your own key",
    body: "Use Gemini, OpenAI, Anthropic, or Ollama. Keys are encrypted at rest with AES-256-GCM.",
  },
  {
    index: "06",
    title: "Activity log",
    body: "See workspace actions, approvals, and key changes in one append-only Postgres table.",
  },
];

export default function Home() {
  const demoMode = isDemoMode();

  return (
    <div className="wave-stage">
      <WaveBackdrop />

      <div className="sticky top-4 z-40 px-4 pt-4">
        <header className="ml-glass-pill mx-auto flex max-w-4xl items-center justify-between gap-4 px-4 py-2">
          <Link href="/" className="wordmark" style={{ color: "var(--ink)" }}>
            <MeridianIcon size={26} />
            <span>Meridian</span>
          </Link>

          <div className="flex shrink-0 items-center gap-2.5">
            <a
              href="https://github.com/uxsh/meridian"
              target="_blank"
              rel="noreferrer"
              className="hidden whitespace-nowrap px-3 py-1.5 text-[13px] font-medium transition-opacity hover:opacity-80 sm:inline-flex"
              style={{ color: "var(--muted)" }}
            >
              GitHub
            </a>
            <ThemeToggle />
            <Link href="/login" className="button button-primary" style={{ minHeight: 36, padding: "0 16px" }}>
              {demoMode ? "Open demo" : "Sign in"}
            </Link>
          </div>
        </header>
      </div>

      <main className="relative z-10 w-full flex-1">
        <section className="mx-auto flex max-w-5xl flex-col items-center px-6 pt-16 pb-20 sm:pt-24 sm:pb-24">
          <article className="wave-glass-card relative flex w-full max-w-[680px] flex-col gap-10 p-8 sm:p-12">
            <div className="flex items-center justify-between gap-4 text-[12px] font-semibold tracking-[0.06em] uppercase" style={{ color: "var(--muted)" }}>
              <span>Meridian · Open Source</span>
              <span>Self-hosted</span>
            </div>

            <div className="flex flex-col gap-5">
              <h1
                className="text-balance text-[38px] font-bold leading-[1.04] tracking-[-0.04em] sm:text-[58px]"
                style={{ color: "var(--ink)" }}
              >
                A simple team workspace you can self-host.
              </h1>
              <p
                className="max-w-lg text-pretty text-[15.5px] leading-[1.6] sm:text-[17px]"
                style={{ color: "var(--landing-copy)" }}
              >
                Channels, tasks, documents, and an inbox for reviewing AI drafts before they touch your board.
              </p>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-4 pt-2">
              <div className="flex flex-wrap items-center gap-3">
                <Link href="/login" className="button button-primary">
                  {demoMode ? "Try demo" : "Sign in"}
                </Link>
                <a
                  href="https://github.com/uxsh/meridian"
                  target="_blank"
                  rel="noreferrer"
                  className="button button-outline"
                >
                  Source on GitHub
                </a>
              </div>
              <span className="text-[12.5px] font-medium" style={{ color: "var(--muted)" }}>
                MIT License
              </span>
            </div>
          </article>

          {demoMode && (
            <p className="mt-5 text-center text-[12.5px]" style={{ color: "var(--muted)" }}>
              Running in demo mode: sample data resets in memory and API keys are not saved.
            </p>
          )}
        </section>

        <section className="mx-auto max-w-5xl px-6 pb-20">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {features.map((feature) => (
              <article key={feature.title} className="ml-glass-card flex flex-col gap-3 p-6">
                <span
                  className="tabular text-[11px] font-semibold tracking-[0.08em]"
                  style={{ color: "var(--accent-bright)" }}
                >
                  {feature.index}
                </span>
                <h2
                  className="text-[17px] font-semibold tracking-[-0.02em]"
                  style={{ color: "var(--ink)" }}
                >
                  {feature.title}
                </h2>
                <p
                  className="text-pretty text-[14px] leading-[1.58]"
                  style={{ color: "var(--landing-description)" }}
                >
                  {feature.body}
                </p>
              </article>
            ))}
          </div>
        </section>

        <section className="mx-auto max-w-4xl px-6 pb-24">
          <div className="wave-glass-card flex flex-col items-center gap-5 px-8 py-12 text-center sm:px-12 sm:py-14">
            <h2
              className="text-balance text-[26px] font-bold tracking-[-0.03em] sm:text-[32px]"
              style={{ color: "var(--ink)" }}
            >
              Run it with Docker Compose
            </h2>
            <p
              className="max-w-lg text-[14.5px] leading-[1.6]"
              style={{ color: "var(--landing-description)" }}
            >
              Copy{" "}
              <code className="inline-kbd">.env.example</code> to{" "}
              <code className="inline-kbd">.env</code>, set{" "}
              <code className="inline-kbd">SESSION_SECRET</code>, then run{" "}
              <code className="inline-kbd">docker compose up -d</code>.
            </p>
            <div className="flex flex-wrap items-center justify-center gap-3 pt-1">
              <Link href="/login" className="button button-primary">
                {demoMode ? "Open demo" : "Sign in"}
              </Link>
              <a
                href="https://github.com/uxsh/meridian"
                target="_blank"
                rel="noreferrer"
                className="button button-outline"
              >
                Read the README
              </a>
            </div>
          </div>
        </section>
      </main>

      <footer
        className="relative z-10 mx-auto flex w-full max-w-5xl flex-col items-center justify-between gap-4 border-t px-6 py-7 sm:flex-row"
        style={{ borderColor: "var(--glass-border-subtle)" }}
      >
        <div className="flex items-center gap-2.5">
          <MeridianIcon size={22} />
          <span className="text-[13px] font-medium" style={{ color: "var(--muted)" }}>
            Meridian · MIT License
          </span>
        </div>

        <div className="ml-footer-theme ml-glass-pill flex items-center gap-2 px-1.5 py-1">
          <ThemeToggle />
          <span className="pr-2.5 text-[12px] font-medium" style={{ color: "var(--muted)" }}>
            Theme
          </span>
        </div>
      </footer>
    </div>
  );
}
