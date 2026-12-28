# ADR-001: Meridian core architecture

- Status: Accepted
- Date: 2026-12-21

## Context

Meridian needs to coordinate team work across tenant boundaries while offering
AI-assisted changes that remain reviewable and reversible at the proposal
stage. The initial deployment should be self-hostable and work locally without
requiring Redis or a Gemini API key.

## Decision

- Use Next.js App Router route handlers and server components, with domain
  services under `src/lib/`.
- Use PostgreSQL through Prisma as the source of truth. Every tenant-owned
  record carries a workspace relation; access is always checked against the
  signed-in user's membership.
- Store dependency edges as blocker-to-blocked relations and perform graph
  validation and mutations in Prisma transactions.
- Treat AI output as untrusted structured input. Zod validates it before
  persistence, and humans approve all proposal mutations.
- Use BullMQ when Redis is configured and an in-process queue otherwise.
- Keep audit events append-only through the application API.

## Consequences

Local development can start without external AI or queue services, while
production can opt into Redis and Gemini. PostgreSQL and session signing remain
required for authenticated application use. The in-process queue is ephemeral
and intended for local/single-process deployments only.
