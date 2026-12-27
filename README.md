# Meridian | Open-Source, Multi-Tenant AI Workspace for Teams 

Meridian is an open-source, multi-tenant **AI workspace** built with Next.js, TypeScript, Tailwind CSS, PostgreSQL, Prisma, Zod, Redis/BullMQ, and Server-Sent Events (SSE). It brings together real-time team channels and threads, task dependency management, shared documents, Bring-Your-Own-Key (BYOK) AI providers, human-approved proposals, and an append-only audit trail.

## Why Meridian?

Paid team-chat AI tiers lock your history behind 90-day walls, charge per-seat AI add-ons, and tie your data to a single model vendor. Meridian takes the opposite approach:

| Capability | Typical paid team-chat AI tier | Meridian (MIT, self-hosted) |
| --- | --- | --- |
| **Message history** | Truncated after 90 days on free plans | **Unlimited** history stored in your PostgreSQL database |
| **AI pricing** | Per-seat monthly AI paywalls | **Zero per-seat AI fees** — Bring Your Own Key (or run Ollama locally) |
| **Model choice** | Locked to bundled vendor models | **Provider-agnostic**: Gemini, OpenAI, Anthropic, Ollama, plus deterministic fallback |
| **Key storage** | Managed vendor billing | **Encrypted BYOK vault** (AES-256-GCM at rest per workspace) |
| **Workflow safety** | Unstructured chat bots or silent mutations | **Human-in-the-loop proposals** in `/inbox` — AI never mutates tasks directly |
| **Accountability** | Opaque or enterprise-only logs | **Append-only audit log** covering key changes, proposals, messages, and approvals |

## Security

- **Encryption at rest (AES-256-GCM):** Workspace API keys submitted in `/w/[slug]/settings/ai` are encrypted server-side with Node `crypto` AES-256-GCM using a 32-byte `ENCRYPTION_KEY`, random 12-byte IV, and 16-byte authentication tag. Plaintext keys are decrypted strictly in memory during server execution and are never returned to client components, written to logs, or stored in audit payloads.
- **Strict workspace session isolation:** All workspace loaders, API route handlers, and SSE streams resolve access from the signed `HttpOnly` session cookie and workspace membership (`ADMIN` / `MEMBER` / `VIEWER`), never from caller-supplied workspace IDs.
- **Deterministic fallback & untrusted context:** When no active BYOK key is configured (or when a provider times out or rate-limits), Meridian falls back cleanly to its deterministic proposal/summary engine. Source documents and chat messages are treated as untrusted data.
- **Audited key lifecycle:** Creating, rotating, updating, or deleting a workspace AI key records a metadata-only event (`AI_KEY_CONFIGURED`, `AI_KEY_ROTATED`, `AI_CONFIG_UPDATED`, `AI_KEY_DELETED`) in the append-only audit log.

## Run locally

Requirements: Node.js 24+, npm, and Docker Desktop with Compose. Run these commands from the repository root.

1. Install dependencies and create your local environment file:

   ```powershell
   npm install
   if (!(Test-Path .env)) { Copy-Item .env.example .env }
   ```

2. Open `.env` and configure:
   - `SESSION_SECRET`: a unique random value of at least 32 characters.
   - `ENCRYPTION_KEY`: a 32-byte key (64 hex characters or base64-encoded 32 bytes) used to encrypt workspace BYOK API keys. Generate one with:

     ```powershell
     node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
     ```

   - `DATABASE_URL` and `REDIS_URL`: pre-configured for the included Compose services.
   - `GEMINI_API_KEY` (optional/legacy): can stay blank for local development. Workspaces can configure their own provider keys at `/w/[slug]/settings/ai`, or run in deterministic fallback mode without any key.

3. Start PostgreSQL and Redis, then wait until both services report healthy:

   ```powershell
   docker compose up -d postgres redis
   docker compose ps
   ```

4. Generate the Prisma client, apply migrations, and seed the demo workspace:

   ```powershell
   npm run db:generate
   npm run db:migrate
   npm run db:seed
   ```

   The seed command reads `.env` itself and is safe to run repeatedly. It creates the demo workspace (`meridian`), sample tasks and dependencies, a launch brief, a `#general` channel with a starter thread, and a pending proposal.

5. Start Next.js and sign in:

   ```powershell
   npm run dev
   ```

   Open [http://localhost:3000/login](http://localhost:3000/login). Keep the dev-server terminal open to see request errors and `x-request-id` values.

### Configuring BYOK AI providers

Sign in as a workspace **Admin** and open `/w/meridian/settings/ai`:

1. Choose a provider: **Google Gemini**, **OpenAI**, **Anthropic**, or **Ollama (Self-hosted)**.
2. Enter the model name (and local base URL for Ollama, e.g. `http://localhost:11434` — no API key required for Ollama).
3. Paste your API key (for Gemini, OpenAI, or Anthropic) and click **Test Connection** to verify it live before saving.
4. Click **Save encrypted key**. Future visits show only masked status (`Configured ••••`); leave the key field blank when changing models to keep the stored key, enter a new key to rotate it, or click **Delete key** to revert to deterministic fallback mode.
5. View lightweight token estimates and recent provider calls directly below the form (no raw prompts or secrets are stored in `AiUsageLog`).

### Sign-in troubleshooting

The login route needs a reachable PostgreSQL database and the seeded demo user. If sign-in returns **Internal server error**:

1. Check the terminal running `npm run dev` for the underlying error.
2. Run `docker compose ps` and wait for PostgreSQL to show `healthy`.
3. Run `npm run db:migrate` and `npm run db:seed` from the repository root.
4. Confirm `.env` has the local `DATABASE_URL` and a `SESSION_SECRET` with at least 32 characters. Do not share secrets in logs or support messages.

Stop the local services with `docker compose down`. This preserves the named database volume for your next run.

## Demo accounts

All demo accounts use `meridian-demo` as the password.

| Email | Workspace role |
| --- | --- |
| `alex@meridian.team` | Admin |
| `sam@meridian.team` | Member |
| `jules@meridian.team` | Viewer |

## Workspace views

- `/login` — Sign in with session cookie authentication
- `/w/[slug]/overview` — Workspace metrics, task snapshot, launch brief, and recent signals
- `/w/[slug]/channels` — Workspace channels index (redirects to the first channel)
- `/w/[slug]/channels/[channelSlug]` — Real-time SSE channel feed, unlimited message history, slide-over threads, **Summarize thread**, and **Draft proposal from thread**
- `/w/[slug]/board` — Task board with dependency tracking and risk states
- `/w/[slug]/inbox` — Human-in-the-loop Agent inbox for reviewing, editing, and approving proposals
- `/w/[slug]/docs` — Shared source material ingestion and search
- `/w/[slug]/audit` — Append-only workspace audit log
- `/w/[slug]/settings/ai` — Admin-only BYOK provider vault, live connection test, and usage summary

## Useful commands

```powershell
npm run typecheck
npm run lint
npm test
npm run test:integration
npm run bench:search
npm run build
```

The PostgreSQL integration tests are enabled when `TEST_DATABASE_URL` points to a disposable PostgreSQL database. The search benchmark uses a synthetic local corpus and is not a production performance measurement.

## Containers

`docker-compose.yml` provides PostgreSQL and Redis. The Dockerfile's default target builds the self-hosted Next.js standalone server; use `docker build --target worker -t meridian-worker .` for the BullMQ worker. The in-process FIFO queue is suitable for local, single-process development only. Production workers should use `REDIS_URL`.

## License

Meridian is open-source software licensed under the [MIT License](LICENSE).
