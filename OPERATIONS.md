# Operating Replore

This is the day-to-day runbook. Deployment, environment variables and the
database baseline are covered in [`DEPLOY.md`](DEPLOY.md).

## Signals to watch

| Signal | Where | Healthy |
| --- | --- | --- |
| Page and API errors | Vercel logs | No sustained 5xx; isolated errors are normal |
| Quota failures | Response code `QUOTA_BACKEND_DOWN` | Rare and short; persistent means Redis is unreachable |
| GitHub budget | `GITHUB_BUSY` responses | Occasional at peak; sustained means the shared token is exhausted or rate limited |
| LLM budget | `GLOBAL_LLM_BUSY` | Occasional on busy days; the fallback provider covers overflow when configured |
| Cron | Vercel cron log for `/api/cron/daily` | HTTP 200 with `ok: true` once a day |
| Database size | Neon dashboard | Grows slowly; daily purge trims blobs, snapshots and telemetry |

## Daily checks

1. Confirm the cron ran. Vercel runs `/api/cron/daily` during the 01:00 UTC
   hour. You can also call it manually:

   ```bash
   curl -sS "https://YOUR_DEPLOYMENT/api/cron/daily" \
     -H "Authorization: Bearer $CRON_SECRET"
   ```

   A healthy response lists one `purgeCaches` task with `ok: true` and JSON
   counts for deleted blobs, indexes, insights and LLM call rows.

2. Load `/pricing` and one curated repository from the directory. The pricing
   limits must match `src/core/config/env.ts`; the repository must reach its
   overview without spending an AI extra.

3. Check the Vercel log for repeated `QUOTA_BACKEND_DOWN`, `GITHUB_BUSY` or
   `GLOBAL_LLM_BUSY` responses. A single occurrence is retryable; a cluster is
   an incident.

## Weekly maintenance

Warm the curated list so first visits stay fast and free:

```bash
pnpm tsx scripts/prewarm-curated.ts
```

The script skips repositories already indexed at their current head commit,
runs sequentially, and does not touch visitor quotas.

## What the daily job does

`purgeCaches` in `src/core/jobs/daily.ts` enforces storage ceilings:

- file bodies idle for 48 hours are deleted, then the remainder is trimmed to
  `CACHE_GLOBAL_MAX_MB` least-recently-used bytes;
- repository indexes keep the newest ready snapshot per repository, with a
  24-hour grace period, and failed snapshots older than a day are removed;
- the global snapshot count is capped at `MAX_INDEX_SNAPSHOTS`;
- insights for commits without a retained index are deleted;
- LLM telemetry older than `LLM_CALLS_RETENTION_DAYS` is deleted.

The newest snapshot per repository is never removed by the count or age rules.

## Failure matrix

| Symptom | Likely cause | Action |
| --- | --- | --- |
| Every quota route returns `QUOTA_BACKEND_DOWN` | Upstash Redis unreachable or credentials rotated | Check the Upstash dashboard and `UPSTASH_REDIS_REST_URL` / `UPSTASH_REDIS_REST_TOKEN`; redeploy after fixing |
| A repository opens but its overview does not | Index missing, stale or a provider error | Re-open the repository; check `/api/curated` and the open route logs |
| Repeated `GITHUB_BUSY` | Shared hourly GitHub budget exhausted | Wait for the next hour; check `GITHUB_HOURLY_CAP` and whether `GITHUB_SERVER_PAT` is still valid |
| Repeated `GITHUB_RATE_LIMITED` | Token missing, revoked or over its own limit | Rotate `GITHUB_SERVER_PAT`; visitors can still use their own token |
| Repeated `GLOBAL_LLM_BUSY` | Daily model cap reached | Wait for UTC midnight; raise `GLOBAL_LLM_DAILY_CAP_GEMINI` only with the provider quota in mind |
| `LLM_UNAVAILABLE` for one visitor | Their BYOK key was rejected | The visitor replaces the key in Settings; no server change needed |
| `ARCHIVE_TOO_LARGE` | Repository exceeds archive or uncompressed caps | Do not raise caps ad hoc; the repository is outside the free tier |
| `REPO_PRIVATE_UNSUPPORTED` | Private repository | Expected: Replore v1 is public-only, even with a BYOK GitHub token |
| Cron returns 401 | `CRON_SECRET` missing or mismatched | Set a 16+ character secret in Vercel and redeploy |

## Secret rotation

- **`COOKIE_SECRET`** — rotating it invalidates every anonymous cookie. Visitors
  get a fresh identity and a fresh daily allowance on their next request. Do
  this only for a suspected compromise.
- **`CRON_SECRET`** — update the Vercel environment variable and redeploy; the
  next scheduled run uses the new value.
- **`GITHUB_SERVER_PAT`** — replace the token, redeploy, then revoke the old
  token. The shared budget is unaffected because it is keyed by hour, not token.
- **`GEMINI_API_KEY` / `FALLBACK_API_KEY`** — replace and redeploy. Visitors
  using BYOK are unaffected.
- **Upstash and Neon credentials** — rotate in the provider console, update
  Vercel, and redeploy. Expect one bad window while old instances drain.

Never paste secret values into logs, issues or chat.

## Local verification before a release

```bash
pnpm typecheck
pnpm lint
pnpm test
pnpm build
CI=true pnpm test:e2e
```

`pnpm test:e2e` starts the production server on port 3000 and runs one
Chromium smoke test against static pages, so it needs no database or Redis.

## Rollback

Promote the previous healthy Vercel deployment. Migrations are additive; take a
Neon branch or snapshot before applying future schema changes. Rotating a secret
is not rolled back by a deployment rollback — restore the previous value
deliberately if needed.
