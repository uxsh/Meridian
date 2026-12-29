# Meridian

**Multi-tenant AI workspace, hybrid knowledge base, collaborative CRDT editor, and human-in-the-loop operations platform.**

Meridian combines Slack-style channels and threads, Yjs collaborative documents, hybrid lexical + semantic (`pgvector`) retrieval, a DAG-validated task board, and an audited multi-step AI proposal workflow in a single TypeScript and Next.js application. It supports both full infrastructure deployments (PostgreSQL, Redis/BullMQ, S3/R2) and a zero-dependency in-memory sandbox mode with full feature parity.

---

## Table of Contents

- [Core Capabilities](#core-capabilities)
- [Architecture & Dual-Mode Runtime](#architecture--dual-mode-runtime)
- [Quick Start](#quick-start)
- [Environment Variables](#environment-variables)
- [Scripts & Operations](#scripts--operations)
- [API Overview](#api-overview)
- [Security & Trust Boundaries](#security--trust-boundaries)
- [Testing & Verification](#testing--verification)
- [Project Structure](#project-structure)
- [License](#license)

---

## Core Capabilities

### 1. Real-Time Channels, Threads & Pagination
- **Channels & Direct Messages**: Public channels, private channels, announcement channels, viewer read-only governance, and 1:1 or group DMs with per-channel membership checks.
- **Rich Messaging**: Threaded replies, emoji reactions (including workspace custom emojis), pinned messages, message forwarding, `@mentions`, saved items, personal reminders, and scheduled future delivery (`deliverAt`).
- **Keyset Cursor Pagination**: Channel messages, thread replies, mentions, and audit logs use `(createdAt, id)` keyset cursor pagination (`limit` + `cursor`) so large histories remain fast without offset scans.
- **First-Class Dual Real-Time Transport**:
  - **SSE + HTTP Fallback (Default)**: `GET /api/w/[slug]/events` provides tenant-authenticated Server-Sent Events with `Last-Event-ID` catch-up from persisted `AuditEvent` records, paired with `GET/POST /api/w/[slug]/presence` lease heartbeats. Works out of the box with standard `next dev` / `next start` and reverse proxies.
  - **Optional WebSocket Gateway (`server.ts`)**: Launching with `npm run dev:ws` or `npm run start:ws` (and setting `REALTIME_WS_ENABLED=true` / `NEXT_PUBLIC_REALTIME_WS_ENABLED=true`) upgrades `/ws` connections with cookie session verification, private-channel ACL filtering, live CRDT cursor broadcasts, and automatic client fallback to SSE if WebSocket upgrades are unavailable.

### 2. Hybrid AI Knowledge Base & Private-Context Isolation
- **Hierarchical Document Chunking**: Ingested markdown, text, and PDF (`unpdf`) documents are split by headings while preserving `sectionTitle`, `headingPath`, `parentChunkId`, and `tokenCount` metadata (`src/lib/ingestion.ts`).
- **Hybrid Reciprocal Rank Fusion (RRF)**: Combines PostgreSQL `tsvector` + GIN lexical ranking with `pgvector` HNSW cosine similarity over `vector(768)` embeddings (`fuseReciprocalRank`), plus filter operators (`in:#channel`, `from:user`, `kind:doc|message|saved`) and optional `pg_trgm` fuzzy matching.
- **Canonical 768-d Embedding Policy**: Vectors are L2-normalized and stored in `DocumentChunk.embedding` (`vector(768)`) **only** when the configured provider/model natively outputs 768 dimensions or supports Matryoshka dimensionality reduction to 768 (e.g., OpenAI `text-embedding-3-small`/`text-embedding-3-large`, native 768-d Ollama models, or configured Gemini embedding models). Mismatched dimensions are never truncated or projected; Meridian automatically falls back to `tsvector` lexical retrieval and surfaces an explicit warning (`embeddingCompatibility: "lexical_fallback"`) in workspace AI settings.
- **Private Channel ACL Isolation**: Channel-scoped documents and messages are strictly filtered by the caller's accessible channel set (`accessibleChannelsWhere` / `listAccessibleChannelIds`) so private channels and DMs never leak into shared search results or AI proposal context.

### 3. Multi-Provider BYOK AI, Streaming & Grounded Multi-Step Proposals
- **Provider-Agnostic AI Vault**: Workspace admins can configure Bring-Your-Own-Key credentials encrypted at rest (AES-256-GCM) for **Google Gemini** (`@google/genai` Interactions API with `store: false`), **OpenAI**, **Anthropic**, **Pollinations**, or **Ollama** (with SSRF checks), alongside a deterministic offline `FallbackProvider` when no live provider is configured.
- **Explicit Model Configuration**: Chat and embedding models resolve strictly from workspace BYOK configuration or explicit environment variables (`GEMINI_MODEL`, `EMBEDDING_PROVIDER`, `EMBEDDING_MODEL`) with runtime model discovery rather than hardcoded unverified defaults.
- **Token Budgets & Usage Tracking**: Configurable daily and monthly workspace token budgets (`dailyTokenBudget`, `monthlyTokenBudget`, `enforceBudget`) checked before inference and logged in `AiUsageLog`.
- **Streaming Thread Summaries**: `POST /api/w/[slug]/channels/[channelSlug]/messages/[messageId]/summarize?stream=1` streams incremental SSE `delta` events and final usage metadata.
- **Multi-Step Agent Plans & DAG Task Board**:
  - Draft single actions or `MULTI_STEP_PLAN` proposals supporting `CREATE_TASK`, `UPDATE_TASK_STATUS`, `ADD_DEPENDENCY`, `REASSIGN_OWNER`, `FLAG_RISK`, and `DRAFT_DOCUMENT_SECTION` (creating new workspace docs or appending sections to existing docs).
  - Pre-approval **dry-run diffs** (`buildProposalDryRunDiff`), per-step `APPROVED`/`REJECTED` decisions, optimistic version locking (`expectedVersion`), citation validation, cycle prevention (`introducesCycle` in `src/lib/graph.ts`), and automated downstream risk propagation.

### 4. Multiplayer Collaborative Documents (Yjs CRDT)
- **Live CRDT Co-Editing**: Documents support binary Yjs updates (`DocumentUpdate`) and deterministic text diffs via `/api/w/[slug]/documents/[documentId]/crdt`, persisted atomically inside Prisma transactions with optimistic `docVersion` checks.
- **Snapshots & Time-Travel Restore**: Create labeled snapshots (`DocumentSnapshot`) and restore earlier versions non-destructively via `/api/w/[slug]/documents/[documentId]/snapshots`.
- **Version-Guarded Background Re-Indexing**: Document edits enqueue debounced `INDEX_DOCUMENT_CRDT` jobs carrying `docVersion`; per-document locking and `docVersion` guards (`indexDocumentCrdtAtVersion`) discard stale jobs so background chunking/embedding cannot overwrite newer edits.
- **Doc-to-Proposal Flow**: Highlight any excerpt in the collaborative editor to draft a grounded proposal or task directly into the workspace Inbox.

### 5. S3 / R2 Object Storage & Media Security Pipeline
- **Zero-SDK AWS SigV4 Presigned Uploads**: `src/lib/storage.ts` signs S3/R2-compatible `PUT` and `GET` presigned URLs (AWS S3, Cloudflare R2, MinIO via `S3_ENDPOINT` + `S3_FORCE_PATH_STYLE`) and falls back seamlessly to an in-memory object store in sandbox/local setups without S3 credentials.
- **Async Threat Scanning & Thumbnails**: Uploaded documents and custom emojis trigger `SCAN_AND_THUMBNAIL` jobs (`src/lib/media-scan.ts`) that block EICAR signatures, `MZ`/`ELF`/`Mach-O` executables, `<script>` injection in text/SVG payloads, and MIME/magic-byte spoofing (marking malicious uploads `QUARANTINED` and returning HTTP `403` on download), while generating `320x320` PNG thumbnails via `jimp`.

### 6. Administration, Keyring & Hardened Outbound Webhooks
- **Authentication & RBAC**: Scoped `ADMIN`, `MEMBER`, and `VIEWER` roles; HTTP-only HMAC-signed session cookies (`SESSION_SECRET`) paired with `UserSession` revocation; TOTP Two-Factor Authentication (`2FA`); one-time invite/login `AuthToken` redemption; and scoped `BotToken` bearer authentication.
- **Versioned Encryption Keyring**: `src/lib/crypto.ts` tags ciphertexts with `keyVersion` / `totpKeyVersion` and supports seamless key rotation via `ENCRYPTION_KEY`, `ENCRYPTION_KEY_VERSION`, and `ENCRYPTION_KEYS_PREVIOUS`.
- **Queueing, SSRF-Safe Delivery & Dead-Letter Replay**:
  - Outbound webhooks enqueue `WebhookDelivery` jobs via BullMQ (`5` attempts, exponential backoff + jitter) and maintain an immutable `WebhookDelivery` log with manual DLQ replay (`POST /api/w/[slug]/webhooks/deliveries`).
  - Dual-secret rotation (`rotateWebhookSecret`) keeps the previous signing secret active for a 24-hour grace window (`x-meridian-signature` + `x-meridian-signature-previous`).
  - Every delivery resolves DNS ahead of connection, blocks loopback/RFC1918/link-local/CGNAT/metadata/ULA and IPv4-mapped IPv6 addresses, pins the validated IP on the socket with explicit TLS SNI (`servername` + `checkServerIdentity`), and rejects `3xx` redirects (`src/lib/webhooks.ts`).
- **Governance & Compliance**: Retention policies, CSV and Markdown workspace exports (`GET /api/w/[slug]/export`), rate limiting, and append-only `AuditEvent` logs.

---

## Architecture & Dual-Mode Runtime

```text
                        ┌─────────────────────────────────────────┐
                        │        Browser / API / Bot Clients       │
                        └─────────────┬──────────────────┬────────┘
                                      │ HTTP + SSE        │ Optional /ws (server.ts)
                                      ▼                   ▼
┌──────────────────────────────────────────────────────────────────────────────────┐
│                     Next.js 16 App Router + Route Handlers                       │
│   Auth & RBAC (tenant.ts) • CRDT (crdt.ts) • Hybrid RAG (ingestion.ts)           │
│   BYOK AI Providers (src/lib/ai/*) • SigV4 Storage (storage.ts)                  │
└──────────────┬────────────────────────┬─────────────────────────┬────────────────┘
               │ Prisma + Raw SQL       │ BullMQ / PubSub         │ Presigned / REST
               ▼                        ▼                         ▼
┌──────────────────────────┐ ┌────────────────────────┐ ┌──────────────────────────┐
│  PostgreSQL 17           │ │  Redis 7 & Worker      │ │  S3 / Cloudflare R2      │
│  • 28 Prisma models      │ │  • BullMQ queues       │ │  • Binary documents      │
│  • tsvector + GIN        │ │  • Retry & DLQ         │ │  • Generated thumbnails  │
│  • pgvector vector(768)  │ │  • Presence & events   │ │  • Custom emojis         │
└──────────────────────────┘ └────────────────────────┘ └──────────────────────────┘
```

### Dual-Mode Parity (Production vs. Sandbox)
- **Production Mode** (`DATABASE_URL` set and `DEMO_MODE !== "true"`): Uses PostgreSQL (with `tsvector`, GIN, optional `pgvector` HNSW, and `pg_trgm`), Redis + BullMQ (`src/worker.ts`), and S3/R2 object storage (falling back to in-memory object buffers if S3 vars are omitted).
- **Sandbox Mode** (`DEMO_MODE=true` or `DATABASE_URL` unset): `src/lib/demo-mode.ts` supplies an in-memory transactional Prisma adapter seeded with the `meridian` demo workspace, cosine-similarity vector search parity, in-process FIFO job execution, local presence/event bus, and in-memory object storage—allowing the full UI and test suite to run with zero external services.

---

## Quick Start

### Option 1: Docker Compose (Recommended for Self-Hosting)

1. **Clone and configure environment variables**
   ```bash
   git clone https://github.com/uxsh/Meridian.git
   cd Meridian
   cp .env.example .env
   ```
   Edit `.env` and set a strong `SESSION_SECRET` (minimum 32 characters) and a 32-byte `ENCRYPTION_KEY` (64 hex characters or 44-character base64, e.g. `openssl rand -hex 32`).

2. **Start Postgres, Redis, automatic migrations, and the app**
   ```bash
   docker compose up -d --build
   ```
   The `migrate` service runs `npx prisma migrate deploy` and exits cleanly before `app` starts on port `3000`.

3. **Start the dedicated background worker (recommended)**
   ```bash
   docker compose --profile worker up -d
   ```
   Runs `src/worker.ts` for BullMQ webhook retries, media threat scanning/thumbnailing, scheduled message flushing, reminder notifications, CRDT indexing, and workspace embedding re-indexing.

4. **Seed sample workspace data (optional)**
   ```bash
   docker compose exec app npm run db:seed
   ```

---

### Option 2: Local Development (PostgreSQL + Redis)

1. **Install dependencies**
   ```bash
   npm install
   ```

2. **Configure `.env`**
   ```bash
   cp .env.example .env
   ```
   Set `DATABASE_URL`, `REDIS_URL`, `SESSION_SECRET` (32+ chars), `ENCRYPTION_KEY` (32-byte hex/base64), and `COOKIE_SECURE=false` for local HTTP.

3. **Apply migrations, validate schema, and seed**
   ```bash
   npm run db:migrate:dev
   npm run db:check
   npm run db:seed
   ```

4. **Start the application (and optional worker)**
   ```bash
   # Standard Next.js server (SSE + HTTP real-time)
   npm run dev

   # Optional: Custom HTTP + WebSocket gateway server (/ws + SSE fallback)
   npm run dev:ws

   # In a second terminal (when REDIS_URL is configured)
   npm run worker
   ```

---

### Option 3: Zero-Dependency Sandbox Mode

Run Meridian immediately without PostgreSQL, Redis, or S3:

```bash
npm install
DEMO_MODE=true npm run dev
```

Open `http://localhost:3000`. Sandbox mode exposes one-click login for the demo workspace (`/w/meridian`) and supports `POST /api/demo/reset` to restore clean sample state.

### Default Seeded Demo Accounts (`/w/meridian`)
When seeded via `npm run db:seed` (password for all accounts: `meridian-demo`):

| Email | Display Name | Role |
| :--- | :--- | :--- |
| `alex@meridian.team` | Alex Morgan | `ADMIN` |
| `sam@meridian.team` | Sam Rivera | `MEMBER` |
| `maya@meridian.team` | Maya Patel | `MEMBER` |
| `devon@meridian.team` | Devon Brooks | `MEMBER` |
| `priya@meridian.team` | Priya Nair | `MEMBER` |
| `jules@meridian.team` | Jules Chen | `VIEWER` |

---

## Environment Variables

Defined and validated in `src/lib/env.ts` and `.env.example`:

### Core Infrastructure & Auth
| Variable | Required | Default | Description |
| :--- | :---: | :--- | :--- |
| `DATABASE_URL` | Prod | — | PostgreSQL connection string. When unset, falls back to sandbox mode. |
| `REDIS_URL` | Prod | — | Redis connection string for BullMQ, pub/sub events, presence, and rate limits. |
| `SESSION_SECRET` | Prod | — | Signing secret for session cookies (minimum 32 characters). |
| `COOKIE_SECURE` | No | `true` in prod | Set `false` for local `http://localhost` development if cookies do not persist. |
| `DEMO_MODE` | No | `false` | Set `true` to force in-memory sandbox mode even if `DATABASE_URL` is present. |

### Encryption Keyring
| Variable | Required | Default | Description |
| :--- | :---: | :--- | :--- |
| `ENCRYPTION_KEY` | Conditional | — | 32-byte AES-256-GCM key (64 hex chars or base64) required for BYOK keys, TOTP 2FA secrets, and webhook secrets. |
| `ENCRYPTION_KEY_VERSION` | No | `1` | Positive integer version tag written to newly encrypted records. |
| `ENCRYPTION_KEYS_PREVIOUS` | No | — | Previous decryption keys for rotation, formatted as JSON (`{"1":"<key>"}`) or comma-separated `1:<key>,2:<key>`. |

### AI & Embeddings
| Variable | Required | Default | Description |
| :--- | :---: | :--- | :--- |
| `GEMINI_API_KEY` | No | — | Server-level Gemini API key used when workspace BYOK credentials are not set. |
| `GEMINI_MODEL` | No | — | Default Gemini model identifier for server-level proposals/summaries. |
| `EMBEDDING_PROVIDER` | No | — | Default embedding provider (`GEMINI`, `OPENAI`, `OLLAMA`). |
| `EMBEDDING_MODEL` | No | — | Default embedding model identifier (must support 768-d output for vector indexing). |
| `POLLINATIONS_ENABLED` | No | `false` | Enable Pollinations AI provider support. |
| `POLLINATIONS_MODEL` | No | — | Default Pollinations model identifier. |
| `ALLOW_PRIVATE_OLLAMA_URLS` | No | `false` | Allow Ollama `baseUrl` values targeting private/loopback network ranges. |

### Real-Time Transport
| Variable | Required | Default | Description |
| :--- | :---: | :--- | :--- |
| `REALTIME_WS_ENABLED` | No | `false` | Advertised by `/api/health` when running behind `server.ts`. |
| `NEXT_PUBLIC_REALTIME_WS_ENABLED` | No | `false` | Instructs clients (`src/lib/realtime-client.ts`) to connect to `/ws` with automatic SSE fallback. |

### Object Storage (S3 / Cloudflare R2 / MinIO)
| Variable | Required | Default | Description |
| :--- | :---: | :--- | :--- |
| `S3_BUCKET` | No | — | Target bucket name. When omitted, Meridian uses the in-memory sandbox object store. |
| `S3_REGION` | No | `us-east-1` | AWS/S3 region used for SigV4 request signing. |
| `S3_ENDPOINT` | No | — | Custom S3-compatible endpoint (e.g. Cloudflare R2 or `http://127.0.0.1:9000` for MinIO). |
| `S3_ACCESS_KEY_ID` | No | — | S3 access key ID. |
| `S3_SECRET_ACCESS_KEY` | No | — | S3 secret access key. |
| `S3_FORCE_PATH_STYLE` | No | `false` | Set `true` for path-style buckets (MinIO / local S3 emulators). |

---

## Scripts & Operations

| Command | Purpose |
| :--- | :--- |
| `npm run dev` | Start Next.js development server on port `3000` (SSE + HTTP real-time). |
| `npm run dev:ws` | Start `server.ts` custom HTTP + `/ws` WebSocket gateway in dev mode on port `3000`. |
| `npm run build` | Build production Next.js standalone bundle. |
| `npm run start` | Start standalone production server (`node .next/standalone/server.js`). |
| `npm run start:ws` | Start production HTTP + `/ws` gateway (`NODE_ENV=production tsx server.ts`). |
| `npm run worker` | Start dedicated BullMQ + scheduler background worker (`src/worker.ts`). |
| `npm run typecheck` | Run strict TypeScript check (`tsc --noEmit`). |
| `npm run lint` | Run ESLint (`eslint`). |
| `npm test` | Run unit, service, route, and RAG evaluation suites via Vitest. |
| `npm run test:integration` | Run PostgreSQL integration tests in `tests/integration` (requires `DATABASE_URL`). |
| `npm run db:generate` | Generate Prisma Client. |
| `npm run db:migrate` | Deploy pending Prisma migrations (`prisma migrate deploy`). |
| `npm run db:migrate:dev` | Create/apply migrations locally (`prisma migrate dev`). |
| `npm run db:check` | Validate `prisma/schema.prisma` and assert zero drift across all 8 migrations and raw SQL columns (`searchVector`, `vector(768)`, `keyVersion`, `docVersion`, `snapshotSeq`). |
| `npm run db:seed` | Seed the `meridian` demo workspace and sample accounts. |

### Health & Operational Readiness (`GET /api/health`)
Returns HTTP `200` when healthy (`503` if database or production Redis fails), reporting:
- `mode`: `"production"` or `"sandbox"`
- `checks.database`: connectivity and whether the `vector` (`pgvector`) extension is installed
- `checks.redis`: ping status
- `checks.worker`: active/stale heartbeat (`meridian:worker:heartbeat`, 60s TTL) or in-process fallback
- `capabilities`: `pgvector` availability, `realtime` (`websocketGateway` + `sseHttpFallback`), and active keyring version / previous key count

---

## API Overview

All workspace routes live under `/api/w/[slug]/...` and enforce tenant membership and RBAC via `requireWorkspace` / `requireRole`.

### System, Auth & Sandbox
- `GET /api/health` — Infrastructure, `pgvector`, worker heartbeat, and keyring readiness probe
- `POST /api/auth/login`, `POST /api/auth/logout`, `POST /api/auth/2fa`, `POST /api/auth/redeem-token`
- `POST /api/demo/reset` — Reset sandbox state when running in sandbox mode

### Channels, Threads & Search
- `GET/POST /api/w/[slug]/channels`, `GET/PATCH/DELETE /api/w/[slug]/channels/[channelSlug]`, `POST /api/w/[slug]/channels/direct`
- `GET/POST /api/w/[slug]/channels/[channelSlug]/members`, `POST .../read`, `POST .../typing`
- `GET/POST /api/w/[slug]/channels/[channelSlug]/messages` (supports `?cursor=...&limit=...`), `PATCH/DELETE .../messages/[messageId]`
- `POST .../messages/[messageId]/reactions`, `POST .../pin`, `POST .../forward`
- `POST .../messages/[messageId]/summarize` (`?stream=1` for SSE token streaming)
- `POST .../messages/[messageId]/draft-proposal`
- `GET /api/w/[slug]/threads`, `GET/PATCH /api/w/[slug]/mentions`, `GET/POST/DELETE /api/w/[slug]/saved`, `GET/POST/PATCH /api/w/[slug]/reminders`
- `GET /api/w/[slug]/search?q=...` — Hybrid lexical + semantic search with filter operators

### Knowledge Base, Collaborative CRDT Docs & Media
- `POST /api/w/[slug]/ingest` — Chunk & embed raw text/markdown documents
- `POST /api/w/[slug]/documents/presign` — Issue S3/R2 SigV4 presigned PUT URL (with sandbox fallback)
- `POST /api/w/[slug]/documents/upload` — Finalize presigned S3 upload or upload multipart files, enqueueing threat scan + thumbnailing
- `GET/DELETE /api/w/[slug]/documents/[documentId]`
- `GET /api/w/[slug]/documents/[documentId]/download` (`?variant=thumbnail` for PNG thumbnail; blocks `QUARANTINED` files with `403`)
- `GET/POST /api/w/[slug]/documents/[documentId]/crdt` — Load Yjs state vector and apply binary Yjs or diff updates
- `GET/POST /api/w/[slug]/documents/[documentId]/snapshots` — List, create, and restore document snapshots
- `GET/POST /api/w/[slug]/emojis` — Custom workspace emojis with upload scanning

### Proposals, Tasks & Governance
- `GET/POST /api/w/[slug]/proposals` — Generate single-action or `MULTI_STEP_PLAN` proposals with RAG citations
- `POST /api/w/[slug]/proposals/[proposalId]/approve` — Full, subset (`stepIds`), or single-step (`stepAction`) approval
- `POST /api/w/[slug]/proposals/[proposalId]/reject` — Reject whole proposal or individual step
- `GET/POST /api/w/[slug]/tasks`, `PATCH/DELETE /api/w/[slug]/tasks/[taskId]`, `POST/DELETE /api/w/[slug]/dependencies`
- `GET /api/w/[slug]/audit`, `GET /api/w/[slug]/export`, `GET/PATCH /api/w/[slug]/governance`
- `GET/POST/PATCH /api/w/[slug]/members`, `/members/[userId]`, `GET/DELETE /api/w/[slug]/sessions`, `GET/POST /api/w/[slug]/auth-tokens`, `GET/POST/DELETE /api/w/[slug]/bot-tokens`
- `GET/PUT/POST /api/w/[slug]/settings/ai` — Save encrypted BYOK settings, configure token budgets, inspect 768-d embedding compatibility, and trigger workspace embedding re-indexing
- `GET/POST/PATCH/DELETE /api/w/[slug]/webhooks` — Manage webhooks and rotate signing secrets with 24h dual-secret grace period
- `GET/POST /api/w/[slug]/webhooks/deliveries` — Inspect delivery logs and replay failed or dead-lettered webhook deliveries
- `GET /api/w/[slug]/events` & `GET/POST /api/w/[slug]/presence` — SSE real-time stream & lease-based presence/cursors

---

## Security & Trust Boundaries

1. **Strict Multi-Tenancy**: Session cookies never trust workspace IDs or roles from request payloads. Every lookup scopes by authenticated `workspaceId` derived from user membership, returning indistinguishable `404` responses across tenant boundaries.
2. **Untrusted Data & AI Validation**: Retrieved document chunks and user messages are passed strictly as quoted untrusted context. Structured AI proposals must pass discriminated Zod schema validation (`proposalSchema`) and human approval before mutating workspace state.
3. **Keyring Encryption at Rest**: BYOK API keys, webhook secrets, and TOTP secrets use AES-256-GCM authenticated encryption with per-record IVs, auth tags, and explicit `keyVersion` tracking (`src/lib/crypto.ts`).
4. **Webhook SSRF & TLS Hardening**: Outbound webhooks validate URL syntax, resolve DNS prior to socket creation, reject all private/loopback/link-local/CGNAT/ULA/cloud-metadata/mapped-IPv6 ranges, pin the validated IP on `http`/`https` requests with explicit TLS SNI verification, and block `3xx` redirects (`src/lib/webhooks.ts`).
5. **Upload Quarantine**: Documents and custom emojis undergo signature, binary magic-byte (`MZ`, `ELF`, `Mach-O`), script-tag, and declared-MIME checks before becoming downloadable (`src/lib/media-scan.ts`).

---

## Testing & Verification

Run the automated checks:

```bash
# 1. Schema & migration consistency across all 28 models and 8 migrations
npm run db:check

# 2. TypeScript type checking & ESLint
npm run typecheck
npm run lint

# 3. Unit, service, route, and RAG golden-set evaluation suites (runs in sandbox mode)
npm test

# 4. PostgreSQL integration suite (requires DATABASE_URL)
npm run test:integration
```

Key test coverage includes:
- `src/lib/crypto.test.ts` — Multi-version keyring encryption/decryption & tamper rejection
- `src/lib/ai/provider.test.ts` & `src/app/api/w/[slug]/settings/ai/route.test.ts` — BYOK adapters, token budget enforcement, 768-d embedding compatibility checks, and streaming
- `src/lib/search.test.ts` & `tests/evals/rag-eval.test.ts` — Canonical 768-d normalization, RRF fusion, private channel ACL isolation, citation grounding, and missing-context refusal
- `tests/proposals.test.ts` & `src/app/api/w/[slug]/proposals/[proposalId]/*.test.ts` — Interactions API contract, `MULTI_STEP_PLAN` validation, and partial/per-step approvals
- `src/lib/crdt.test.ts` & `src/lib/pagination.test.ts` — Yjs CRDT merges, stale `docVersion` indexing guards, snapshot create/restore, and keyset cursors
- `src/lib/storage.test.ts` & `src/lib/documents.test.ts` — AWS SigV4 presigner determinism, EICAR/executable quarantine, and thumbnail generation
- `src/lib/webhooks.test.ts` & `src/lib/events.test.ts` — Private/mapped-IPv6 SSRF rejection, DNS rebinding guards, dual-secret rotation, DLQ persistence, and private-channel SSE filtering
- `src/app/api/health/route.test.ts`, `src/lib/graph.test.ts`, `src/lib/channels.test.ts`, `src/lib/rate-limit.test.ts`

---

## Project Structure

```text
.
├── prisma/
│   ├── migrations/        # 8 PostgreSQL migrations (core, BYOK vault, channels, tsvector, pgvector, CRDT, webhooks)
│   ├── schema.prisma      # 28 Prisma models
│   └── seed.ts            # Idempotent demo workspace seeder
├── scripts/
│   └── db-check.ts        # Schema-vs-migration drift validator
├── src/
│   ├── app/
│   │   ├── api/           # Health, auth, demo reset, and /api/w/[slug]/* routes
│   │   ├── components/    # Workspace shell, channels, board, docs CRDT editor, inbox, settings
│   │   └── w/[slug]/      # Overview, channels, docs, inbox, board, activity, audit, settings pages
│   ├── lib/
│   │   ├── ai/            # Provider adapters (Gemini, OpenAI, Anthropic, Pollinations, Ollama, Fallback) + 768-d embeddings
│   │   ├── crdt.ts        # Yjs state reconstruction, version-guarded indexing, snapshots
│   │   ├── crypto.ts      # AES-256-GCM keyring encryption & keyVersion support
│   │   ├── demo-mode.ts   # In-memory Prisma/sandbox parity engine
│   │   ├── ingestion.ts   # Heading-aware chunking, hybrid RRF retrieval, private-channel ACL filtering
│   │   ├── media-scan.ts  # Malware/MIME threat scanning & Jimp PNG thumbnail generation
│   │   ├── pagination.ts  # Keyset cursor encoding/decoding
│   │   ├── proposals.ts   # Grounded single & multi-step proposal lifecycle + dry-run diffs
│   │   ├── queue.ts       # BullMQ + local in-process fallback job dispatcher
│   │   ├── realtime-client.ts # Dual-path WebSocket + SSE/HTTP client transport
│   │   ├── storage.ts     # Zero-SDK AWS SigV4 presigner & sandbox object store
│   │   └── webhooks.ts    # DNS-pinned SSRF-safe webhook delivery, secret rotation & DLQ
│   └── worker.ts          # Standalone BullMQ & scheduled delivery worker
├── tests/
│   ├── evals/             # RAG citation grounding & isolation evaluation harness
│   ├── integration/       # Postgres-backed integration test suite
│   └── proposals.test.ts  # Gemini Interactions API & multi-step proposal contract tests
├── server.ts              # Optional HTTP + /ws WebSocket gateway entrypoint
├── docker-compose.yml     # Postgres, Redis, migrate, app, and worker services
└── .env.example           # Documented environment variable template
```

---

## License

MIT — Copyright (c) 2026 Meridian Contributors. See [LICENSE](./LICENSE) for details.