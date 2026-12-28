# Meridian

**AI-powered team workspace, knowledge base, and real-time collaboration platform.**

Meridian combines Slack-style channels, collaborative documents, semantic & full-text search, and multi-provider AI workflows into a single self-hostable application.

---

## Features

### Real-Time Collaboration
- **Channels & Direct Messages** — Organize conversations in public/private channels, DMs, mentions, saved items, and threaded replies.
- **Scheduled Delivery** — Schedule messages for future delivery (`deliverAt`) with background processing.
- **Presence & Typing Indicators** — Low-latency WebSocket updates backed by Redis pub/sub.
- **Rich Search** — Combined PostgreSQL full-text search (`tsvector` + GIN indexes, optional `pg_trgm` fuzzy matching) with filter operators: `in:#channel`, `from:user`, `kind:doc|message|saved`.

### AI & Knowledge Base
- **Multi-Provider Support** — Bring your own keys (BYOK) for OpenAI, Anthropic, Gemini, Pollinations, or connect to local **Ollama** instances.
- **Document RAG** — Upload and chunk workspace documents with full-text and semantic retrieval.
- **Encrypted Secret Storage** — API keys, 2FA secrets, and webhook signing secrets are encrypted at rest.

### Administration & Operations
- **Authentication & Security** — Session-based auth, TOTP **Two-Factor Authentication (2FA)**, and **invite links / auth tokens** (`redeem-token`).
- **Integrations** — Outbound **webhooks** and **bot tokens** for automating workflows.
- **Exports** — Export workspace data in **CSV** and **Markdown** formats.
- **Governance** — Role-based access controls and audit-ready workspace settings.

---

## Tech Stack

- **Frontend / Backend:** Next.js (App Router), TypeScript
- **Database:** PostgreSQL with Prisma ORM (`tsvector` + GIN full-text search, optional `pg_trgm`)
- **Realtime & Caching:** Redis (required by `docker-compose.yml` healthchecks; background `worker` runs under the `worker` profile)
- **Containerization:** Docker & Docker Compose

---

## Quick Start

### Option 1: Docker Compose (Recommended)

1. **Clone the repository**
   ```bash
   git clone https://github.com/your-org/meridian.git
   cd meridian
   ```

2. **Configure environment variables**
   ```bash
   cp .env.example .env
   ```
   Set at least `SESSION_SECRET` (and `ENCRYPTION_KEY` if you plan to store BYOK keys, 2FA secrets, or webhook secrets).

3. **Start the stack**
   ```bash
   docker compose up -d --build
   ```
   > **Note:** Database migrations run automatically via the dedicated `migrate` service before `app` starts (`service_completed_successfully`). You do **not** need to run `prisma migrate deploy` manually inside the `app` container.

4. **(Optional) Start the background worker**
   ```bash
   docker compose --profile worker up -d
   ```

5. **Open Meridian**
   Navigate to [http://localhost:3000](http://localhost:3000).

### Option 2: Local Development

1. **Install dependencies**
   ```bash
   npm install
   ```

2. **Start PostgreSQL and Redis** (locally or via Docker) and configure `.env`.

3. **Run migrations and seed the database**
   ```bash
   npx prisma migrate dev
   npm run db:seed
   ```

4. **Start the dev server**
   ```bash
   npm run dev
   ```

---

## Environment Variables

| Variable | Required | Default | Description |
| :--- | :---: | :--- | :--- |
| `DATABASE_URL` | Yes | — | PostgreSQL connection string. |
| `REDIS_URL` | Yes* | — | Redis connection string. (*Required when using `docker-compose.yml`.) |
| `SESSION_SECRET` | Yes | — | Secret used to sign session cookies. `docker-compose.yml` will fail to boot without it. |
| `ENCRYPTION_KEY` | Conditional | `""` | Required to encrypt/decrypt BYOK API keys, 2FA secrets, and webhook secrets. Optional for booting the container via Compose. |
| `COOKIE_SECURE` | No | `true` (prod) | Set to `false` only for local HTTP development if cookies are not persisting. |
| `ALLOW_PRIVATE_OLLAMA_URLS` | No | `false` | Allow connecting to Ollama instances on private/local network ranges. |
| `GEMINI_API_KEY` | No | — | Default server-side Google Gemini API key (optional if using BYOK). |
| `GEMINI_MODEL` | No | — | Default Gemini model identifier. |
| `POLLINATIONS_ENABLED` | No | `false` | Enable Pollinations AI provider integration. |
| `POLLINATIONS_MODEL` | No | — | Default Pollinations model identifier. |

---

## Roadmap

### Already Implemented
- [x] Full-text search via PostgreSQL `tsvector` + GIN indexes (with optional `pg_trgm`)
- [x] Outbound webhooks and bot tokens
- [x] Scheduled message delivery (`deliverAt`)
- [x] Mentions, saved items (`kind:saved`), and threaded conversations
- [x] TOTP Two-Factor Authentication (2FA) and invite/auth tokens
- [x] CSV and Markdown workspace exports

### Upcoming
- [ ] Expanded AI agent workflows and tool integrations
- [ ] Enhanced admin analytics and usage dashboards
- [ ] Additional third-party SSO / OIDC providers
- [ ] Mobile-optimized PWA notifications

---

## License

MIT — Copyright (c) 2026 Meridian Contributors. See [LICENSE](./LICENSE) for details.