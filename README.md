# Replore

Replore turns any public GitHub repository into something you can read: a
source-checked overview, a file explorer, answers with line citations,
dependency and system diagrams, and a copy-ready digest. It is free, needs no
account, and runs on free-tier infrastructure.

## What it does

- **Overview** — languages, tech stack, workspace packages, entry points,
  largest files, most-imported modules and an optional AI summary whose paths
  must exist in the repository tree.
- **Chat** — ask questions about the code. Every citation is checked against
  the source lines that were actually loaded; unchecked references are
  downgraded to plain text instead of linking to code that does not exist.
- **Files** — browse the prepared index with syntax highlighting, symbol
  outlines and line-number links.
- **Diagram** — a deterministic dependency graph and a high-level system view.
  Internal imports come from Tree-sitter parsing, not an LLM. Shared "sink"
  modules are collapsed by default so the graph stays readable.
- **Digest** — one text file of the repository's key files, sized to a token
  budget and ready to paste into an AI assistant. Digests are built without AI.

Replore indexes **public repositories only**. It has no accounts, no OAuth and
no private-repository access.

## Stack

- Next.js 16 (App Router) and React 19
- TypeScript, Zod at every boundary
- Tailwind CSS v4 plus a token-based design system
- Neon Postgres (Drizzle ORM) and Upstash Redis
- Tree-sitter WASM for parsing; Shiki for highlighting
- Google Gemini as the primary model, with an optional OpenAI-compatible
  fallback

## Local setup

Requirements: Node.js 22+, pnpm 12+, a Neon database, an Upstash Redis
database, and a Gemini API key. A GitHub token is strongly recommended.

```bash
pnpm install
cp .env.example .env.local   # then fill in the values
pnpm exec drizzle-kit migrate
pnpm dev
```

Open `http://localhost:3000`. Full environment descriptions, migration and
deployment steps live in [`DEPLOY.md`](DEPLOY.md).

## Quotas

Every visitor gets an anonymous, signed cookie and a daily allowance that
resets at 00:00 UTC. Limits are configuration, not constants: see
`src/core/config/limits.ts` and `src/core/config/env.ts`. The pricing page reads
the same values, so it cannot drift from enforcement.

Network-wide caps key on a hash of the client IP and are enforced behind the
platform edge. A visitor can supply their own Gemini or GitHub key in Settings
(BYOK); keys stay in browser localStorage and are sent only on the request that
uses them.

## Scripts

```bash
pnpm dev          # development server
pnpm build        # production build
pnpm start        # serve the production build
pnpm typecheck    # tsc --noEmit
pnpm lint         # eslint
pnpm test         # vitest unit and route tests
pnpm test:e2e     # Playwright browser smoke test
```

Useful one-off scripts live in `scripts/`, including `prewarm-curated.ts` for
warming the curated directory and `eval/eval-digest.ts` for digest quality
checks.

## Project layout

```text
src/app/          routes, API handlers, metadata
src/components/   app shell, landing pages, repository views
src/core/         analysis, chat, digest, GitHub, indexer, LLM, quota
src/lib/          browser-facing helpers and shared copy
tests/            Vitest suites and fixtures
e2e/              Playwright smoke test
```

## Documentation

- [`DEPLOY.md`](DEPLOY.md) — environment, migrations, Vercel, prewarming and
  production checks
- [`OPERATIONS.md`](OPERATIONS.md) — day-to-day runbook and failure handling
- [`FRICTION_LOG.md`](FRICTION_LOG.md) — known limitations and operator
  workarounds
- [`DESIGN.md`](DESIGN.md) — product and interaction design
- [`PROTOCOL.md`](PROTOCOL.md) — NDJSON chat stream protocol
