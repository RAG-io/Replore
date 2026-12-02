# Deploying Replore

Replore runs on Vercel (Next.js App Router) with a Neon Postgres database and
Upstash Redis. The repository parser uses WebAssembly grammars, so the server
bundle needs the tracing rules already defined in `next.config.ts`.

## 1. Prerequisites

- A Vercel account on the Hobby plan (preview deployments and one daily cron).
- A Neon Postgres database (pooled URL for the app, unpooled URL for migrations).
- An Upstash Redis database with its REST URL and token.
- A GitHub fine-grained or classic token with public read-only access.
- A Gemini API key, and optionally an OpenAI-compatible fallback provider.
- The repository connected to a Vercel project.

## 2. Environment variables

Set these for Production and Preview. Values are never printed by the app.

| Name | Required | Notes |
| --- | --- | --- |
| `COOKIE_SECRET` | Yes | At least 32 random characters. Production rejects the development placeholder. |
| `DATABASE_URL` | Yes | Neon pooled connection string used by the app. |
| `DATABASE_URL_UNPOOLED` | Yes | Direct Neon connection used by migrations and `drizzle-kit`. |
| `UPSTASH_REDIS_REST_URL` | Yes | Upstash REST endpoint. |
| `UPSTASH_REDIS_REST_TOKEN` | Yes | Upstash REST token. |
| `GITHUB_SERVER_PAT` | Yes | Shared token for public repository reads. |
| `GEMINI_API_KEY` | Yes | Primary generation provider. |
| `FALLBACK_BASE_URL` | No | OpenAI-compatible endpoint. Defaults to Groq. |
| `FALLBACK_API_KEY` | No | Enables the fallback provider when set. |
| `FALLBACK_MODEL` | No | Fallback model name. |
| `CRON_SECRET` | Yes | At least 16 random characters. Vercel sends it as a bearer token to the cron route. |
| `NEXT_PUBLIC_APP_URL` | Yes | Canonical app origin, for example `https://your-project.vercel.app`. |
| `REPOS_PER_DAY` | No | Per-visitor daily distinct repository limit. Default `3`. |
| `QUESTIONS_PER_DAY` | No | Per-visitor daily question limit. Default `15`. |
| `AI_EXTRAS_PER_DAY` | No | Per-visitor daily AI summary limit. Default `6`. |
| `DIGESTS_PER_DAY` | No | Per-visitor daily digest limit. Default `10`. |
| `IP_REPOS_PER_DAY` | No | Per-network daily distinct repository limit. Default `6`. |
| `IP_QUESTIONS_PER_DAY` | No | Per-network daily question limit (shared across cookies). Default `30`. |
| `IP_AI_EXTRAS_PER_DAY` | No | Per-network daily AI extra limit. Default `10`. |
| `IP_DIGESTS_PER_DAY` | No | Per-network daily digest limit. Default `30`. |
| `GITHUB_HOURLY_CAP` | No | Shared hourly GitHub operation budget. Default `3500`. |

Quota limits apply per browser and per network. A visitor key supplied in
Settings bypasses the per-network question and AI-extra caps, while repository,
digest and cache budgets still apply.

## Launch defaults and the NAT tradeoff

The launch defaults are `IP_REPOS_PER_DAY=6`, `IP_QUESTIONS_PER_DAY=30`,
`IP_AI_EXTRAS_PER_DAY=10` and `IP_DIGESTS_PER_DAY=30`. These are deliberately
lower than the early defaults because per-network limits key on the client IP.
Behind carrier-grade NAT, offices, schools and shared mobile networks many
people present the same public address, so a network-wide budget can be reached
by unrelated visitors. The cookie-scoped limits still apply per browser, and a
visitor who supplies their own Gemini key in Settings bypasses the per-network
question and AI-extra caps as the escape hatch. Repository, digest and cache
budgets still apply to BYOK visitors.

The full list, including indexing and global breaker limits, is validated in
`src/core/config/env.ts`. Leave optional tuning values unset to use those
defaults.

### Client IP and the edge proxy

Per-network limits key on a hash of the client address. Vercel's edge sets
`x-vercel-id` and `x-vercel-forwarded-for`, so `resolveActor` trusts
`x-real-ip` only when those platform markers are present, then uses the first
`x-vercel-forwarded-for` or `x-forwarded-for` hop, and finally `127.0.0.1` when
no address header exists. A client-supplied `x-real-ip` without the platform
marker is ignored, so it cannot pick a fresh network bucket.

Both address headers are client-controlled when the app is reachable directly.
The per-network caps are only meaningful behind the platform edge: keep the
deployment on Vercel (or another proxy that overwrites both markers and the
address headers) and do not put a proxy in front that appends to a
visitor-supplied `x-forwarded-for`. Local `next dev` derives `x-forwarded-for`
from the socket, which is why `::1` and `::ffff:127.0.0.1` appear as separate
identities during local testing.

## 3. Database baseline

The checked-in migration is `drizzle/0000_cool_absorbing_man.sql`. It creates
the five application tables and their indexes:

- `repo_index`
- `repo_insights`
- `file_blob_cache`
- `feedback`
- `llm_calls`

For a fresh Neon project, run the migration from the repository root with the
unpooled connection available:

```bash
pnpm exec drizzle-kit migrate
```

`drizzle.config.ts` reads `.env.local` for local work and also honors process
environment variables, so the same command works in a CI or one-off shell when
`DATABASE_URL_UNPOOLED` (or `DATABASE_URL`) is set.

Verify the baseline before deploying:

```bash
psql "$DATABASE_URL_UNPOOLED" -c '\dt'
```

Expected tables are the five listed above plus Drizzle's migration journal.
Do not use `drizzle-kit push` against the production database.

## 4. Vercel project setup

1. Import the repository into Vercel and keep the framework preset as Next.js.
2. Add the environment variables from the environment section to Production and Preview.
3. Keep the default build command (`pnpm build`) and output settings.
4. Deploy a preview first and confirm the checks in the verification section.
5. Promote the preview to production only after the preview is healthy.

`vercel.json` contains the daily job:

```json
{ "crons": [{ "path": "/api/cron/daily", "schedule": "0 1 * * *" }] }
```

On the Hobby plan the job runs at most once per day in UTC, may start at any
point inside the 01:00 hour, and runs only against production deployments.
Changes to the schedule require a new deployment.

## 5. Curated repository prewarm

The directory page shows a fixed curated list defined in
`src/core/config/curated.ts`. Opening a curated repository whose ready index
matches the current head commit consumes no repository quota, so warming the
list after a deploy keeps the first visit fast and free.

Run the prewarm script once after deploy and weekly thereafter:

```bash
pnpm tsx scripts/prewarm-curated.ts
```

For each curated repository it opens the repository, generates the overview
summary, and generates the system design using server credentials. Repositories
that are already ready for the current head commit are skipped. The script runs
sequentially with a three second pause between repositories and prints the
status, latency, and LLM requests used for each one. It does not touch visitor
quota.

The daily cron remains the cache maintenance job. It accepts `GET` or `POST`
with `Authorization: Bearer $CRON_SECRET` and fails closed when the secret is
unset or wrong:

```bash
curl -i -X GET "https://YOUR_DEPLOYMENT/api/cron/daily" \
  -H "Authorization: Bearer $CRON_SECRET"
```

Do not paste the secret into logs or issue trackers. A successful response
reports the cache purge counts. Vercel also sends the same bearer token on
scheduled runs.

## 6. Production checks

### Build and local production server

```bash
pnpm typecheck
pnpm lint
pnpm test
pnpm build
pnpm start
```

`next build` may print a security-upgrade recommendation for the pinned Next.js
version and stop once; re-running the same command completes the build. Report
that recommendation rather than hiding it.

### WASM tracing

The open route must include the tree-sitter grammars in its serverless bundle:

```bash
node -e "const fs=require('fs');const j=JSON.parse(fs.readFileSync('.next/server/app/api/repos/[owner]/[repo]/open/route.js.nft.json','utf8'));const wasm=j.files.filter(f=>/wasm/i.test(f));console.log(wasm.length);console.log(wasm.slice(0,5).join('\n'))"
```

A healthy build lists both `web-tree-sitter/tree-sitter.wasm` and the
`tree-sitter-wasms/out/*.wasm` grammars.

### Index a repository

With the local production server running:

```bash
curl -sS -X POST http://localhost:3000/api/repos/vercel/ms/open
```

The response is newline-delimited JSON. A healthy run ends with a `ready` event
containing the resolved commit SHA and a fresh quota snapshot. A small repository
such as `vercel/ms` proves that the WASM parser loaded and parsed source files.

### Curated readiness and overview

```bash
curl -sS "http://localhost:3000/api/curated"
curl -sS "http://localhost:3000/colinhacks/zod/overview"
```

The overview response is deterministic for a commit SHA and never calls the
language model. The AI summary route is separate and fails soft when its quota
or provider is unavailable.

## 7. Operational notes

- Repository indexes are shared by commit SHA. Re-opening the same repository
  on the same day does not consume another repository slot.
- Cached indexes are rebuilt when `INDEX_VERSION` changes.
- A curated repository with a ready index at the current head commit opens
  without consuming a repository slot or a per-network repository unit. A cold
  or stale curated repository charges normally.
- If Redis is unavailable, quota-dependent routes fail closed with a retryable
  message rather than bypassing limits.
- If the database is cold, the first request can take several seconds; the open
  flow shows a waking message instead of failing immediately.

## 8. Rollback

Vercel keeps prior deployments. Promote the last healthy deployment if a release
causes errors. Database migrations are additive in the baseline; take a Neon
branch or snapshot before applying future schema changes.
