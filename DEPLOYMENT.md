# Meridian Deployment Guide (Vercel + Neon Postgres)

This guide walks you through hosting **Meridian** with automatic GitHub deploys on **Vercel**—starting in **zero-cost Sandbox mode** for your resume demo, with a clean upgrade path to **Neon (Serverless Postgres)** whenever you want persistent data.

Every push to `main` automatically triggers a new Vercel deployment, and every pull request runs the GitHub Actions CI check first.

---

## Architecture at a Glance

- **Hosting**: Vercel (standard Next.js serverless routing—no persistent `server.ts` or background `worker.ts` needed).
- **Region**: Singapore (`sin1` in `vercel.json`) paired with Neon AWS Asia Pacific / Singapore (`ap-southeast-1`) for fast loads.
- **Database Strategy**:
  - **Phase A (Day 1 — Resume Demo)**: `DEMO_MODE=true` runs the pre-populated in-memory sandbox with zero database setup and instant startup.
  - **Phase B (Upgrade — Persistent Data)**: `DEMO_MODE=false` connects to Neon Serverless Postgres using pooled runtime queries (`DATABASE_URL`) and direct migration connections (`DIRECT_URL`).
- **Realtime & Background Jobs**:
  - SSE event streaming runs on Node.js serverless with a clean 55-second reconnect cycle (no WebSocket server required).
  - When `REDIS_URL` is unset on Vercel, background jobs execute safely inline inside the request instead of being dropped after returning.
- **AI Safety**:
  - All API keys stay strictly server-side (never `NEXT_PUBLIC_`).
  - Missing optional AI keys never break builds or cold-start routes—Meridian cleanly falls back to its built-in deterministic draft engine.
  - Local-only Ollama URLs are automatically disabled on Vercel unless you explicitly opt in.

---

## Step 1: Deploy to Vercel from GitHub (Sandbox Mode First)

1. Make sure your latest changes are pushed to your GitHub repository (`main` branch).
2. Go to [vercel.com/new](https://vercel.com/new) and sign in with GitHub.
3. Import your `Meridian` repository.
4. Confirm the build settings (Vercel reads `vercel.json` automatically):
   - **Framework Preset**: `Next.js`
   - **Build Command**: `prisma generate && next build`
   - **Install Command**: default (`npm install` or `bun install`)
   - **Output Directory**: default
5. Expand **Environment Variables** and add these **2 variables** for Day 1 Sandbox mode:

| Variable | Value | Notes |
| --- | --- | --- |
| `DEMO_MODE` | `true` | Runs the pre-seeded in-memory demo workspace (no DB required) |
| `SESSION_SECRET` | `<32+ random chars>` | **Required on Vercel even in Sandbox mode** so login sessions stay valid across serverless instances |

To generate a strong `SESSION_SECRET` locally:

```bash
openssl rand -hex 32
```

6. Click **Deploy**. In ~1–2 minutes, Vercel gives you your live URL (e.g., `https://your-project.vercel.app`) to put on your resume!

### Automatic Updates from GitHub

Vercel automatically links your GitHub repository:
- **Push to `main`** → automatically rebuilds and updates your live production URL.
- **Open a Pull Request** → automatically creates an isolated preview URL and runs `.github/workflows/ci.yml` (`prisma generate`, `typecheck`, `lint`, `test`, `build`).

> **Note on Sandbox state**: In Sandbox mode (`DEMO_MODE=true`), edits made in the workspace live in serverless memory and reset on cold starts or redeploys. Demo login accounts all use password `meridian-demo` (e.g., `alex@meridian.team` as Admin, `sam@meridian.team` as Member, `jules@meridian.team` as Viewer).

---

## Step 2: Optional Gemini API Key & Quota Safety

Meridian works out of the box with **no AI API key** (using its built-in deterministic backup engine). If you want live Gemini responses on your hosted demo:

1. Create a Gemini API key in [Google AI Studio](https://aistudio.google.com/).
2. Add it in **Vercel → Project Settings → Environment Variables** (server-side only—never prefix with `NEXT_PUBLIC_`):

| Variable | Value | Notes |
| --- | --- | --- |
| `GEMINI_API_KEY` | `AIza...` | Optional; strictly server-side |
| `GEMINI_MODEL` | *(leave blank or set a specific model)* | Blank auto-discovers the best available model for your key |
| `POLLINATIONS_ENABLED` | `false` | Optional; set `false` to ensure explicit Gemini or deterministic backup is used |

### Quota Safety Checklist

- Keep `DEMO_MODE=true` when you don't want visitors saving custom BYOK keys (saving/testing keys in Settings → AI is blocked in demo mode).
- Built-in per-workspace rate limits protect proposal generation, thread summaries, and connection tests.
- Set a spending limit or usage cap in your Google Cloud / AI Studio billing console before publishing your resume link widely.
- **Never** commit `.env` or paste API keys into GitHub or client-side code.
- Local Ollama (`http://localhost:11434`) is automatically blocked on Vercel so requests never hang trying to call loopback.

---

## Step 3: Upgrade Later to Neon (Serverless Postgres)

When you are ready for persistent data across all visitors and serverless instances:

### 3.1 Create the Neon Database

1. Sign in at [neon.tech](https://neon.tech) and click **New Project**.
2. Choose a region close to your Vercel region (`sin1` in `vercel.json`):
   - **Recommended**: `AWS Asia Pacific (Singapore) / ap-southeast-1`
3. Open **Connection Details** in your Neon dashboard and copy **both** URLs:
   - **Pooled connection** (hostname includes `-pooler`) → use for `DATABASE_URL`
   - **Direct connection** (unpooled hostname, no `-pooler`) → use for `DIRECT_URL`

### 3.2 Add Database & Encryption Env Vars in Vercel

Go to **Vercel → Project Settings → Environment Variables** and update:

| Variable | Value |
| --- | --- |
| `DEMO_MODE` | `false` |
| `DATABASE_URL` | `postgresql://...@...-pooler.ap-southeast-1.aws.neon.tech/neondb?sslmode=require` |
| `DIRECT_URL` | `postgresql://...@....ap-southeast-1.aws.neon.tech/neondb?sslmode=require` |
| `SESSION_SECRET` | `<keep your 32+ char secret>` |
| `ENCRYPTION_KEY` | `<64 hex chars from openssl rand -hex 32>` |
| `COOKIE_SECURE` | `true` |

Generate `ENCRYPTION_KEY` (used to encrypt saved BYOK AI keys, TOTP secrets, and webhook signing secrets):

```bash
openssl rand -hex 32
```

### 3.3 Apply Migrations & Seed Demo Data

From your local terminal (pointing temporarily at your Neon database—do **not** commit these URLs):

```bash
export DATABASE_URL="postgresql://...pooler...?sslmode=require"
export DIRECT_URL="postgresql://...direct...?sslmode=require"

# Apply all Prisma migrations using DIRECT_URL
npx prisma migrate deploy

# Seed the Meridian demo workspace and accounts
npx tsx prisma/seed.ts
```

After running migrations and seed, trigger a redeploy in Vercel (**Deployments → Redeploy**). Your app now persists all changes in Neon Postgres!

> **Optional pgvector tip**: If you enable the `vector` extension in Neon (`CREATE EXTENSION IF NOT EXISTS vector;`), `/api/health` will report `capabilities.pgvector: true`. Without it, Meridian gracefully uses fast keyword/hybrid fallback search.

---

## Step 4: Full Environment Variable Reference

Never prefix private secrets with `NEXT_PUBLIC_`.

### Core & Database

| Variable | Sandbox Demo | Neon Production | Description |
| --- | --- | --- | --- |
| `DEMO_MODE` | `true` (Required) | `false` (Required) | Enables zero-DB in-memory sandbox when `true` |
| `SESSION_SECRET` | Required | Required | 32+ char secret signing session cookies |
| `DATABASE_URL` | Leave unset | Required | Neon **pooled** Postgres URL (`-pooler`) |
| `DIRECT_URL` | Leave unset | Required | Neon **direct** Postgres URL for `prisma migrate deploy` |
| `ENCRYPTION_KEY` | Leave unset | Required for BYOK/2FA | 32-byte key (64 hex chars or base64) for AES-256-GCM vault |
| `ENCRYPTION_KEY_VERSION` | Optional (`1`) | Optional (`1`) | Active key version for zero-downtime key rotation |
| `ENCRYPTION_KEYS_PREVIOUS` | Optional | Optional | Previous keys (`1:<key>,2:<key>` or JSON map) |
| `COOKIE_SECURE` | Auto (`true` on HTTPS) | `true` | Forces `Secure` flag on session cookies |

### AI Providers (All Optional & Server-Side Only)

| Variable | Description |
| --- | --- |
| `GEMINI_API_KEY` | Optional Gemini API key (never `NEXT_PUBLIC_`) |
| `GEMINI_MODEL` | Optional Gemini model override |
| `OPENAI_MODEL` | Default model override for OpenAI BYOK |
| `ANTHROPIC_MODEL` | Default model override for Anthropic BYOK |
| `POLLINATIONS_ENABLED` | Set `false` to disable Pollinations in demo mode |
| `POLLINATIONS_MODEL` | Optional Pollinations model override |
| `EMBEDDING_PROVIDER` | Optional embedding provider override |
| `EMBEDDING_MODEL` | Optional embedding model override |
| `OLLAMA_MODEL` | Default model for self-hosted Docker Ollama (disabled on Vercel) |
| `ALLOW_PRIVATE_OLLAMA_URLS` | Only for self-hosted private networks; keep `false` on Vercel |

### Optional Scaling (Not Required on Vercel)

| Variable | Description |
| --- | --- |
| `REDIS_URL` | Optional Redis URL for multi-instance pub/sub & BullMQ worker |
| `REALTIME_WS_ENABLED` | `true` only on persistent Node hosts running `npm run start:ws` |
| `NEXT_PUBLIC_REALTIME_WS_ENABLED` | Browser flag matching `REALTIME_WS_ENABLED` (keep unset on Vercel) |
| `S3_BUCKET`, `S3_REGION`, `S3_ENDPOINT`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY`, `S3_FORCE_PATH_STYLE` | Optional S3-compatible object storage for uploaded documents |

---

## Step 5: Custom Domain & HTTPS Setup on Vercel

1. In Vercel, open your project → **Settings → Domains**.
2. Enter your domain (e.g., `meridian.yourdomain.com` or your apex domain `yourdomain.com`) and click **Add**.
3. Add the DNS record Vercel shows in your domain registrar (Cloudflare, Namecheap, GoDaddy, etc.):
   - **Subdomain (`meridian.yourdomain.com`)**: `CNAME` record pointing to `cname.vercel-dns.com`.
   - **Apex (`yourdomain.com`)**: `A` record pointing to `76.76.21.21` (plus `CNAME` for `www` if desired).
4. Wait for DNS propagation (usually 2–15 minutes). Vercel automatically issues and renews the **HTTPS/SSL certificate**.
5. Set `COOKIE_SECURE=true` in Vercel Environment Variables if you switched from `.vercel.app` to a custom domain.

---

## Step 6: Self-Hosting with Docker (Alternative Option)

If you ever want to run Meridian with a persistent WebSocket server, Redis, and background worker using Docker:

```bash
cp .env.example .env
# Fill in SESSION_SECRET (and ENCRYPTION_KEY if using BYOK/2FA)
docker compose up --build
```

The included multi-stage `Dockerfile` matches the `builder`, `runner`, and `worker` targets in `docker-compose.yml`. To also run the BullMQ background worker:

```bash
docker compose --profile worker up --build
```

---

## Step 7: GitHub CI Workflow

The repository includes `.github/workflows/ci.yml`, which automatically runs on every push and pull request to `main`:
1. Installs dependencies (`npm ci` when `package-lock.json` is present, otherwise `npm install`)
2. Runs `npx prisma generate`
3. Runs `npm run typecheck` (`tsc --noEmit`)
4. Runs `npm run lint` (ESLint)
5. Runs `npm test` (Vitest unit suite)
6. Runs `npm run build` (`prisma generate && next build`)

No secrets are required for CI to pass. You can optionally enable branch protection on `main` in GitHub (**Settings → Branches**) to require the `verify` check before merging.

---

## Step 8: Post-Deploy Verification Checklist

After deploying (in a **fresh incognito window**), verify:

- [ ] **Health check**: `GET https://<your-domain>/api/health` returns `200 OK` with `"ok": true` and `"mode": "sandbox"` (or `"mode": "production"` once connected to Neon).
- [ ] **Landing page**: Loads instantly on desktop and mobile; theme toggle works; **Try** showcase scrolls smoothly without overlap or URL hash changes.
- [ ] **Demo sign-in**: Open `/login`, sign in with `alex@meridian.team` / `meridian-demo`, and confirm you stay signed in across page refreshes.
- [ ] **Core workspace routes**: Visit `/w/meridian/overview`, `/w/meridian/channels/general`, `/w/meridian/docs`, `/w/meridian/board`, and `/w/meridian/inbox`—zero 500 errors or broken layouts.
- [ ] **Task create/update without due date**: Create a task without a due date on the Board, move its status, and confirm it updates cleanly without errors.
- [ ] **AI fallback & safety**: Draft a proposal in Inbox; confirm it generates smoothly via Gemini (if configured) or the built-in backup engine (if unconfigured), and confirm Ollama cannot be enabled on Vercel.
- [ ] **GitHub auto-deploy**: Push a small commit to `main` and verify Vercel automatically builds and promotes the update.
- [ ] **Neon persistence (after upgrade)**: Create a task, wait for a redeploy or fresh session, and confirm the task persists in Neon Postgres.
