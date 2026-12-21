# Meridian | Multi-tenant AI operating system for teams

Meridian is a multi-tenant operating system for team work: task dependencies,
shared source material, human-approved AI proposals, and an append-only audit
trail in one considered workspace.

## Run locally

Requirements: Node.js 24+, npm, and Docker Desktop with Compose. Run these
commands from the repository root.

1. Install dependencies and create your local environment file:

   ```powershell
   npm install
   if (!(Test-Path .env)) { Copy-Item .env.example .env }
   ```

2. Open `.env`. Set `SESSION_SECRET` to a unique random value of at least 32
   characters. The example database and Redis URLs are configured for the
   included Compose services. `GEMINI_API_KEY` can remain empty for local
   development.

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

   The seed command reads `.env` itself and is safe to run repeatedly.

5. Start Next.js and sign in:

   ```powershell
   npm run dev
   ```

   Open [http://localhost:3000/login](http://localhost:3000/login). The demo
   credentials are listed below. Keep the dev-server terminal open to see
   request errors and `x-request-id` values.

`GEMINI_API_KEY` is the only AI setting required to enable Gemini. Without it,
proposals use the deterministic fallback. Meridian discovers available models;
an optional `GEMINI_MODEL` is only a preference, and unavailable or retired
models are skipped or replaced automatically.

### Sign-in troubleshooting

The login route needs a reachable PostgreSQL database and the seeded demo user.
If sign-in returns **Internal server error**:

1. Check the terminal running `npm run dev` for the underlying error.
2. Run `docker compose ps` and wait for PostgreSQL to show `healthy`.
3. Run `npm run db:migrate` and `npm run db:seed` from the repository root.
4. Confirm `.env` has the local `DATABASE_URL` and a `SESSION_SECRET` with at
   least 32 characters. Do not share the secret in logs or support messages.

Gemini is not involved in login; its key can be blank.

Stop the local services with `docker compose down`. This preserves the named
database volume for your next run.

## Demo accounts

All demo accounts use `meridian-demo` as the password.

| Email | Workspace role |
| --- | --- |
| `alex@meridian.team` | Admin |
| `sam@meridian.team` | Member |
| `jules@meridian.team` | Viewer |

Seed data is safe to run more than once.

## Useful commands

```powershell
npm run typecheck
npm run lint
npm test
npm run test:integration
npm run bench:search
npm run build
```

The PostgreSQL integration tests are enabled when `TEST_DATABASE_URL` points to
a disposable PostgreSQL database. The search benchmark uses a synthetic local
corpus and is not a production performance measurement.

## Containers

`docker-compose.yml` provides PostgreSQL and Redis. The Dockerfile's default
target builds the self-hosted Next.js standalone server; use
`docker build --target worker -t meridian-worker .` for the BullMQ worker.
The in-process FIFO queue is suitable for local, single-process development
only. Production workers should use `REDIS_URL`.

## Workspace views

- `/login`
- `/w/[slug]/overview`
- `/w/[slug]/board`
- `/w/[slug]/inbox`
- `/w/[slug]/docs`
- `/w/[slug]/audit`

All workspace loaders, route handlers, and event streams resolve workspace
access from the signed session and membership, never from a caller-supplied
workspace ID.
