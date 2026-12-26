"use client";

import { useState, type PointerEvent } from "react";
import Link from "next/link";
import { MeridianIcon } from "@/app/components/meridian-icon";
import { ThemeToggle } from "@/app/components/theme-toggle";

type ProposalState = "PENDING" | "APPROVED" | "REJECTED";

function handleGlassPointerMove(event: PointerEvent<HTMLElement>) {
  const el = event.currentTarget;
  const rect = el.getBoundingClientRect();
  if (rect.width === 0 || rect.height === 0) return;
  const x = ((event.clientX - rect.left) / rect.width) * 100;
  const y = ((event.clientY - rect.top) / rect.height) * 100;
  el.style.setProperty("--mx", `${x.toFixed(1)}%`);
  el.style.setProperty("--my", `${y.toFixed(1)}%`);
}

export default function Home() {
  const [proposalState, setProposalState] = useState<ProposalState>("PENDING");

  const isApproved = proposalState === "APPROVED";
  const isRejected = proposalState === "REJECTED";
  const statusLabel =
    proposalState === "APPROVED"
      ? "Agent Proposal: CREATE_TASK · APPROVED"
      : proposalState === "REJECTED"
        ? "Agent Proposal: CREATE_TASK · REJECTED"
        : "Agent Proposal: CREATE_TASK · PENDING";

  return (
    <div className="ml-shell">
      {/* 1. Floating Glass Pill Header */}
      <div className="sticky top-4 z-40 px-4 pt-4">
        <header className="ml-glass-pill mx-auto flex max-w-4xl items-center justify-between gap-4 rounded-full px-4 py-2">
          <Link href="/" className="flex shrink-0 items-center gap-2">
            <MeridianIcon size={28} />
            <span
              className="text-[15px] font-semibold tracking-tight"
              style={{ color: "var(--ink)", fontFamily: "var(--font-headline)" }}
            >
              Meridian
            </span>
          </Link>

          <nav aria-label="Primary" className="hidden items-center gap-6 md:flex">
            <a
              href="https://github.com/uxsh/meridian"
              className="text-[13px] font-medium transition-opacity hover:opacity-80"
              style={{ color: "var(--muted)", fontFamily: "var(--font-headline)" }}
            >
              Architecture
            </a>
            <a
              href="https://github.com/uxsh/meridian"
              className="text-[13px] font-medium transition-opacity hover:opacity-80"
              style={{ color: "var(--muted)", fontFamily: "var(--font-headline)" }}
            >
              Security
            </a>
            <a
              href="https://github.com/uxsh/meridian"
              className="text-[13px] font-medium transition-opacity hover:opacity-80"
              style={{ color: "var(--muted)", fontFamily: "var(--font-headline)" }}
            >
              Changelog
            </a>
          </nav>

          <div className="flex shrink-0 items-center gap-3">
            <Link
              href="/login"
              className="px-2 py-1 text-[13px] font-medium transition-opacity hover:opacity-80"
              style={{ color: "var(--muted)", fontFamily: "var(--font-headline)" }}
            >
              Sign in
            </Link>
            <Link
              href="/login"
              className="ml-btn-primary inline-flex items-center justify-center rounded-full px-4 py-1.5 text-[13px] font-semibold"
              style={{ fontFamily: "var(--font-headline)" }}
            >
              Launch Workspace
            </Link>
          </div>
        </header>
      </div>

      <main className="w-full flex-1">
        {/* 2. Full-Screen Editorial Hero + Seamless Product Stage */}
        <div className="relative -mt-[72px] w-full overflow-hidden">
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 bg-cover bg-top bg-no-repeat"
            style={{
              backgroundImage: "url('/hero-bg.jpg')",
              WebkitMaskImage:
                "linear-gradient(180deg, rgba(0,0,0,0.92) 0%, rgba(0,0,0,0.72) 48%, rgba(0,0,0,0.28) 78%, rgba(0,0,0,0) 100%)",
              maskImage:
                "linear-gradient(180deg, rgba(0,0,0,0.92) 0%, rgba(0,0,0,0.72) 48%, rgba(0,0,0,0.28) 78%, rgba(0,0,0,0) 100%)",
            }}
          />
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0"
            style={{
              background:
                "linear-gradient(180deg, color-mix(in srgb, var(--paper) 48%, transparent) 0%, color-mix(in srgb, var(--paper) 34%, transparent) 42%, color-mix(in srgb, var(--paper) 58%, transparent) 78%, transparent 100%)",
            }}
          />

          <section className="relative z-10 flex min-h-[100svh] w-full flex-col items-center justify-center px-6 pt-28 pb-16">
            <div className="mx-auto flex max-w-4xl flex-col items-center text-center">
              <div className="ml-reveal flex max-w-2xl flex-col items-center gap-4">
                <h1
                  className="text-balance text-[34px] font-semibold leading-[1.12] tracking-[-0.025em] sm:text-[52px]"
                  style={{ color: "var(--ink)", fontFamily: "var(--font-headline)" }}
                >
                  Open-Source, Multi-Tenant AI Workspace for Teams
                </h1>
                <p
                  className="max-w-xl text-pretty text-[15px] leading-[1.55] sm:text-[17px]"
                  style={{ color: "var(--landing-copy)" }}
                >
                  Made with ❤️ by Shubham
                </p>
                <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
                  <Link
                    href="/login"
                    className="ml-btn-primary inline-flex items-center justify-center rounded-full px-6 py-2.5 text-[13px] font-semibold"
                    style={{ fontFamily: "var(--font-headline)" }}
                  >
                    Open Workspace
                  </Link>
                  <a
                    href="https://github.com/uxsh/meridian"
                    target="_blank"
                    rel="noreferrer"
                    className="ml-glass-pill ml-press inline-flex items-center justify-center rounded-full px-6 py-2.5 text-[13px] font-semibold hover:opacity-85"
                    style={{ color: "var(--ink)", fontFamily: "var(--font-headline)" }}
                  >
                    View on GitHub
                  </a>
                </div>
              </div>
            </div>
          </section>

          {/* Hero Visual: 3-Pane Workspace Preview */}
          <section className="relative z-10 -mt-12 w-full pb-20 pt-2">
          <div className="relative z-10 mx-auto flex max-w-6xl flex-col items-center px-6">
            <div
              className="ml-reveal relative w-full pb-8"
              style={{ "--reveal-delay": "120ms" } as React.CSSProperties}
            >
              <div
                onPointerMove={handleGlassPointerMove}
                className="ml-glass-surface ml-glass-interactive w-full rounded-[24px] p-3 text-left"
              >
                {/* Window Top Chrome */}
                <div className="flex flex-wrap items-center justify-between gap-2 px-2 pb-3">
                  <div className="flex items-center gap-2">
                    <span
                      className="h-2.5 w-2.5 rounded-full"
                      style={{ backgroundColor: "var(--glass-border-subtle)" }}
                    />
                    <span
                      className="h-2.5 w-2.5 rounded-full"
                      style={{ backgroundColor: "var(--glass-border-subtle)" }}
                    />
                    <span
                      className="h-2.5 w-2.5 rounded-full"
                      style={{ backgroundColor: "var(--glass-border-subtle)" }}
                    />
                    <span
                      className="ml-2 font-mono text-[12px]"
                      style={{ color: "var(--muted)" }}
                    >
                      meridian://acme-core/channels/core-infra
                    </span>
                  </div>
                  <div className="flex items-center gap-2">
                    <span
                      className="h-2 w-2 rounded-full"
                      style={{ backgroundColor: "var(--accent)" }}
                    />
                    <span
                      className="font-mono text-[12px] tabular-nums"
                      style={{ color: "var(--muted)" }}
                    >
                      SSE LIVE · 14 MEMBERS
                    </span>
                  </div>
                </div>

                {/* 2-Column Workspace Stage */}
                <div className="grid grid-cols-1 gap-3 lg:grid-cols-12">
                  {/* Left Pane: Channel Thread */}
                  <div className="ml-glass-card-crisp flex flex-col gap-3 rounded-[20px] p-4 lg:col-span-5">
                    <div className="ml-divider flex items-center justify-between border-b pb-2">
                      <span
                        className="text-[15px] font-semibold"
                        style={{ color: "var(--ink)", fontFamily: "var(--font-headline)" }}
                      >
                        # core-infra
                      </span>
                      <span
                        className="font-mono text-[12px] tabular-nums"
                        style={{ color: "var(--muted)" }}
                      >
                        10:42 AM
                      </span>
                    </div>

                    <div className="flex items-start gap-2.5">
                      <span className="ml-badge-primary flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-[11px] font-semibold">
                        EL
                      </span>
                      <div className="flex flex-col gap-0.5">
                        <div className="flex items-baseline gap-2">
                          <span
                            className="text-[13px] font-semibold"
                            style={{ color: "var(--ink)" }}
                          >
                            Elena Lin
                          </span>
                          <span
                            className="font-mono text-[11px] tabular-nums"
                            style={{ color: "var(--muted)" }}
                          >
                            10:38
                          </span>
                        </div>
                        <p
                          className="text-pretty text-[13px] leading-[1.45]"
                          style={{ color: "var(--landing-description)" }}
                        >
                          Helios Labs p95 crossed 28ms on shared index. Isolate
                          them onto a dedicated EU-West shard.
                        </p>
                      </div>
                    </div>

                    <div className="flex items-start gap-2.5">
                      <span
                        className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-[11px] font-semibold"
                        style={{
                          backgroundColor: "var(--secondary-container)",
                          color: "var(--on-secondary-container)",
                        }}
                      >
                        MK
                      </span>
                      <div className="flex flex-col gap-0.5">
                        <div className="flex items-baseline gap-2">
                          <span
                            className="text-[13px] font-semibold"
                            style={{ color: "var(--ink)" }}
                          >
                            Marcus Kroll
                          </span>
                          <span
                            className="font-mono text-[11px] tabular-nums"
                            style={{ color: "var(--muted)" }}
                          >
                            10:41
                          </span>
                        </div>
                        <p
                          className="text-pretty text-[13px] leading-[1.45]"
                          style={{ color: "var(--landing-description)" }}
                        >
                          Vector cache split is ready on eu-west-2b. Drafted the
                          task graph for sign-off.
                        </p>
                      </div>
                    </div>

                    <div className="ml-panel-subtle mt-auto flex items-center justify-between gap-2 rounded-[14px] px-3 py-2">
                      <div className="flex items-center gap-2">
                        <span
                          aria-hidden="true"
                          className="text-[13px]"
                          style={{ color: "var(--accent)" }}
                        >
                          ✦
                        </span>
                        <span
                          className="text-[12px] font-medium"
                          style={{ color: "var(--ink)" }}
                        >
                          Meridian AI drafted 1 task proposal
                        </span>
                      </div>
                      <span className="ml-badge-primary rounded-full px-2 py-0.5 font-mono text-[11px] font-medium">
                        MRD-412
                      </span>
                    </div>
                  </div>

                  {/* Right Pane: Execution Dependency Graph */}
                  <div className="ml-glass-card-crisp flex flex-col gap-4 rounded-[20px] p-4 lg:col-span-7">
                    <div className="ml-divider flex items-center justify-between border-b pb-2">
                      <span
                        className="text-[15px] font-semibold"
                        style={{ color: "var(--ink)", fontFamily: "var(--font-headline)" }}
                      >
                        Execution Dependency Graph
                      </span>
                      <span
                        className="font-mono text-[12px]"
                        style={{ color: "var(--muted)" }}
                      >
                        CYCLE_CHECK: PASS
                      </span>
                    </div>

                    <div className="grid grid-cols-1 items-center gap-3 py-2 md:grid-cols-3">
                      <div className="ml-panel-subtle flex flex-col gap-1 rounded-[14px] p-3">
                        <div className="flex items-center justify-between gap-1">
                          <span
                            className="font-mono text-[11px]"
                            style={{ color: "var(--muted)" }}
                          >
                            MRD-402
                          </span>
                          <span className="ml-badge-approved rounded-full px-2 py-0.5 font-mono text-[10px] font-medium">
                            Approved
                          </span>
                        </div>
                        <span
                          className="text-[14px] font-semibold"
                          style={{ color: "var(--ink)", fontFamily: "var(--font-headline)" }}
                        >
                          Lock RBAC gate
                        </span>
                        <span className="text-[12px]" style={{ color: "var(--muted)" }}>
                          Gateway policy enforced
                        </span>
                      </div>

                      <div className="ml-panel-subtle flex flex-col gap-1 rounded-[14px] p-3">
                        <div className="flex items-center justify-between gap-1">
                          <span
                            className="font-mono text-[11px]"
                            style={{ color: "var(--muted)" }}
                          >
                            MRD-408
                          </span>
                          <span className="ml-badge-primary rounded-full px-2 py-0.5 font-mono text-[10px] font-medium">
                            Active
                          </span>
                        </div>
                        <span
                          className="text-[14px] font-semibold"
                          style={{ color: "var(--ink)", fontFamily: "var(--font-headline)" }}
                        >
                          Vector cache split
                        </span>
                        <span className="text-[12px]" style={{ color: "var(--muted)" }}>
                          eu-west-2b replica
                        </span>
                      </div>

                      <div
                        className="flex flex-col gap-1 rounded-[14px] border p-3"
                        style={{
                          backgroundColor: "var(--glass-surface-strong)",
                          borderColor: "color-mix(in srgb, var(--accent) 45%, transparent)",
                        }}
                      >
                        <div className="flex items-center justify-between gap-1">
                          <span
                            className="font-mono text-[11px]"
                            style={{ color: "var(--muted)" }}
                          >
                            MRD-412
                          </span>
                          <span
                            key={`badge-${proposalState}`}
                            className={`${
                              isApproved
                                ? "ml-badge-approved"
                                : isRejected
                                  ? "rounded-full px-2 py-0.5 font-mono text-[10px] font-medium"
                                  : "ml-badge-pending"
                            } ml-status-pop rounded-full px-2 py-0.5 font-mono text-[10px] font-medium`}
                            style={
                              isRejected
                                ? {
                                    backgroundColor:
                                      "color-mix(in srgb, var(--danger) 16%, transparent)",
                                    color: "var(--danger)",
                                  }
                                : undefined
                            }
                          >
                            {isApproved ? "Approved" : isRejected ? "Rejected" : "Pending"}
                          </span>
                        </div>
                        <span
                          className="text-[14px] font-semibold"
                          style={{ color: "var(--ink)", fontFamily: "var(--font-headline)" }}
                        >
                          Provision EU shard
                        </span>
                        <span className="text-[12px]" style={{ color: "var(--muted)" }}>
                          {isApproved
                            ? "Approved by admin"
                            : isRejected
                              ? "Rejected by admin"
                              : "Awaiting admin gate"}
                        </span>
                      </div>
                    </div>

                    <div className="ml-panel-subtle mt-auto flex items-center justify-between rounded-[12px] px-3 py-2">
                      <span
                        className="font-mono text-[12px]"
                        style={{ color: "var(--muted)" }}
                      >
                        MRD-402 → MRD-408 → MRD-412
                      </span>
                      <span
                        className="font-mono text-[12px] tabular-nums"
                        style={{ color: "var(--muted)" }}
                      >
                        0 cycles · 3 nodes
                      </span>
                    </div>
                  </div>
                </div>
              </div>

              {/* Floating Overlapping Proposal Card */}
              <div className="ml-glass-card-crisp z-20 mt-3 w-full rounded-[20px] p-4 text-left lg:absolute lg:-bottom-4 lg:right-6 lg:mt-0 lg:w-96">
                <div className="flex items-center justify-between gap-2 pb-2">
                  <div className="flex items-center gap-2">
                    <span
                      key={`dot-${proposalState}`}
                      className="ml-status-pop h-2 w-2 rounded-full"
                      style={{
                        backgroundColor: isApproved
                          ? "var(--status-approved)"
                          : isRejected
                            ? "var(--danger)"
                            : "var(--status-pending)",
                      }}
                    />
                    <span
                      className="font-mono text-[11px] font-medium"
                      style={{ color: "var(--ink)" }}
                    >
                      {statusLabel}
                    </span>
                  </div>
                  <span
                    className="font-mono text-[11px] tabular-nums"
                    style={{ color: "var(--muted)" }}
                  >
                    10:42
                  </span>
                </div>
                <h2
                  className="text-[15px] font-semibold"
                  style={{ color: "var(--ink)", fontFamily: "var(--font-headline)" }}
                >
                  Provision EU-West tenant shard
                </h2>
                <p className="mt-1 text-[12px]" style={{ color: "var(--muted)" }}>
                  Target: Helios Labs (eu-west-2b) · Priority P1
                </p>
                <div className="flex items-center gap-2 pt-3">
                  <button
                    type="button"
                    onClick={() => setProposalState("APPROVED")}
                    className="ml-btn-primary inline-flex items-center justify-center rounded-full px-3.5 py-1 text-[12px] font-semibold"
                  >
                    Approve
                  </button>
                  <button
                    type="button"
                    onClick={() => setProposalState("PENDING")}
                    className="ml-panel-subtle ml-press inline-flex items-center justify-center rounded-full px-3.5 py-1 text-[12px] font-medium hover:opacity-80"
                    style={{ color: "var(--ink)" }}
                  >
                    Reset
                  </button>
                  <button
                    type="button"
                    onClick={() => setProposalState("REJECTED")}
                    className="ml-panel-subtle ml-press inline-flex items-center justify-center rounded-full px-3.5 py-1 text-[12px] font-medium hover:opacity-80"
                    style={{ color: "var(--muted)" }}
                  >
                    Reject
                  </button>
                </div>
              </div>
            </div>
          </div>
          </section>
        </div>

        {/* 3. Asymmetric Bento Grid — "Engineered for control" */}
        <section
          id="architecture"
          className="mx-auto flex max-w-6xl flex-col gap-6 px-6 py-16"
        >
          <div className="flex max-w-xl flex-col gap-2">
            <h2
              className="text-[24px] font-semibold tracking-tight sm:text-[28px]"
              style={{ color: "var(--ink)", fontFamily: "var(--font-headline)" }}
            >
              Engineered for control
            </h2>
            <p
              className="text-pretty text-[15px] leading-[1.6]"
              style={{ color: "var(--landing-copy)" }}
            >
              Every agent action is staged as a verifiable diff, checked against
              your dependency graph, and recorded in an immutable ledger.
            </p>
          </div>

          <div className="grid grid-cols-1 items-stretch gap-4 lg:grid-cols-3">
            {/* Large horizontal card (span 2): Human-in-the-loop proposals */}
            <article
              onPointerMove={handleGlassPointerMove}
              className="ml-glass-surface ml-glass-interactive flex flex-col justify-between gap-5 rounded-[20px] p-6 lg:col-span-2"
            >
              <div className="flex items-start justify-between gap-4">
                <div className="flex flex-col gap-1.5">
                  <h3
                    className="text-[19px] font-semibold tracking-tight"
                    style={{ color: "var(--ink)", fontFamily: "var(--font-headline)" }}
                  >
                    Human-in-the-loop proposals.
                  </h3>
                  <p
                    className="max-w-lg text-pretty text-[14px] leading-[1.55]"
                    style={{ color: "var(--landing-description)" }}
                  >
                    Agents propose structured state mutations—never silent
                    writes. Admins and Members inspect the exact payload diff
                    before execution.
                  </p>
                </div>
                <span className="ml-badge-primary shrink-0 rounded-full px-3 py-1 font-mono text-[11px] font-medium">
                  AWAITING ADMIN
                </span>
              </div>

              <div className="ml-glass-card-crisp flex flex-col gap-2 rounded-[16px] p-4 font-mono text-[12px]">
                <div
                  className="ml-divider flex items-center justify-between border-b pb-2"
                  style={{ color: "var(--muted)" }}
                >
                  <span>mutation: CREATE_TASK (MRD-412)</span>
                  <span className="tabular-nums">sha256:9f4a...c81e</span>
                </div>
                <div className="flex flex-col gap-1.5 pt-1">
                  <div className="ml-badge-approved rounded-[6px] px-2.5 py-1">
                    + tenant_shard: &quot;eu-west-2b&quot;
                  </div>
                  <div className="ml-badge-approved rounded-[6px] px-2.5 py-1">
                    + isolation_mode: &quot;strict_kms&quot;
                  </div>
                  <div
                    className="ml-panel-subtle rounded-[6px] px-2.5 py-1"
                    style={{ color: "var(--muted)" }}
                  >
                    ~ read_replicas: 2 -&gt; 3
                  </div>
                </div>
              </div>
            </article>

            {/* Tall vertical card (span 1): Cycle-checked DAG engine */}
            <article
              onPointerMove={handleGlassPointerMove}
              className="ml-glass-surface ml-glass-interactive flex flex-col justify-between gap-5 rounded-[20px] p-6 lg:col-span-1"
            >
              <div className="flex flex-col gap-1.5">
                <h3
                  className="text-[19px] font-semibold tracking-tight"
                  style={{ color: "var(--ink)", fontFamily: "var(--font-headline)" }}
                >
                  Cycle-checked DAG engine.
                </h3>
                <p
                  className="text-pretty text-[14px] leading-[1.55]"
                  style={{ color: "var(--landing-description)" }}
                >
                  Circular dependencies are rejected at proposal time, with
                  downstream risk flags surfaced inline.
                </p>
              </div>

              <div className="ml-glass-card-crisp flex flex-col gap-2 rounded-[16px] p-4">
                <div className="ml-panel-subtle flex items-center justify-between rounded-[8px] px-3 py-2">
                  <span
                    className="text-[12px] font-medium"
                    style={{ color: "var(--ink)" }}
                  >
                    KMS Key Rotation
                  </span>
                  <span
                    className="font-mono text-[11px] font-semibold"
                    style={{ color: "var(--status-approved)" }}
                  >
                    OK
                  </span>
                </div>
                <div
                  className="flex items-center gap-2 pl-4"
                  style={{ color: "var(--muted)" }}
                >
                  <span
                    className="h-4 w-px"
                    style={{ backgroundColor: "var(--glass-border-subtle)" }}
                  />
                  <span className="font-mono text-[11px]">blocks</span>
                </div>
                <div className="ml-panel-subtle flex items-center justify-between rounded-[8px] px-3 py-2">
                  <span
                    className="text-[12px] font-medium"
                    style={{ color: "var(--ink)" }}
                  >
                    Vector Cache Split
                  </span>
                  <span
                    className="font-mono text-[11px] font-semibold"
                    style={{ color: "var(--accent)" }}
                  >
                    RUN
                  </span>
                </div>
                <div
                  className="flex items-center gap-2 pl-4"
                  style={{ color: "var(--muted)" }}
                >
                  <span
                    className="h-4 w-px"
                    style={{ backgroundColor: "var(--glass-border-subtle)" }}
                  />
                  <span className="font-mono text-[11px]">triggers</span>
                </div>
                <div className="ml-badge-pending flex items-center justify-between rounded-[8px] px-3 py-2">
                  <span className="text-[12px] font-medium">EU-West Shard</span>
                  <span className="font-mono text-[11px] font-semibold">
                    RISK FLAG
                  </span>
                </div>
              </div>
            </article>

            {/* Bottom Row: 2 Medium Cards */}
            <div className="grid grid-cols-1 items-stretch gap-4 md:grid-cols-2 lg:col-span-3">
              {/* BYOK Vault */}
              <article
                onPointerMove={handleGlassPointerMove}
                className="ml-glass-surface ml-glass-interactive flex flex-col justify-between gap-5 rounded-[20px] p-6"
              >
                <div className="flex items-start justify-between gap-4">
                  <div className="flex flex-col gap-1.5">
                    <h3
                      className="text-[19px] font-semibold tracking-tight"
                      style={{ color: "var(--ink)", fontFamily: "var(--font-headline)" }}
                    >
                      BYOK Vault.
                    </h3>
                    <p
                      className="text-pretty text-[14px] leading-[1.55]"
                      style={{ color: "var(--landing-description)" }}
                    >
                      Store encrypted keys per tenant or route inference to
                      local Ollama endpoints.
                    </p>
                  </div>
                  <span className="ml-badge-primary shrink-0 rounded-full px-3 py-1 font-mono text-[11px] font-medium">
                    AES-256-GCM
                  </span>
                </div>

                <div className="ml-glass-card-crisp ml-divider divide-y rounded-[16px]">
                  <div className="flex items-center justify-between px-3.5 py-2.5">
                    <span className="text-[13px] font-medium" style={{ color: "var(--ink)" }}>
                      OpenAI
                    </span>
                    <span className="font-mono text-[12px]" style={{ color: "var(--muted)" }}>
                      sk-proj-••••9a2f
                    </span>
                  </div>
                  <div className="flex items-center justify-between px-3.5 py-2.5">
                    <span className="text-[13px] font-medium" style={{ color: "var(--ink)" }}>
                      Anthropic
                    </span>
                    <span className="font-mono text-[12px]" style={{ color: "var(--muted)" }}>
                      sk-ant-••••4c10
                    </span>
                  </div>
                  <div className="flex items-center justify-between px-3.5 py-2.5">
                    <span className="text-[13px] font-medium" style={{ color: "var(--ink)" }}>
                      Gemini
                    </span>
                    <span className="font-mono text-[12px]" style={{ color: "var(--muted)" }}>
                      AIza••••8d3e
                    </span>
                  </div>
                  <div className="flex items-center justify-between px-3.5 py-2.5">
                    <span className="text-[13px] font-medium" style={{ color: "var(--ink)" }}>
                      Local Ollama
                    </span>
                    <span
                      className="font-mono text-[12px]"
                      style={{ color: "var(--accent)" }}
                    >
                      127.0.0.1:11434
                    </span>
                  </div>
                </div>
              </article>

              {/* Append-only Audit Log */}
              <article
                onPointerMove={handleGlassPointerMove}
                className="ml-glass-surface ml-glass-interactive flex flex-col justify-between gap-5 rounded-[20px] p-6"
              >
                <div className="flex items-start justify-between gap-4">
                  <div className="flex flex-col gap-1.5">
                    <h3
                      className="text-[19px] font-semibold tracking-tight"
                      style={{ color: "var(--ink)", fontFamily: "var(--font-headline)" }}
                    >
                      Append-only Audit Log.
                    </h3>
                    <p
                      className="text-pretty text-[14px] leading-[1.55]"
                      style={{ color: "var(--landing-description)" }}
                    >
                      Every message, proposal decision, and risk flag is written
                      to a tamper-evident ledger.
                    </p>
                  </div>
                  <span className="ml-badge-approved shrink-0 rounded-full px-3 py-1 font-mono text-[11px] font-medium">
                    IMMUTABLE
                  </span>
                </div>

                <div className="ml-glass-card-crisp ml-divider divide-y rounded-[16px] font-mono text-[12px]">
                  <div className="flex items-center justify-between gap-2 px-3.5 py-2.5">
                    <span style={{ color: "var(--ink)" }}>MESSAGE_CREATED</span>
                    <span style={{ color: "var(--muted)" }}>Core Eng</span>
                    <span className="tabular-nums" style={{ color: "var(--muted)" }}>
                      10:38:14 UTC
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-2 px-3.5 py-2.5">
                    <span style={{ color: "var(--ink)" }}>PROPOSAL_APPROVED</span>
                    <span style={{ color: "var(--muted)" }}>Tenant Admin</span>
                    <span className="tabular-nums" style={{ color: "var(--muted)" }}>
                      10:40:02 UTC
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-2 px-3.5 py-2.5">
                    <span style={{ color: "var(--ink)" }}>TASK_FLAGGED</span>
                    <span style={{ color: "var(--muted)" }}>Meridian AI</span>
                    <span className="tabular-nums" style={{ color: "var(--muted)" }}>
                      10:42:08 UTC
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-2 px-3.5 py-2.5">
                    <span style={{ color: "var(--muted)" }}>HASH_CHAIN_VERIFIED</span>
                    <span style={{ color: "var(--status-approved)" }}>SOC2 · OK</span>
                    <span className="tabular-nums" style={{ color: "var(--muted)" }}>
                      10:42:09 UTC
                    </span>
                  </div>
                </div>
              </article>
            </div>
          </div>
        </section>

        {/* 4. Architecture & Trust Strip */}
        <section id="security" className="mx-auto max-w-6xl px-6 py-10">
          <div className="ml-divider grid grid-cols-1 divide-y border-y md:grid-cols-3 md:divide-x md:divide-y-0">
            <div className="flex flex-col gap-1.5 py-6 md:pr-6">
              <h3
                className="text-[15px] font-semibold"
                style={{ color: "var(--ink)", fontFamily: "var(--font-headline)" }}
              >
                RBAC at the boundary
              </h3>
              <p
                className="text-pretty text-[14px] leading-[1.55]"
                style={{ color: "var(--landing-description)" }}
              >
                Admin, Member, and Viewer workspace scoping enforced at the
                gateway before prompt assembly.
              </p>
            </div>
            <div className="flex flex-col gap-1.5 py-6 md:px-6">
              <h3
                className="text-[15px] font-semibold"
                style={{ color: "var(--ink)", fontFamily: "var(--font-headline)" }}
              >
                Zero-lock-in inference
              </h3>
              <p
                className="text-pretty text-[14px] leading-[1.55]"
                style={{ color: "var(--landing-description)" }}
              >
                Bring your own provider key or route sensitive workloads to
                local Ollama models.
              </p>
            </div>
            <div className="flex flex-col gap-1.5 py-6 md:pl-6">
              <h3
                className="text-[15px] font-semibold"
                style={{ color: "var(--ink)", fontFamily: "var(--font-headline)" }}
              >
                Live SSE delivery
              </h3>
              <p
                className="text-pretty text-[14px] leading-[1.55]"
                style={{ color: "var(--landing-description)" }}
              >
                Real-time channel and inbox state streamed over persistent
                Server-Sent Events without polling bloat.
              </p>
            </div>
          </div>
        </section>

        {/* 5. Minimal Closing CTA */}
        <section id="changelog" className="mx-auto max-w-4xl px-6 py-16">
          <div
            onPointerMove={handleGlassPointerMove}
            className="ml-glass-surface ml-glass-interactive flex flex-col items-center gap-6 rounded-[24px] px-6 py-14 text-center sm:px-10"
          >
            <h2
              className="text-balance text-[28px] font-semibold tracking-tight sm:text-[36px]"
              style={{ color: "var(--ink)", fontFamily: "var(--font-headline)" }}
            >
              Ready to run a quieter workspace?
            </h2>
            <div className="flex flex-wrap items-center justify-center gap-4">
              <Link
                href="/login"
                className="ml-btn-primary inline-flex items-center justify-center rounded-full px-6 py-2.5 text-[13px] font-semibold"
                style={{ fontFamily: "var(--font-headline)" }}
              >
                Launch Meridian
              </Link>
              <a
                href="https://github.com/uxsh/meridian"
                target="_blank"
                rel="noreferrer"
                className="ml-glass-pill ml-press inline-flex items-center justify-center rounded-full px-6 py-2.5 text-[13px] font-semibold hover:opacity-85"
                style={{ color: "var(--ink)", fontFamily: "var(--font-headline)" }}
              >
                View on GitHub
              </a>
            </div>
          </div>
        </section>
      </main>

      {/* 6. Quiet Single-Row Footer with Theme Toggle Pill */}
      <footer className="ml-divider mx-auto flex w-full max-w-6xl flex-col items-center justify-between gap-4 border-t px-6 py-6 sm:flex-row">
        <div className="flex items-center gap-2">
          <MeridianIcon size={22} />
          <span
            className="text-[14px] font-semibold"
            style={{ color: "var(--ink)", fontFamily: "var(--font-headline)" }}
          >
            Meridian
          </span>
        </div>

        <nav aria-label="Footer" className="flex items-center gap-6">
          <a
            href="#architecture"
            className="text-[12px] font-medium transition-opacity hover:opacity-80"
            style={{ color: "var(--muted)" }}
          >
            Architecture
          </a>
          <a
            href="#security"
            className="text-[12px] font-medium transition-opacity hover:opacity-80"
            style={{ color: "var(--muted)" }}
          >
            Security
          </a>
          <a
            href="#changelog"
            className="text-[12px] font-medium transition-opacity hover:opacity-80"
            style={{ color: "var(--muted)" }}
          >
            Changelog
          </a>
          <Link
            href="/login"
            className="text-[12px] font-medium transition-opacity hover:opacity-80"
            style={{ color: "var(--muted)" }}
          >
            Docs
          </Link>
        </nav>

        <div className="ml-footer-theme ml-glass-pill flex items-center gap-2 px-1 py-0.5">
          <ThemeToggle />
          <span
            className="pr-2.5 text-[12px] font-medium"
            style={{ color: "var(--muted)" }}
          >
            Theme
          </span>
        </div>
      </footer>
    </div>
  );
}
