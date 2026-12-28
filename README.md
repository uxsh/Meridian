# Meridian

Meridian is an open-source team workspace you can self-host with Docker. It includes team channels, threads, a task board with dependencies, shared documents, an inbox for reviewing AI drafts before they change tasks, and an append-only Postgres activity log.

## What works today

- **Channels and threads:** Workspace-wide channels with live Server-Sent Events (SSE) updates, edit/delete for authors and admins, unread tracking, and full message history stored in Postgres.
- **Task board:** Planned, in-progress, blocked, and done columns. Adding dependencies rejects cycles and updates downstream risk states (`NORMAL`, `AT_RISK`, `BLOCKED`).
- **Inbox proposals:** AI or fallback drafts are saved as pending items. Nothing changes tasks until a Member or Admin approves or edits and approves it.
- **Documents and search:** Store briefs and notes chunked in Postgres and search across documents and channel messages using case-insensitive substring matching.
- **Optional AI keys:** Admins can connect Gemini, OpenAI, Anthropic, or a local Ollama server. Without a key, a built-in fallback engine handles summaries and drafts. API keys are encrypted at rest with AES-256-GCM using `ENCRYPTION_KEY`.
- **Activity log:** Append-only rows in Postgres for user, agent, and system actions (no cryptographic hash chain or SOC 2 certification is claimed).
- **Roles:** Workspace `ADMIN`, `MEMBER`, and `VIEWER` roles enforced on routes and server loaders.

Current limits:
- Private channel creation is disabled until per-channel memberships are added. Existing `isPrivate = true` channels are hidden from queries and routes.
- Search uses substring matching, not vector embeddings or full-text ranking.
- Redis is optional; without it, background jobs, rate limiting, and SSE events fall back to in-process memory.

## Quick start (Docker Compose)

1. Copy the env template and fill in secrets:

   ```bash
   cp .env.example .env
   node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
   ```

   Set `SESSION_SECRET` (at least 32 characters) and optionally `ENCRYPTION_KEY` (64 hex chars or 32-byte base64) in `.env`.

2. Start Postgres, Redis, run migrations, and launch the app:

   ```bash
   docker compose up -d --build
   ```

3. Seed the sample workspace (optional, safe to re-run):

   ```bash
   npm run db:seed
   ```

4. Open `http://localhost:3000/login`.

To also run the separate BullMQ worker container:

```bash
docker compose --profile worker up -d --build
```

### HTTPS and cookies

`COOKIE_SECURE` controls the session cookie's `Secure` flag:
- Behind HTTPS in production, set `COOKIE_SECURE=true`.
- For plain HTTP local or LAN self-hosting, set `COOKIE_SECURE=false` (the default in `docker-compose.yml`).
- If left unset, the server checks `x-forwarded-proto` / request URL protocol and falls back to `NODE_ENV === "production"`.

## Local development

Requirements: Node.js 22+, npm, and Docker (optional if using demo mode).

```bash
npm install
cp .env.example .env
docker compose up -d postgres redis
npm run db:generate
npm run db:migrate
npm run db:seed
npm run dev
```

## Demo / sandbox mode

For a preview showcase without a database, leave `DATABASE_URL` empty or set `DEMO_MODE=true`.

In demo mode:
- Data is seeded in memory and resets when the server restarts or when someone clicks **Reset demo** (`POST /api/demo/reset`).
- Visitor API keys cannot be saved, deleted, or tested in `/w/[slug]/settings/ai`.
- `SESSION_SECRET` falls back to an ephemeral in-memory key if unset.

Demo accounts (password: `meridian-demo`):

| Email | Role |
| --- | --- |
| `alex@meridian.team` | Admin |
| `sam@meridian.team` | Member |
| `jules@meridian.team` | Viewer |

## Commands

```bash
npm run typecheck
npm run lint
npm test
npm run test:integration   # requires TEST_DATABASE_URL
npm run build
```

## License

MIT — see [LICENSE](LICENSE).
