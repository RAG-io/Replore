# Friction log

Known limitations, rough edges and the workaround for each. This is the list to
check before calling something a regression.

## Access and repository coverage

- **Private repositories are not supported.** A visitor-supplied GitHub token
  raises rate limits but does not unlock private content; the API returns
  `REPO_PRIVATE_UNSUPPORTED`. Workaround: none in this release.
- **Very large repositories are rejected.** The archive, uncompressed-byte,
  file-count and tree caps in `src/core/config/env.ts` are deliberate. A
  repository above them is outside the free tier rather than a bug.
- **Anonymous browser identity is per browser.** Clearing cookies or local
  storage starts a new daily allowance. This is expected; per-network caps still
  apply.
- **Shared networks share a network budget.** Offices, schools and carrier NAT
  can present one public IP, so unrelated visitors may exhaust the per-network
  cap. The cookie cap still applies, and a BYOK Gemini key bypasses the
  per-network question and AI-extra caps.

## GitHub

- **The shared token has one hourly budget.** Anonymous traffic can reach
  `GITHUB_BUSY` at peak. Wait for the next hour or add a valid
  `GITHUB_SERVER_PAT`.
- **Canonical aliases cost one lookup on a cold cache.** `react/react` resolves
  to `facebook/react`; the answer is cached in Redis for 24 hours, so only the
  first visitor pays the GitHub request.
- **Unauthenticated callers see 60 requests per hour.** Without a token, the
  GitHub ceiling is low and shared with every other client on that IP.

## AI behavior

- **AI is optional for several surfaces.** Overviews, dependency diagrams and
  digests are deterministic. Only the AI overview summary and the system-design
  view call a model, and both consume an AI extra on a cache miss.
- **System design can fall back to a skeleton.** When the provider is
  unavailable or its output fails validation, the deterministic skeleton is
  shown and labelled as such. The AI extra is refunded on failure.
- **Citations are conservative.** A reference that cannot be verified against
  the loaded source is rendered as plain text. This can look like a missing
  link; it is intentional.
- **BYOK keys are per browser.** Settings stores them in localStorage and sends
  them only on the request that uses them. They are never written to the
  database, but they are also not synced across devices.
- **A rejected BYOK key fails that visitor's AI request.** The server does not
  silently fall back to the shared key when a visitor supplied their own, so a
  bad key is visible immediately instead of quietly spending shared quota.

## Interface

- **The command palette and keyboard shortcuts are desktop-first.** Mobile uses
  the bottom tab bar and the drawer.
- **Diagrams collapse shared sinks by default.** A module imported by at least
  60% of the other visible modules hides its incoming edges until “Show edges to
  shared” is pressed. This is a readability decision, not missing data.
- **The digest is text, not a download of the archive.** Large repositories are
  capped by files and bytes, and the response says when files were omitted.
- **`/r/owner/repo` exists for reserved owner names.** Normal share links use
  `/owner/repo`; the alias is an escape hatch and canonical metadata points back
  to the main path.

## Local development

- **Local Redis can see two loopback identities.** `::1` and
  `::ffff:127.0.0.1` hash differently, so localhost quota testing can appear to
  under-count. Use one family or reset Redis keys between runs.
- **`.env.local` is required for a real local run.** CI uses placeholder values
  and only builds static pages plus the browser smoke test.
- **The Playwright browser is a separate download.**
  `pnpm exec playwright install chromium` is needed once per machine and is run
  in CI.
- **Next.js is pinned.** Security advisories may recommend an upgrade; do not
  bump the major version without re-running the build, the unit suite and the
  browser smoke test.
