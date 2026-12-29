"use client";

import Image from "next/image";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { MeridianIcon } from "@/app/components/meridian-icon";
import { ThemeToggle } from "@/app/components/theme-toggle";

type ChapterId = "talk" | "write" | "find" | "decide";

type ChapterMeta = {
  id: ChapterId;
  num: string;
  title: string;
  copy: string;
  hint: string;
};

const CHAPTERS: ChapterMeta[] = [
  {
    id: "talk",
    num: "01",
    title: "Talk it through.",
    copy: "Keep team conversations, quiet side notes, and quick replies together in rooms built for reading.",
    hint: "Try clicking Draft a plan on Maya’s note.",
  },
  {
    id: "write",
    num: "02",
    title: "Write together.",
    copy: "Draft shared notes side by side. Save a named version anytime you want a calm place to return to.",
    hint: "Edit the note directly, then save a version.",
  },
  {
    id: "find",
    num: "03",
    title: "Find what matters.",
    copy: "Search across messages and notes in one line. Private rooms stay visible only to the people inside them.",
    hint: "Try searching “launch”, “pricing”, or “friday”.",
  },
  {
    id: "decide",
    num: "04",
    title: "You decide.",
    copy: "Every suggested change arrives in your Inbox as a clear before and after. Nothing updates until you approve.",
    hint: "Approve or skip the draft below.",
  },
];

type SearchEntry = {
  id: string;
  kind: "Note" | "Chat";
  title: string;
  place: string;
  excerpt: string;
  keywords: string;
  privateOnly?: boolean;
};

const SAMPLE_ENTRIES: SearchEntry[] = [
  {
    id: "s1",
    kind: "Note",
    title: "Autumn Launch Plan",
    place: "Shared notes · Rollout",
    excerpt: "Move public release to Friday morning so everyone can rest on Thursday night.",
    keywords: "launch autumn release friday morning rollout plan schedule",
  },
  {
    id: "s2",
    kind: "Chat",
    title: "Maya Lin",
    place: "#launch · Today, 9:42",
    excerpt: "If we finish the welcome page copy today, Friday morning feels steady and unhurried.",
    keywords: "launch friday copy welcome page maya steady",
  },
  {
    id: "s3",
    kind: "Note",
    title: "Pricing Review",
    place: "Shared notes · Billing",
    excerpt: "Keep the starter plan free for small teams up to five people, forever.",
    keywords: "pricing billing free small teams starter five people",
  },
  {
    id: "s4",
    kind: "Chat",
    title: "Daniel Ortiz",
    place: "#design · Yesterday",
    excerpt: "Light mode feels calmer in the morning. Let’s keep dark mode quiet and warm at night.",
    keywords: "design light dark mode morning night calm daniel",
  },
  {
    id: "s5",
    kind: "Chat",
    title: "Leadership Check-in",
    place: "Private room",
    excerpt: "Visible only to invited members.",
    keywords: "leadership private salary budget launch pricing",
    privateOnly: true,
  },
];

const INITIAL_DOC = `Autumn Launch Plan

Release moves to Friday at 9:00 so the team has a calm Thursday afternoon to double-check copy and onboarding.

Open items
- Confirm the welcome message tone
- Share the final checklist with support`;

const QUICK_PROMPTS = ["launch", "pricing", "design", "friday"];

function prefersReducedMotion(): boolean {
  if (typeof window === "undefined" || !window.matchMedia) return false;
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

export function LandingExperience({ demoMode }: { demoMode: boolean }) {
  // Interactive living-workspace state
  const [heroTab, setHeroTab] = useState<"chat" | "doc" | "inbox">("chat");
  const [activeChapter, setActiveChapter] = useState<ChapterId>("talk");
  const [draftedFromChat, setDraftedFromChat] = useState(false);

  // Live editable doc in Chapter 02
  const [docText, setDocText] = useState(INITIAL_DOC);
  const [versions, setVersions] = useState<Array<{ id: string; label: string; time: string }>>([
    { id: "v1", label: "First outline", time: "9:15 AM" },
    { id: "v2", label: "Added Thursday buffer", time: "9:38 AM" },
  ]);
  const [versionNotice, setVersionNotice] = useState<string | null>(null);

  // Live search in Chapter 03
  const [searchQuery, setSearchQuery] = useState("launch");

  // Live approval decision in Chapter 04
  const [planState, setPlanState] = useState<"pending" | "approved" | "skipped">("pending");
  const [taskCount, setTaskCount] = useState(6);

  // Self-host drawer & copy feedback
  const [selfHostOpen, setSelfHostOpen] = useState(false);
  const [copiedCmd, setCopiedCmd] = useState(false);

  // Studio image fallback
  const [studioFailed, setStudioFailed] = useState(false);

  // Scroll choreography refs (direct DOM writes inside rAF — zero React re-renders per scroll frame)
  const progressBarRef = useRef<HTMLDivElement | null>(null);
  const heroStageRef = useRef<HTMLDivElement | null>(null);
  const storyRailRef = useRef<HTMLDivElement | null>(null);
  const chapterProgressRef = useRef<HTMLDivElement | null>(null);
  const studioFrameRef = useRef<HTMLDivElement | null>(null);
  const studioImgRef = useRef<HTMLDivElement | null>(null);
  const chapterRefs = useRef<Record<ChapterId, HTMLDivElement | null>>({
    talk: null,
    write: null,
    find: null,
    decide: null,
  });
  const activeChapterRef = useRef<ChapterId>("talk");
  const manualLockUntilRef = useRef<number>(0);
  const swipeStartRef = useRef<{ x: number; y: number } | null>(null);
  const [revealed, setRevealed] = useState<Record<string, boolean>>({});
  const revealRefs = useRef<Record<string, HTMLElement | null>>({});

  useEffect(() => {
    activeChapterRef.current = activeChapter;
  }, [activeChapter]);

  // Track active theme label locally when user clicks our inline narrative theme switch
  const [isDark, setIsDark] = useState(false);

  useEffect(() => {
    const read = () => document.documentElement.classList.contains("dark");
    const syncColorMeta = (dark: boolean) => {
      const color = dark ? "#07090F" : "#FBFBFD";
      document.querySelectorAll('meta[name="theme-color"]').forEach((meta) => {
        meta.setAttribute("content", color);
      });
    };
    const initial = read();
    syncColorMeta(initial);
    const frame = requestAnimationFrame(() => setIsDark(initial));
    const observer = new MutationObserver(() => {
      const dark = read();
      setIsDark(dark);
      syncColorMeta(dark);
    });
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["class"],
    });
    const mq = window.matchMedia?.("(prefers-color-scheme: dark)");
    const onSystemChange = (event: MediaQueryListEvent) => {
      try {
        const stored = window.localStorage.getItem("meridian-theme");
        if (stored === "dark" || stored === "light") return;
      } catch {
        // Ignore storage read errors and follow system.
      }
      document.documentElement.classList.toggle("dark", event.matches);
      document.documentElement.style.colorScheme = event.matches ? "dark" : "light";
      syncColorMeta(event.matches);
    };
    mq?.addEventListener("change", onSystemChange);
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
      mq?.removeEventListener("change", onSystemChange);
    };
  }, []);

  // Scroll-linked compositor transforms (progress bar, hero stage lift, story rail, studio aperture)
  useEffect(() => {
    let rafId = 0;
    const reduce = prefersReducedMotion();

    const update = () => {
      rafId = 0;
      const scrollY = window.scrollY;
      const docHeight = Math.max(
        1,
        document.documentElement.scrollHeight - window.innerHeight,
      );
      const pageProgress = clamp(scrollY / docHeight, 0, 1);

      if (progressBarRef.current) {
        progressBarRef.current.style.transform = `scaleX(${pageProgress})`;
      }

      if (reduce) {
        if (heroStageRef.current) heroStageRef.current.style.transform = "none";
        if (studioImgRef.current) studioImgRef.current.style.transform = "none";
        if (chapterProgressRef.current) chapterProgressRef.current.style.transform = "scaleY(1)";
        return;
      }

      // 1. Hero workspace settles from gentle perspective tilt into crisp plane as you scroll in
      if (heroStageRef.current) {
        const t = clamp(scrollY / 420, 0, 1);
        const scale = 0.96 + 0.04 * t;
        const y = 18 * (1 - t);
        heroStageRef.current.style.transform = `translate3d(0, ${y.toFixed(1)}px, 0) scale(${scale.toFixed(4)})`;
      }

      // 2. Story rail progress hairline + deterministic active chapter sync on desktop
      if (storyRailRef.current && chapterProgressRef.current) {
        const firstNode = chapterRefs.current[CHAPTERS[0].id];
        const lastNode = chapterRefs.current[CHAPTERS[CHAPTERS.length - 1].id];
        const vh = window.innerHeight || 800;
        const readingLine = vh * 0.44;

        if (firstNode && lastNode) {
          const firstRect = firstNode.getBoundingClientRect();
          const lastRect = lastNode.getBoundingClientRect();
          const firstCenter = firstRect.top + firstRect.height * 0.5;
          const lastCenter = lastRect.top + lastRect.height * 0.5;
          const span = Math.max(1, lastCenter - firstCenter);
          const progress = clamp((readingLine - firstCenter) / span, 0, 1);
          chapterProgressRef.current.style.transform = `scaleY(${progress.toFixed(4)})`;

          if (window.innerWidth > 900 && Date.now() >= manualLockUntilRef.current) {
            let bestId: ChapterId = activeChapterRef.current;
            let bestDist = Number.POSITIVE_INFINITY;
            for (const ch of CHAPTERS) {
              const node = chapterRefs.current[ch.id];
              if (!node) continue;
              const r = node.getBoundingClientRect();
              const center = r.top + r.height * 0.5;
              const dist = Math.abs(center - readingLine);
              if (dist < bestDist) {
                bestDist = dist;
                bestId = ch.id;
              }
            }
            if (bestId !== activeChapterRef.current) {
              activeChapterRef.current = bestId;
              setActiveChapter(bestId);
            }
          }
        } else {
          const rect = storyRailRef.current.getBoundingClientRect();
          const total = Math.max(1, rect.height - vh * 0.55);
          const entered = clamp((vh * 0.35 - rect.top) / total, 0, 1);
          chapterProgressRef.current.style.transform = `scaleY(${entered.toFixed(4)})`;
        }
      }

      // 3. Morning Studio editorial frame breathes slightly with scroll depth
      if (studioFrameRef.current && studioImgRef.current) {
        const rect = studioFrameRef.current.getBoundingClientRect();
        const vh = window.innerHeight || 800;
        const ratio = clamp((vh - rect.top) / (vh + rect.height), 0, 1);
        const scale = 1.07 - 0.07 * ratio;
        const y = (ratio - 0.5) * -28;
        studioImgRef.current.style.transform = `translate3d(0, ${y.toFixed(1)}px, 0) scale(${scale.toFixed(4)})`;
      }
    };

    const onScroll = () => {
      if (!rafId) rafId = window.requestAnimationFrame(update);
    };
    const onScrollEnd = () => {
      manualLockUntilRef.current = 0;
    };

    update();
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onScroll, { passive: true });
    window.addEventListener("scrollend", onScrollEnd, { passive: true });
    return () => {
      if (rafId) window.cancelAnimationFrame(rafId);
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", onScroll);
      window.removeEventListener("scrollend", onScrollEnd);
    };
  }, []);

  // Subtle one-shot scroll reveals for studio, principles, and closing sections
  useEffect(() => {
    if (prefersReducedMotion() || typeof IntersectionObserver === "undefined") {
      const frame = requestAnimationFrame(() =>
        setRevealed({ studio: true, principles: true, closing: true }),
      );
      return () => cancelAnimationFrame(frame);
    }

    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (!entry.isIntersecting) continue;
          const key = entry.target.getAttribute("data-reveal");
          if (key) {
            setRevealed((prev) => (prev[key] ? prev : { ...prev, [key]: true }));
            observer.unobserve(entry.target);
          }
        }
      },
      { threshold: 0.14, rootMargin: "0px 0px -8% 0px" },
    );

    for (const node of Object.values(revealRefs.current)) {
      if (node) observer.observe(node);
    }
    return () => observer.disconnect();
  }, []);

  const jumpToChapter = useCallback((id: ChapterId) => {
    activeChapterRef.current = id;
    setActiveChapter(id);
    if (typeof window === "undefined") return;
    if (window.innerWidth <= 900) return;

    const node = chapterRefs.current[id];
    if (node) {
      manualLockUntilRef.current = Date.now() + 800;
      const rect = node.getBoundingClientRect();
      const targetTop =
        window.scrollY + rect.top + rect.height * 0.5 - window.innerHeight * 0.44;
      window.scrollTo({
        top: Math.max(0, targetTop),
        behavior: prefersReducedMotion() ? "auto" : "smooth",
      });
    }
  }, []);

  const activeChapterIndex = useMemo(
    () => Math.max(0, CHAPTERS.findIndex((c) => c.id === activeChapter)),
    [activeChapter],
  );
  const currentChapter = CHAPTERS[activeChapterIndex] ?? CHAPTERS[0];

  const handleCanvasPointerDown = useCallback((e: React.PointerEvent<HTMLDivElement>) => {
    if (typeof window === "undefined" || window.innerWidth > 900) return;
    const tag = (e.target as HTMLElement | null)?.tagName;
    if (tag === "TEXTAREA" || tag === "INPUT" || tag === "BUTTON") return;
    swipeStartRef.current = { x: e.clientX, y: e.clientY };
  }, []);

  const handleCanvasPointerUp = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      const start = swipeStartRef.current;
      swipeStartRef.current = null;
      if (!start || typeof window === "undefined" || window.innerWidth > 900) return;
      const dx = e.clientX - start.x;
      const dy = e.clientY - start.y;
      if (Math.abs(dx) < 48 || Math.abs(dx) < Math.abs(dy) * 1.4) return;
      const nextIndex = dx < 0 ? activeChapterIndex + 1 : activeChapterIndex - 1;
      if (nextIndex >= 0 && nextIndex < CHAPTERS.length) {
        jumpToChapter(CHAPTERS[nextIndex].id);
      }
    },
    [activeChapterIndex, jumpToChapter],
  );

  const handleSaveVersion = useCallback(() => {
    const now = new Date();
    const time = now.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
    const nextNum = versions.length + 1;
    setVersions((prev) => [
      ...prev,
      { id: `v${nextNum}`, label: `Saved draft ${nextNum}`, time },
    ]);
    setVersionNotice(`Version ${nextNum} saved at ${time}.`);
    window.setTimeout(() => setVersionNotice(null), 2800);
  }, [versions.length]);

  const wordCount = useMemo(() => {
    const trimmed = docText.trim();
    return trimmed ? trimmed.split(/\s+/).length : 0;
  }, [docText]);

  const filteredEntries = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return SAMPLE_ENTRIES.slice(0, 4);
    return SAMPLE_ENTRIES.filter((entry) => {
      if (entry.privateOnly) return false;
      return (
        entry.title.toLowerCase().includes(q) ||
        entry.excerpt.toLowerCase().includes(q) ||
        entry.keywords.toLowerCase().includes(q) ||
        entry.place.toLowerCase().includes(q)
      );
    });
  }, [searchQuery]);

  const hiddenPrivateCount = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return 0;
    return SAMPLE_ENTRIES.filter((e) => e.privateOnly && e.keywords.includes(q)).length;
  }, [searchQuery]);

  const handleToggleTheme = useCallback(() => {
    const next = !document.documentElement.classList.contains("dark");
    document.documentElement.classList.toggle("dark", next);
    document.documentElement.style.colorScheme = next ? "dark" : "light";
    const color = next ? "#07090F" : "#FBFBFD";
    document.querySelectorAll('meta[name="theme-color"]').forEach((meta) => {
      meta.setAttribute("content", color);
    });
    try {
      window.localStorage.setItem("meridian-theme", next ? "dark" : "light");
    } catch {
      // Ignore storage failures in restricted contexts.
    }
  }, []);

  const handleCopyCommand = useCallback(async () => {
    const cmd = "cp .env.example .env && docker compose up -d";
    try {
      await navigator.clipboard.writeText(cmd);
    } catch {
      // Clipboard may be unavailable inside restricted iframes.
    }
    setCopiedCmd(true);
    window.setTimeout(() => setCopiedCmd(false), 2200);
  }, []);

  return (
    <div className="lp-page">
      {/* Zone 1 / 2 / 3 Top Bar Contract */}
      <header className="lp-nav">
        <div className="lp-nav-inner">
          <Link href="/" className="lp-brand">
            <MeridianIcon size={24} />
            <span>Meridian</span>
          </Link>

          <nav className="lp-nav-links" aria-label="Page sections">
            <a href="#flow">Flow</a>
            <a href="#try">Try it</a>
            <a href="#principles">Principles</a>
            <a href="#self-host">Self-host</a>
          </nav>

          <Link href="/login" className="lp-nav-cta">
            {demoMode ? "Open demo" : "Sign in"}
          </Link>
        </div>
        <div className="lp-progress-track" aria-hidden="true">
          <div ref={progressBarRef} className="lp-progress-fill" />
        </div>
      </header>

      <main className="lp-main">
        {/* 1. Quiet Opening Hero */}
        <section className="lp-hero" id="flow">
          <p className="lp-kicker">Open-source team workspace</p>
          <h1 className="lp-hero-title">Where a team thinks, together.</h1>
          <p className="lp-hero-copy">
            Chat, shared notes, and reviewed plans in one calm space. Nothing
            changes until you say yes.
          </p>

          <div className="lp-hero-actions">
            <Link href="/login" className="lp-btn-primary">
              {demoMode ? "Open live demo" : "Sign in"}
            </Link>
            <a href="#try" className="lp-link-quiet">
              Walk through how it feels ↓
            </a>
          </div>

          {/* Interactive Live Hero Stage */}
          <div className="lp-hero-stage-wrap">
            <div ref={heroStageRef} className="lp-hero-stage">
              <div className="lp-window-bar">
                <span className="lp-window-title">meridian · #launch</span>
                <div
                  className="lp-seg-control"
                  role="tablist"
                  aria-label="Preview workspace views"
                >
                  {(
                    [
                      { id: "chat", label: "Chat" },
                      { id: "doc", label: "Note" },
                      { id: "inbox", label: "Inbox" },
                    ] as const
                  ).map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      role="tab"
                      aria-selected={heroTab === item.id}
                      className={`lp-seg-btn${heroTab === item.id ? " active" : ""}`}
                      onClick={() => setHeroTab(item.id)}
                    >
                      {item.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="lp-hero-stage-body">
                {heroTab === "chat" && (
                  <div className="lp-hero-scene" key="hero-chat">
                    <div className="lp-msg">
                      <span className="lp-avatar">ML</span>
                      <div className="lp-msg-content">
                        <div className="lp-msg-meta">
                          <strong>Maya Lin</strong>
                          <span>9:42 AM</span>
                        </div>
                        <p>
                          If we move the launch to Friday morning, everyone gets a
                          quiet Thursday to check the welcome page and rest.
                        </p>
                      </div>
                    </div>
                    <div className="lp-msg">
                      <span className="lp-avatar lp-avatar-soft">DO</span>
                      <div className="lp-msg-content">
                        <div className="lp-msg-meta">
                          <strong>Daniel Ortiz</strong>
                          <span>9:44 AM</span>
                        </div>
                        <p>
                          Agreed. I drafted a small update to the launch note so we
                          don’t lose track of the checklist.
                        </p>
                      </div>
                    </div>
                  </div>
                )}

                {heroTab === "doc" && (
                  <div className="lp-hero-scene lp-hero-doc" key="hero-doc">
                    <div className="lp-scene-head">
                      <strong>Autumn Launch Plan</strong>
                      <span>Version 2 · Saved 9:38 AM</span>
                    </div>
                    <p>
                      Release moves to Friday at 9:00 so the team has a calm
                      Thursday afternoon to double-check copy and onboarding.
                    </p>
                    <p className="lp-muted-line">
                      Open items · Confirm welcome tone · Share checklist with support
                    </p>
                  </div>
                )}

                {heroTab === "inbox" && (
                  <div className="lp-hero-scene" key="hero-inbox">
                    <div className="lp-scene-head">
                      <strong>Update launch date to Friday</strong>
                      <span>Pending your review</span>
                    </div>
                    <div className="lp-diff-row">
                      <span className="lp-diff-before">Thursday, 4:00 PM</span>
                      <span className="lp-diff-arrow" aria-hidden="true">→</span>
                      <span className="lp-diff-after">Friday, 9:00 AM</span>
                    </div>
                    <p className="lp-muted-line">
                      Drawn from Maya Lin’s message in #launch · Nothing applies
                      until approved.
                    </p>
                  </div>
                )}
              </div>
            </div>
          </div>
        </section>

        {/* 2. Scroll-Driven 4-Chapter Interactive Walkthrough */}
        <section className="lp-story" id="try" ref={storyRailRef} aria-label="Interactive walkthrough">
          <div className="lp-story-grid">
            <div className="lp-story-chapters">
              <div className="lp-story-rail-track" aria-hidden="true">
                <div ref={chapterProgressRef} className="lp-story-rail-fill" />
              </div>

              {CHAPTERS.map((chapter) => {
                const isActive = activeChapter === chapter.id;
                return (
                  <div
                    key={chapter.id}
                    data-chapter={chapter.id}
                    ref={(node) => {
                      chapterRefs.current[chapter.id] = node;
                    }}
                    className={`lp-chapter${isActive ? " active" : ""}`}
                  >
                    <button
                      type="button"
                      className="lp-chapter-btn"
                      onClick={() => jumpToChapter(chapter.id)}
                    >
                      <span className="lp-chapter-num tabular">{chapter.num}</span>
                      <h2>{chapter.title}</h2>
                      <p>{chapter.copy}</p>
                      <span className="lp-chapter-hint">{chapter.hint}</span>
                    </button>
                  </div>
                );
              })}
            </div>

            {/* Sticky Interactive Live Canvas */}
            <div className="lp-story-stage-col">
              <div
                className="lp-story-canvas"
                onPointerDown={handleCanvasPointerDown}
                onPointerUp={handleCanvasPointerUp}
              >
                <div className="lp-canvas-top">
                  <span className="lp-canvas-label">
                    {activeChapter === "talk" && "#launch · Conversation"}
                    {activeChapter === "write" && "Shared note · Live"}
                    {activeChapter === "find" && "Workspace search"}
                    {activeChapter === "decide" && "Inbox · Plan review"}
                  </span>
                  <div className="lp-canvas-dots" aria-label="Jump between steps">
                    {CHAPTERS.map((ch) => (
                      <button
                        key={ch.id}
                        type="button"
                        className={`lp-step-btn${activeChapter === ch.id ? " active" : ""}`}
                        onClick={() => jumpToChapter(ch.id)}
                        aria-current={activeChapter === ch.id ? "step" : undefined}
                        aria-label={`Step ${ch.num}: ${ch.title}`}
                      >
                        {ch.num}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Mobile active chapter header — keeps title, copy, and live demo together on one screen */}
                <div className="lp-mobile-chapter-head" key={`mhead-${currentChapter.id}`}>
                  <div className="lp-mobile-chapter-progress" aria-hidden="true">
                    <div
                      className="lp-mobile-chapter-progress-fill"
                      style={{ transform: `scaleX(${(activeChapterIndex + 1) / CHAPTERS.length})` }}
                    />
                  </div>
                  <span className="lp-chapter-num tabular">{currentChapter.num}</span>
                  <h2>{currentChapter.title}</h2>
                  <p>{currentChapter.copy}</p>
                  <span className="lp-chapter-hint">{currentChapter.hint}</span>
                </div>

                <div className="lp-canvas-body">
                  {/* Chapter 01 — Interactive Chat -> Draft a Plan */}
                  {activeChapter === "talk" && (
                    <div className="lp-scene" key="scene-talk">
                      <div className="lp-msg">
                        <span className="lp-avatar">ML</span>
                        <div className="lp-msg-content">
                          <div className="lp-msg-meta">
                            <strong>Maya Lin</strong>
                            <span>Today, 9:42 AM</span>
                          </div>
                          <p>
                            Can we shift launch day from Thursday afternoon to
                            Friday morning? That gives everyone space to breathe.
                          </p>
                          <div className="lp-inline-actions">
                            {!draftedFromChat ? (
                              <button
                                type="button"
                                className="lp-action-btn"
                                onClick={() => setDraftedFromChat(true)}
                              >
                                Draft a plan
                              </button>
                            ) : (
                              <>
                                <span className="lp-quiet-confirm">
                                  Draft ready in Inbox
                                </span>
                                <button
                                  type="button"
                                  className="lp-link-quiet"
                                  onClick={() => jumpToChapter("decide")}
                                >
                                  Review it →
                                </button>
                              </>
                            )}
                          </div>
                        </div>
                      </div>

                      <div className="lp-msg lp-msg-reply">
                        <span className="lp-avatar lp-avatar-soft">DO</span>
                        <div className="lp-msg-content">
                          <div className="lp-msg-meta">
                            <strong>Daniel Ortiz</strong>
                            <span>Reply · 9:45 AM</span>
                          </div>
                          <p>
                            Yes — once approved, it’ll update the Launch Plan and
                            notify support together.
                          </p>
                        </div>
                      </div>
                    </div>
                  )}

                  {/* Chapter 02 — Interactive Live Editable Note */}
                  {activeChapter === "write" && (
                    <div className="lp-scene" key="scene-write">
                      <div className="lp-editor-toolbar">
                        <span className="tabular">
                          {wordCount} {wordCount === 1 ? "word" : "words"} ·{" "}
                          {versions.length} versions
                        </span>
                        <button
                          type="button"
                          className="lp-action-btn"
                          onClick={handleSaveVersion}
                        >
                          Save version
                        </button>
                      </div>
                      <textarea
                        className="lp-live-textarea"
                        value={docText}
                        onChange={(e) => setDocText(e.currentTarget.value)}
                        rows={7}
                        aria-label="Try editing a shared launch note"
                      />
                      <div className="lp-version-list">
                        <span className="lp-version-notice" role="status">
                          {versionNotice ?? `Latest: ${versions[versions.length - 1]?.label}`}
                        </span>
                        <div className="lp-version-items">
                          {versions
                            .slice(-3)
                            .reverse()
                            .map((ver) => (
                              <div key={ver.id} className="lp-version-row">
                                <span>{ver.label}</span>
                                <span className="tabular">{ver.time}</span>
                              </div>
                            ))}
                        </div>
                      </div>
                    </div>
                  )}

                  {/* Chapter 03 — Live Interactive Search */}
                  {activeChapter === "find" && (
                    <div className="lp-scene" key="scene-find">
                      <input
                        type="search"
                        className="lp-search-box"
                        value={searchQuery}
                        onChange={(e) => setSearchQuery(e.currentTarget.value)}
                        placeholder="Search notes and messages…"
                        aria-label="Search sample workspace"
                      />
                      <div className="lp-quick-row">
                        {QUICK_PROMPTS.map((word) => (
                          <button
                            key={word}
                            type="button"
                            className={`lp-quick-word${searchQuery.trim().toLowerCase() === word ? " active" : ""}`}
                            onClick={() => setSearchQuery(word)}
                          >
                            {word}
                          </button>
                        ))}
                      </div>
                      <div className="lp-search-results">
                        {filteredEntries.length === 0 ? (
                          <p className="lp-empty-search">
                            No shared matches for “{searchQuery.trim()}”.
                          </p>
                        ) : (
                          filteredEntries.map((hit) => (
                            <div key={hit.id} className="lp-search-row">
                              <div className="lp-search-row-top">
                                <strong>{hit.title}</strong>
                                <span>{hit.kind}</span>
                              </div>
                              <p>{hit.excerpt}</p>
                              <span className="lp-search-place">{hit.place}</span>
                            </div>
                          ))
                        )}
                        {hiddenPrivateCount > 0 && (
                          <p className="lp-privacy-note">
                            {hiddenPrivateCount} private room match stays hidden
                            unless you’re invited.
                          </p>
                        )}
                      </div>
                    </div>
                  )}

                  {/* Chapter 04 — Live Approve / Skip Decision */}
                  {activeChapter === "decide" && (
                    <div className="lp-scene" key="scene-decide">
                      <div className="lp-plan-head">
                        <div>
                          <strong>Shift launch day to Friday</strong>
                          <span>From #launch · Ready for your review</span>
                        </div>
                        <span className="lp-task-counter tabular">
                          {taskCount} open tasks
                        </span>
                      </div>

                      <div className="lp-diff-card">
                        <div className="lp-diff-line">
                          <span className="lp-diff-label">Date</span>
                          <span className="lp-diff-before">Thursday, 4:00 PM</span>
                          <span aria-hidden="true">→</span>
                          <span className="lp-diff-after">Friday, 9:00 AM</span>
                        </div>
                        <div className="lp-diff-line">
                          <span className="lp-diff-label">Follow-up</span>
                          <span>Add “Share final checklist with support”</span>
                        </div>
                      </div>

                      {planState === "pending" ? (
                        <div className="lp-decision-actions">
                          <button
                            type="button"
                            className="lp-btn-primary"
                            onClick={() => {
                              setPlanState("approved");
                              setTaskCount((c) => c + 1);
                            }}
                          >
                            Approve change
                          </button>
                          <button
                            type="button"
                            className="lp-btn-ghost"
                            onClick={() => setPlanState("skipped")}
                          >
                            Skip for now
                          </button>
                        </div>
                      ) : (
                        <div className="lp-decision-done" role="status">
                          <p>
                            {planState === "approved"
                              ? "Approved. Launch note updated and 1 task added to your board."
                              : "Skipped. Nothing in your workspace changed."}
                          </p>
                          <button
                            type="button"
                            className="lp-link-quiet"
                            onClick={() => {
                              if (planState === "approved") setTaskCount((c) => Math.max(1, c - 1));
                              setPlanState("pending");
                            }}
                          >
                            Try again
                          </button>
                        </div>
                      )}
                    </div>
                  )}
                </div>

                {/* Mobile step switcher footer */}
                <div className="lp-mobile-step-nav" aria-label="Walkthrough step controls">
                  <button
                    type="button"
                    className="lp-mobile-nav-btn"
                    disabled={activeChapterIndex === 0}
                    onClick={() => {
                      const prev = CHAPTERS[activeChapterIndex - 1];
                      if (prev) jumpToChapter(prev.id);
                    }}
                  >
                    ← Back
                  </button>
                  <span className="lp-mobile-step-count tabular">
                    {currentChapter.num} / 0{CHAPTERS.length}
                  </span>
                  <button
                    type="button"
                    className="lp-mobile-nav-btn primary"
                    disabled={activeChapterIndex === CHAPTERS.length - 1}
                    onClick={() => {
                      const next = CHAPTERS[activeChapterIndex + 1];
                      if (next) jumpToChapter(next.id);
                    }}
                  >
                    Next →
                  </button>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* 3. Soulful Editorial Moment — Morning Studio + Light / Dark Narrative */}
        <section
          className={`lp-studio-section lp-reveal${revealed.studio ? " is-visible" : ""}`}
          data-reveal="studio"
          ref={(el) => {
            revealRefs.current.studio = el;
          }}
          aria-label="Calm design"
        >
          <div ref={studioFrameRef} className="lp-studio-frame">
            <div ref={studioImgRef} className="lp-studio-img-wrap">
              {!studioFailed ? (
                <Image
                  src="/images/meridian-studio.jpg"
                  alt="Sunlit wooden studio desk beside a tall window with a soft linen curtain"
                  fill
                  sizes="(max-width: 1120px) 100vw, 1080px"
                  className="lp-studio-img"
                  onError={() => setStudioFailed(true)}
                />
              ) : (
                <div className="lp-studio-fallback" aria-hidden="true" />
              )}
            </div>
            <div className="lp-studio-scrim" aria-hidden="true" />
            <div className="lp-studio-overlay">
              <h2>Bright for deep focus. Quiet after dark.</h2>
              <p>
                Built to step out of the way so your team can think clearly at
                nine in the morning or ten at night.
              </p>
              <button
                type="button"
                className="lp-studio-toggle"
                onClick={handleToggleTheme}
              >
                {isDark ? "Switch to light mode" : "Switch to dark mode"}
              </button>
            </div>
          </div>
        </section>

        {/* 4. Three Quiet Truths — Hairlines & Whitespace */}
        <section
          className={`lp-principles lp-reveal${revealed.principles ? " is-visible" : ""}`}
          id="principles"
          data-reveal="principles"
          ref={(el) => {
            revealRefs.current.principles = el;
          }}
        >
          <h2 className="lp-section-title">Designed to be trusted.</h2>
          <div className="lp-principles-list">
            <div className="lp-principle-row">
              <h3>Private stays private.</h3>
              <p>
                Direct messages and closed rooms only appear for the people
                inside them — in chat, in search, and in every drafted plan.
              </p>
            </div>
            <div className="lp-principle-row">
              <h3>Every change leaves a trail.</h3>
              <p>
                When a task moves or a note updates, you can see who approved
                it, when it happened, and exactly what changed.
              </p>
            </div>
            <div className="lp-principle-row">
              <h3>Yours to keep.</h3>
              <p>
                Open source software you can run on your own servers, connect to
                your own accounts, and shape to fit your team.
              </p>
            </div>
          </div>
        </section>

        {/* 5. Calm Closing & Optional Self-Host Drawer */}
        <section
          className={`lp-closing lp-reveal${revealed.closing ? " is-visible" : ""}`}
          id="self-host"
          data-reveal="closing"
          ref={(el) => {
            revealRefs.current.closing = el;
          }}
        >
          <h2>Ready when your team is.</h2>
          <p>
            Explore a live workspace in seconds, or run a copy for your own
            team.
          </p>
          <div className="lp-hero-actions">
            <Link href="/login" className="lp-btn-primary">
              {demoMode ? "Open live demo" : "Sign in"}
            </Link>
            <button
              type="button"
              className="lp-link-quiet"
              aria-expanded={selfHostOpen}
              onClick={() => setSelfHostOpen((prev) => !prev)}
            >
              {selfHostOpen ? "Hide setup" : "Run it yourself"}
            </button>
          </div>

          {selfHostOpen && (
            <div className="lp-selfhost-panel">
              <div className="lp-selfhost-top">
                <span>Start locally in two steps</span>
                <button
                  type="button"
                  className="lp-copy-btn"
                  onClick={handleCopyCommand}
                >
                  {copiedCmd ? "Copied" : "Copy command"}
                </button>
              </div>
              <code>cp .env.example .env &amp;&amp; docker compose up -d</code>
              <a
                href="https://github.com/uxsh/meridian"
                target="_blank"
                rel="noreferrer"
                className="lp-link-quiet"
              >
                Read the setup guide on GitHub →
              </a>
            </div>
          )}
        </section>
      </main>

      <footer className="lp-footer">
        <div className="lp-footer-left">
          <MeridianIcon size={20} />
          <span>Meridian</span>
          <span aria-hidden="true">·</span>
          <span>Open source</span>
        </div>

        <div className="lp-footer-right">
          <a
            href="https://github.com/uxsh/meridian"
            target="_blank"
            rel="noreferrer"
          >
            GitHub
          </a>
          <Link href="/login">{demoMode ? "Demo" : "Sign in"}</Link>
          <ThemeToggle />
        </div>
      </footer>
    </div>
  );
}
