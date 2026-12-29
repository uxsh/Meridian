import Link from "next/link";
import { LandingShowcase } from "@/app/components/landing-showcase";
import { MeridianIcon } from "@/app/components/meridian-icon";
import { ThemeToggle } from "@/app/components/theme-toggle";
import { WaveBackdrop } from "@/app/components/wave-backdrop";
import { isDemoMode } from "@/lib/demo-mode";

const features = [
  {
    index: "01",
    title: "Channels and threads",
    body: "Live team chat via WebSocket gateway or SSE fallback with threaded replies and full Postgres history.",
  },
  {
    index: "02",
    title: "DAG task board",
    body: "Track planned, active, blocked, and done work. Dependency links reject cycles and highlight downstream risk.",
  },
  {
    index: "03",
    title: "Multi-step Inbox diffs",
    body: "AI drafts land in Inbox as inspectable single or multi-step diffs. Nothing mutates state until human approval.",
  },
  {
    index: "04",
    title: "CRDT Doc Studio & RAG",
    body: "Co-edit docs in real time with Yjs snapshots and hybrid pgvector + lexical search with section citations.",
  },
  {
    index: "05",
    title: "Encrypted BYOK & OIDC",
    body: "Connect Gemini, OpenAI, Anthropic, or Ollama with AES-256-GCM key storage, TOTP 2FA, OIDC SSO, and SCIM.",
  },
  {
    index: "06",
    title: "Verified media & audit",
    body: "Presigned S3/R2 uploads, SHA-256 deduplication, scan status gates, and an append-only workspace audit log.",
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
        <section className="mx-auto flex max-w-5xl flex-col items-center px-6 pt-14 pb-12 sm:pt-20 sm:pb-14">
          <article className="wave-glass-card relative flex w-full max-w-[740px] flex-col gap-8 p-8 sm:p-11">
            <div className="flex items-center justify-between gap-4 text-[12px] font-semibold tracking-[0.06em] uppercase" style={{ color: "var(--muted)" }}>
              <span>Meridian · Open Source</span>
              <span>Self-hosted collaborative workspace</span>
            </div>

            <div className="flex flex-col gap-4">
              <h1
                className="text-balance text-[36px] font-bold leading-[1.05] tracking-[-0.04em] sm:text-[54px]"
                style={{ color: "var(--ink)" }}
              >
                Channels, CRDT docs, and reviewed AI diffs in one place.
              </h1>
              <p
                className="max-w-xl text-pretty text-[15.5px] leading-[1.6] sm:text-[17px]"
                style={{ color: "var(--landing-copy)" }}
              >
                A self-hosted workspace combining real-time team chat, collaborative documents, hybrid search citations, and a human-in-the-loop Inbox before any task or doc changes.
              </p>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-4 pt-1">
              <div className="flex flex-wrap items-center gap-3">
                <Link href="/login" className="button button-primary">
                  {demoMode ? "Try live sandbox" : "Sign in"}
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
            <p className="mt-4 text-center text-[12.5px]" style={{ color: "var(--muted)" }}>
              Running in sandbox mode: sample data resets in memory and API keys are never persisted.
            </p>
          )}
        </section>

        <LandingShowcase demoMode={demoMode} />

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
