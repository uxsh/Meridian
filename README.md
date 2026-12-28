# Meridian

**Meridian** is a self-hosted, open-source team workspace that combines real-time messaging, dependency-aware task tracking, and human-in-the-loop AI workflows in a single application. Built with Next.js, PostgreSQL, Prisma, and optional Redis/BullMQ workers, Meridian lets teams bring their own AI keys (BYOK) while keeping full control over their data.

---

## Features

### Channels, Threads & Direct Messages
* **Public, Private & DM Channels:** Full support for public channels, `ChannelMember`-backed private channels, and direct/group message threads (`isDirect`).
* **Real-Time Updates:** Live Server-Sent Events (SSE) with `Last-Event-ID` catch-up, presence heartbeats, and per-channel unread counts/read states.
* **Rich Messaging:** Threaded replies, message editing and deletion (for authors and admins), pinning, emoji reactions, and unlimited PostgreSQL message history.

### Dependency-Aware Task Board
* **Kanban Workflow:** Organize work across `TODO`, `IN_PROGRESS`, `BLOCKED`, and `DONE` columns.
* **Safety & Concurrency:** Optimistic concurrency control (`version` checks with `409` conflict handling) and duplicate-title checks.
* **Dependency Graph:** Cycle-checked blocker dependencies that automatically propagate risk states, plus inline assignee and due-date editing.

### Proposal Inbox (Human-in-the-Loop AI)
* **Safe AI Actions:** Thread summarization and draft task proposals (triggered directly from channel threads) land as `PENDING` items in the Proposal Inbox instead of mutating workspace data directly.
* **Review Workflow:** Approve, edit-and-approve, or reject proposals with idempotency keys and atomic transactions.

### Documents, Uploads & Search
* **File & Text Ingestion:** Upload files up to 5 MB (`.txt`, `.md`, `.csv`, `.json`, `.log`, `.pdf`, `.png`, `.jpg`, `.webp` with magic-byte validation) or paste raw text.
* **Deduplication & Storage:** SHA-256 deduplication, chunking, preview, and download support.
* **Filtered Search:** Search across messages and documents with operators including `in:#channel`, `from:user`, and `kind:doc|message`.

### BYOK AI & Usage Tracking
* **Multi-Provider Support:** Per-workspace configuration for **Gemini**, **OpenAI**, **Anthropic**, **Ollama**, and **Pollinations**.
* **Encrypted at Rest:** API keys are vaulted using AES-256-GCM (`ENCRYPTION_KEY`), with built-in connection testing, SSRF/private-IP guards for Ollama URLs, and per-workspace token usage logging.

### Administration & Operations
* **Role-Based Access Control (RBAC):** Workspace `ADMIN`, `MEMBER`, and `VIEWER` roles with local member creation and role management.
* **Productivity & Portability:** Command palette (`⌘K`), full JSON workspace export, and an in-memory demo mode for instant evaluation.

---

## Architecture & Tech Stack

* **Framework:** Next.js (App Router), TypeScript, Tailwind CSS
* **Database:** PostgreSQL with Prisma ORM
* **Realtime:** Server-Sent Events (SSE) with Redis pub/sub support (falls back to in-process memory for single-node setups)
* **Background Jobs:** Optional BullMQ worker + Redis via Docker Compose
* **Security:** `bcryptjs` password hashing, AES-256-GCM secret encryption, Zod request validation, tenant-scoped (`workspaceId`) queries, and atomic Prisma transactions

---

## Quick Start

### Option 1: Docker Compose (Recommended)

1. **Clone the repository:**
   ```bash
   git clone https://github.com/uxsh/meridian.git
   cd meridian
   ```

2. **Configure environment variables:**
   ```bash
   cp .env.example .env
   ```
   Generate a secure 32-byte encryption key for `ENCRYPTION_KEY`:
   ```bash
   openssl rand -hex 32
   ```

3. **Start the stack:**
   ```bash
   docker compose up -d
   ```
   This starts the Meridian web app, PostgreSQL, and optionally Redis + the BullMQ worker.

4. **Run database migrations:**
   ```bash
   docker compose exec app npx prisma migrate deploy
   ```

5. Open `http://localhost:3000` in your browser.

### Option 2: Local Development

1. **Install dependencies:**
   ```bash
   npm install
   ```

2. **Set up your `.env` file** (see Environment Variables below).

3. **Initialize the database:**
   ```bash
   npx prisma migrate dev
   ```

4. **Start the development server:**
   ```bash
   npm run dev
   ```

---

## Environment Variables

| Variable | Required | Description |
| :--- | :---: | :--- |
| `DATABASE_URL` | Yes | PostgreSQL connection string (`postgresql://...`). |
| `ENCRYPTION_KEY` | Yes | 32-byte hex key used for AES-256-GCM encryption of BYOK AI provider keys. |
| `REDIS_URL` | No | Redis connection string for multi-node SSE pub/sub and BullMQ background jobs. |
| `STREAM_MAX_LIFETIME_MS` | No | Maximum SSE stream lifetime before reconnect (defaults to `55000` ms). |
| `DEMO_MODE` | No | Set to `true` to run with an in-memory demo dataset. |

---

## Security & Data Model

* **Tenant Isolation:** Every database mutation and read is scoped to the authenticated user's `workspaceId`.
* **Safe AI Execution:** AI agents cannot directly alter tasks or channels; all generated actions require explicit human review in the Proposal Inbox.
* **Upload Validation:** Uploaded files are validated by magic bytes, capped at 5 MB, and deduplicated via SHA-256.
* **Key Protection:** Workspace AI keys are never returned to the client after saving and are encrypted at rest with AES-256-GCM.

---

## Roadmap

Key milestones toward Slack Pro / Business+ parity:

1. **Object Storage & Text Extraction:** Move binary file storage from PostgreSQL (`fileData`) to S3/MinIO (with local disk fallback) and extract PDF/text chunks automatically on upload.
2. **Full-Text Search:** Upgrade `ILIKE` substring matching to PostgreSQL `tsvector` + GIN indexes with ranking and snippets.
3. **Enterprise Auth & Governance:** Add OIDC/SAML SSO, SCIM provisioning, MFA, invite links, and per-channel posting/retention policies.
4. **Integrations & Messaging UX:** Add signed incoming/outgoing webhooks, bot tokens, scheduled sends, and unified mentions/saved/threads views.

---

## License

MIT © Shubham Singh
