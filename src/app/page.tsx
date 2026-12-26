import Link from "next/link";
import { ThemeToggle } from "@/app/components/theme-toggle";

export default function Home() {
  return (
    <main className="landing">
      <header className="landing-top glass-header">
        <Link className="wordmark" href="/">
          <span className="wordmark-mark">M</span>
          Meridian
        </Link>
        <nav className="landing-nav" aria-label="Main navigation">
          <a className="landing-nav-link" href="#platform">Platform</a>
          <a className="landing-nav-link" href="#approach">Our approach</a>
          <ThemeToggle />
          <Link className="button button-outline" href="/login">
            Sign in <span aria-hidden="true">↗</span>
          </Link>
        </nav>
      </header>

      <section className="landing-hero" aria-labelledby="landing-title">
        <div className="landing-hero-copy">
          <p className="eyebrow">
            <span className="status-dot" /> TEAM OPERATIONS, MADE CLEAR
          </p>
          <h1 id="landing-title">
            Make the work
            <br />
            move <span>together.</span>
          </h1>
          <p className="landing-copy">
            Meridian brings plans, decisions, and delivery into one shared
            workspace—so everyone can see what matters and what needs attention.
          </p>
          <div className="landing-actions">
            <Link className="button button-primary" href="/login">
              Enter your workspace <span aria-hidden="true">→</span>
            </Link>
            <span className="landing-action-note">A clearer view of work, for the whole team.</span>
          </div>
        </div>
        <aside className="landing-hero-aside glass-card" aria-label="Meridian at a glance">
          <p className="landing-aside-label">A SHARED OPERATING PICTURE</p>
          <div className="landing-aside-item">
            <span>01</span>
            <div>
              <strong>Context, connected</strong>
              <p>Briefs and updates stay close to the work they inform.</p>
            </div>
          </div>
          <div className="landing-aside-item">
            <span>02</span>
            <div>
              <strong>AI, accountable</strong>
              <p>People review and approve every suggested change.</p>
            </div>
          </div>
          <div className="landing-aside-item">
            <span>03</span>
            <div>
              <strong>Progress, visible</strong>
              <p>Dependencies, ownership, and risk are easy to follow.</p>
            </div>
          </div>
        </aside>
      </section>

      <section className="landing-platform" id="platform" aria-labelledby="platform-title">
        <div className="landing-section-heading">
          <p className="eyebrow">ONE WORKSPACE, MORE CONTEXT</p>
          <h2 id="platform-title">From the first brief to the final handoff.</h2>
          <p>
            Keep the signals that shape a project connected to the decisions
            and tasks that move it forward.
          </p>
        </div>
        <div className="landing-feature-grid">
          <article className="landing-feature glass-card">
            <span className="landing-feature-number">01 / CONTEXT</span>
            <h3>Start with the full picture.</h3>
            <p>
              Bring launch briefs, meeting notes, and status updates into a
              shared record your team can search and cite.
            </p>
          </article>
          <article className="landing-feature glass-card">
            <span className="landing-feature-number">02 / DECISIONS</span>
            <h3>Keep people in control.</h3>
            <p>
              AI suggestions arrive with their rationale and sources. A person
              reviews each proposal before it changes the work.
            </p>
          </article>
          <article className="landing-feature glass-card">
            <span className="landing-feature-number">03 / DELIVERY</span>
            <h3>Make dependencies clear.</h3>
            <p>
              See how tasks connect, who owns the next step, and where a delay
              could affect the wider plan.
            </p>
          </article>
        </div>
      </section>

      <section className="landing-approach" id="approach" aria-labelledby="approach-title">
        <div className="landing-approach-copy">
          <p className="eyebrow">HUMAN-LED BY DESIGN</p>
          <h2 id="approach-title">Useful AI. Clear ownership. A record you can trust.</h2>
          <p>
            Meridian keeps suggestions separate from decisions. Your team
            chooses what to accept, what to edit, and what to leave behind.
          </p>
        </div>
        <ul className="landing-commitments">
          <li><span aria-hidden="true">01</span><p>Every proposal includes its reasoning and supporting sources.</p></li>
          <li><span aria-hidden="true">02</span><p>Workspace owners approve changes before they are applied.</p></li>
          <li><span aria-hidden="true">03</span><p>Important decisions remain visible in an append-only audit log.</p></li>
        </ul>
      </section>

      <section className="landing-cta glass-card" aria-labelledby="landing-cta-title">
        <div>
          <p className="eyebrow">A BETTER WAY TO MOVE FORWARD</p>
          <h2 id="landing-cta-title">Bring your team into focus.</h2>
        </div>
        <Link className="button button-primary" href="/login">
          Enter your workspace <span aria-hidden="true">→</span>
        </Link>
      </section>

      <footer className="landing-footer">
        <span>MERIDIAN / TEAM OPERATIONS</span>
        <span>Shared context. Clear decisions. Visible progress.</span>
      </footer>
    </main>
  );
}
