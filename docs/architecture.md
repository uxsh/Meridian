# Meridian architecture

Meridian is a multi-tenant AI workspace for teams. Next.js server components
render workspace views; route handlers delegate to typed services in
`src/lib/`. PostgreSQL stores the source of truth and Prisma transactions
protect graph changes, proposal approvals, and audit writes.

## Trust boundaries

- The session cookie is HTTP-only, signed with `SESSION_SECRET`, and verified
  before workspace access. A workspace is resolved from the user's membership,
  never accepted from a request body as authority.
- Tenant-scoped lookups include `workspaceId`; non-member and foreign IDs are
  indistinguishable as not found.
- Ingested text is quoted as untrusted source data. Gemini responses are parsed
  as data and validated with a discriminated Zod union.
- Proposal changes are not applied until an authorized user approves them.

## Runtime

PostgreSQL and Redis are available through `docker compose up -d`. Queue
submission uses BullMQ when `REDIS_URL` exists and a process-local FIFO
otherwise. SSE streams are tenant-authenticated and can resynchronize from
persisted audit events after a reconnect. Gemini is optional; missing keys,
timeouts, rate limits, and malformed responses use a deterministic proposal
generator.

## Deployment

The multi-stage Dockerfile builds Next.js standalone output and includes Prisma
client assets. PostgreSQL migrations should be applied as a deployment step
with `npm run db:migrate`; seed data is available through `npm run db:seed`.
