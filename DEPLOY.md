# Deploying Replore

Replore runs on Vercel (Next.js App Router) with Neon Postgres and Upstash
Redis. The repository parser uses WebAssembly grammars, so the server bundle
needs the tracing rules in `next.config.ts`.

## 1. Prerequisites

- Node 22 and pnpm 12.
- A Vercel account. The Hobby plan includes one daily cron and a 300-second
  function limit.
- A Neon Postgres database. Use the pooled connection string at runtime and the
  direct connection string for migrations.
- An Upstash Redis database with its REST URL and token.
- A GitHub token with public read-only access. No write or organisation scopes
  are needed.
- A Gemini API key, plus an optional OpenAI-compatible fallback provider.
- The repository connected to a Vercel project.

## 2. Environment variables

Start from [`.env.example`](.env.example). Set the same values for Production
and Preview in the Vercel project, except `NEXT_PUBLIC_APP_URL`, which must be
the https origin of that deployment. Never commit a real env file.

| Name | Required | Source |
| --- | --- | --- |
| `COOKIE_SECRET` | Yes | `openssl rand -base64 32` |
| `CRON_SECRET` | Yes | `openssl rand -hex 24` |
| `DATABASE_URL` | Yes | Neon pooled connection string |
| `DATABASE_URL_UNPOOLED` | Yes | Neon direct connection string |
| `UPSTASH_REDIS_REST_URL` | Yes | Upstash REST API |
| `UPSTASH_REDIS_REST_TOKEN` | Yes | Upstash REST API |
| `GITHUB_SERVER_PAT` | Yes | GitHub token settings |
| `GEMINI_API_KEY` | Yes | Google AI Studio |
| `GEMINI_MODEL` | Yes | Model name, for example `gemini-flash-lite-latest` |
| `FALLBACK_MODEL` | Yes | Fallback model name |
| `NEXT_PUBLIC_APP_URL` | Yes | Canonical https deployment URL |
| `FALLBACK_BASE_URL` | No | OpenAI-compatible endpoint |
| `FALLBACK_API_KEY` | No | Fallback provider console |
| `NEXT_PUBLIC_DEMO_VIDEO_URL` | No | Product video URL |

The numeric quota, breaker and indexing values have safe defaults in
`.env.example`. Change them only when the infrastructure budget changes.

After the first production deploy, submit `https://YOUR_DOMAIN/sitemap.xml` in
Google Search Console and Bing Webmaster Tools. Verify site ownership using the
method each tool offers; no application environment variable is required.

## 3. Pre-deploy checks

Run these from the repository root:

```bash
pnpm install --frozen-lockfile
pnpm typecheck
pnpm lint
pnpm test
pnpm build
```

Validate the production environment with the production values present in the
shell. The command prints only variable names and statuses:

```bash
pnpm check:env
```

It exits non-zero when a required value is missing, when `COOKIE_SECRET` is
shorter than 32 characters, when `CRON_SECRET` is shorter than 16, when
`NEXT_PUBLIC_APP_URL` is not https, when `DATABASE_URL` is not the pooled host,
or when `DATABASE_URL_UNPOOLED` is pooled or identical to `DATABASE_URL`.

## 4. Database baseline

The checked-in migration is `drizzle/0000_cool_absorbing_man.sql`. It creates
the five application tables and their indexes:

- `repo_index`
- `repo_insights`
- `file_blob_cache`
- `feedback`
- `llm_calls`

For a fresh Neon project, apply it with:

```bash
pnpm db:migrate
```

`db:migrate` runs `drizzle-kit migrate` with `DATABASE_URL_UNPOOLED`.
`drizzle.config.ts` refuses to start when that variable is missing, points at a
`-pooler` host, or equals `DATABASE_URL`.

Verify the tables before deploying:

```bash
psql "$DATABASE_URL_UNPOOLED" -c '\dt'
```

Expected: the five tables above plus Drizzle's migration journal. Do not use
`drizzle-kit push` against production.

If the database already contains these tables but has no
`drizzle.__drizzle_migrations` journal, compare the live schema with
`drizzle/0000_cool_absorbing_man.sql` before running anything. A database
created before migrations were tracked needs a deliberate baseline, not a blind
migrate.

## 5. Vercel project setup

1. Import the repository and keep the Next.js framework preset.
2. Set the Node.js version to 22.
3. Add the environment variables to Production and Preview.
4. Keep the build command `pnpm build`.
5. Deploy a preview first and run the verification below against it.
6. Promote the preview to production only after it is healthy.

`vercel.json` contains the daily cache-maintenance cron and explicit function
durations:

```json
{
  "crons": [{ "path": "/api/cron/daily", "schedule": "0 1 * * *" }],
  "functions": {
    "src/app/api/repos/[owner]/[repo]/open/route.ts": { "maxDuration": 300 },
    "src/app/api/chat/route.ts": { "maxDuration": 300 },
    "src/app/api/repos/[owner]/[repo]/digest/route.ts": { "maxDuration": 300 },
    "src/app/api/repos/[owner]/[repo]/diagram/system/route.ts": { "maxDuration": 120 },
    "src/app/api/repos/[owner]/[repo]/overview/ai/route.ts": { "maxDuration": 120 },
    "src/app/api/cron/daily/route.ts": { "maxDuration": 300 }
  }
}
```

On the Hobby plan the cron runs at most once per day in UTC, may start at any
point inside the 01:00 hour, and runs only against production deployments.
Schedule changes require a new deployment.

## 6. Deploy order

Run these in order. Do not skip the environment check or the database step.

1. **Set the production environment variables** in Vercel.
2. **Validate the environment.**
   ```bash
   pnpm check:env
   ```
   Stop if it exits non-zero.
3. **Apply migrations.**
   ```bash
   pnpm db:migrate
   ```
4. **Deploy.**
   ```bash
   vercel --prod
   ```
   Or push the release commit to the production branch.
5. **Confirm the cron endpoint is protected and reachable.**
   ```bash
   curl -i -X GET "https://YOUR_DEPLOYMENT/api/cron/daily" \
     -H "Authorization: Bearer $CRON_SECRET"
   ```
   Without the header the same route must return 401. A successful authorized
   call reports the cache-purge counts. Never paste the secret into logs or
   issue trackers.
6. **Warm the curated repositories against production.** Run this from a shell
   where the production database, Redis, GitHub and model values are exported:
   ```bash
   pnpm tsx scripts/prewarm-curated.ts
   ```
   The script skips repositories already indexed at their current head commit,
   runs sequentially with a pause, and does not touch visitor quota.
7. **Run the post-deploy smoke test.**
   ```bash
   pnpm verify:deploy https://YOUR_DEPLOYMENT
   ```
   To include the authorized cron call:
   ```bash
   pnpm verify:deploy https://YOUR_DEPLOYMENT --cron-secret "$CRON_SECRET"
   ```
   The command prints PASS/FAIL per check and exits non-zero on a failure. It
   never prints the cron secret.

## 7. Build and WASM tracing

`next build` must trace both the Tree-sitter runtime and the grammar binaries
into the open and chat routes. After a production build, list the traced files:

```bash
node -e "const fs=require('fs');const j=JSON.parse(fs.readFileSync('.next/server/app/api/repos/[owner]/[repo]/open/route.js.nft.json','utf8'));const wasm=j.files.filter(f=>/wasm/i.test(f));console.log(wasm.length);console.log(wasm.join('\n'))"
```

A healthy build includes `web-tree-sitter/tree-sitter.wasm` and the
`tree-sitter-wasms/out/*.wasm` grammars. The tracing globs live in
`next.config.ts`; do not remove them.

## 8. Post-deploy smoke test

`pnpm verify:deploy` checks:

- `GET /` returns 200.
- `GET /api/quota` returns the quota snapshot shape.
- `GET /api/curated` returns the curated items.
- `GET /robots.txt` and `GET /sitemap.xml` return 200 with one canonical host.
- CSP, HSTS, `X-Content-Type-Options` and frame protection are present.
- An unknown path returns the styled 404.
- A cross-origin `POST /api/feedback` returns 403.
- `GET /api/cron/daily` without a bearer returns 401.
- `POST /open` for one curated repository streams NDJSON to `ready` within 60
  seconds and prints the stage times.
- The same repository's `/overview` and `/graph` return 200.

Then open one curated repository in a browser, ask a question, open a citation,
generate a digest and open the system design. These are the flows a smoke test
cannot judge visually.

## 9. Rollback

1. Open the Vercel project's **Deployments** list.
2. Select the last known-good production deployment.
3. Choose **Promote to Production**, or run `vercel rollback`.
4. Re-run `pnpm verify:deploy https://YOUR_DEPLOYMENT`.

The application migrations are additive and the schema is shared by every
deployment. Do not drop tables to roll back code. If a migration itself must be
undone, restore the Neon branch or backup, then redeploy the previous commit.

Redis holds quotas, rate-limit buckets and cache entries. It is safe to clear
when diagnosing a bad cache, but every visitor becomes cold and quotas reset.
The daily cron recreates the normal state.

If a deploy causes sustained `QUOTA_BACKEND_DOWN`, `GITHUB_BUSY` or
`GLOBAL_LLM_BUSY` responses, roll back first and inspect logs afterwards.
