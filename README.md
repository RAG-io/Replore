<p align="center">
  <img src=".github/assets/logo.svg" width="200" alt="Replore logo" />
</p>

<h1 align="center">Replore</h1>

<p align="center">
  Understand any public GitHub repository, with answers you can verify.<br />
  <strong>Free. No sign-up.</strong>
</p>

<p align="center">
  <img src="https://github.com/RAG-io/Replore/actions/workflows/ci.yml/badge.svg" alt="CI status" />
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-2ea44f" alt="MIT license" /></a>
  <a href="https://nextjs.org"><img src="https://img.shields.io/badge/Next.js-16-000000?logo=nextdotjs" alt="Next.js 16" /></a>
  <a href="tsconfig.json"><img src="https://img.shields.io/badge/TypeScript-strict-3178c6?logo=typescript&amp;logoColor=white" alt="TypeScript strict" /></a>
  <img src="https://img.shields.io/badge/sign--up-not%20required-ff6a3d" alt="No sign-up required" />
</p>

<p align="center">
  <a href="#live-demo">Live demo</a> ·
  <a href="DEPLOY.md">Deploy guide</a> ·
  <a href="OPERATIONS.md">Operations</a> ·
  <a href="PROTOCOL.md">Protocol</a>
</p>

<a name="live-demo"></a>

### [Open the app ->](https://replor.vercel.app)

## What is Replore?

Replore turns a public GitHub repository into a set of views you can inspect
instead of guessing: a source-backed overview, a searchable file index, answers
with line-level citations, dependency and system diagrams, and a copy-ready
digest.

It is a free web application with no account, no OAuth and no private-repository
access. A signed anonymous cookie carries your daily allowance. Deterministic
views are computed from the repository tree and parsed source. AI-generated and
AI-assisted views are labelled, and every citation is checked against the source
lines that were actually loaded before it becomes a link.

## Features

- **Overview** — **Deterministic** facts (languages, packages, entry points,
  largest files, most-imported modules) plus an **AI-generated** summary whose
  file paths must exist in the repository tree.
- **Chat** — **AI-generated** answers over selected repository files. Citation
  paths and line ranges are checked against the loaded source; unchecked
  references are downgraded to plain text.
- **Files** — **Deterministic** browsing of the prepared index with syntax
  highlighting, symbol outlines and line-number links.
- **Diagram** — a **Deterministic** dependency graph built from parsed internal
  imports, and an **AI-assisted** system design that starts from that graph.
- **Digest** — a **Deterministic** text file of the repository's most useful
  files, sized to a token budget and ready to paste into another assistant.

The labels match the provenance badges shown in the application. A
deterministic view is reproducible from the same commit; an AI-generated or
AI-assisted view uses a model on top of deterministic input.

## Screenshots

![Replore landing page](.github/assets/landing.webp)

*Landing page with the repository input.*

| Overview | Chat |
| --- | --- |
| ![Repository overview](.github/assets/overview.webp) | ![Chat answer with a citation chip and open source drawer](.github/assets/chat.webp) |
| *Repository facts and the AI-generated summary.* | *An answer with a verified citation and the source drawer.* |

| Diagram | Digest |
| --- | --- |
| ![Generated system design diagram](.github/assets/diagram.webp) | ![Generated repository digest](.github/assets/digest.webp) |
| *A system design generated from the deterministic graph.* | *A digest with file selection and a token budget.* |

## How it works

```mermaid
flowchart LR
  A[Public GitHub repository] --> B[Resolve commit and fetch tree]
  B --> C[Parse files with Tree-sitter]
  C --> D[Index files, symbols and internal imports]
  D --> E[Deterministic facts, graph and digest]
  D --> F[Select candidate files for a question]
  F --> G[Model writes an answer from those files]
  G --> H[Check citations against loaded lines]
  H --> I[Answer with source links]
```

1. Open a public `owner/repo`. Replore resolves the default branch and the
   current commit.
2. It downloads a bounded tarball, parses supported languages with Tree-sitter,
   and stores an index of files, symbols and internal import edges.
3. Deterministic views — overview facts, the dependency graph and the digest —
   are computed from that index without a model.
4. For a question, a deterministic selector chooses candidate files. The model
   writes an answer using only those files.
5. Every citation is checked against the loaded line ranges. A reference that
   cannot be verified stays plain text, so a source link only appears when the
   file and lines exist.

## Honest limits

- **Public repositories only.** There are no accounts, OAuth scopes or private
  repository access.
- **Answers are model output.** Citations are checked against loaded source
  lines, but the explanation around them can still be incomplete or wrong.
  Verify important details in the source.
- **Citation checks prove existence, not support.** A valid link means the file
  and line range exist; it does not prove that those lines justify the claim.
- **Free-tier quotas apply.** Limits reset at 00:00 UTC. Bring-your-own-key
  raises AI and GitHub limits, but daily repository limits, digest limits,
  burst limits and public-only access remain.
- **Large repositories are bounded.** Defaults cap indexing at 4,000 files,
  60,000 tree paths, a 50 MB archive and 8 MB of parsed source. Repositories
  beyond the caps open in a reduced mode or are refused.
- **The index is a commit snapshot.** Re-open a repository after new commits to
  refresh it. Cached snapshots are retained for a limited number of commits.
- **Digest selection is heuristic.** Budgeted digests stay within their token
  limit, but a full digest of a large monorepo can include more non-workspace
  material than intended. Review the file list before pasting it elsewhere.
- **No code execution.** Build and run commands are extracted from manifests and
  documentation; Replore never runs them.
- **AI features can be unavailable.** When the shared daily model cap is
  reached or a provider fails, deterministic facts and views remain available.

## Quick start

Requirements: Node.js 22, pnpm 12, a Neon Postgres database, an Upstash Redis
database, a GitHub token with public read-only access, and a Gemini API key.
An OpenAI-compatible fallback provider is optional.

```bash
pnpm install
cp .env.example .env.local
# Fill in the values described in .env.example
pnpm db:migrate
pnpm dev
```

Open `http://localhost:3000`. `pnpm db:migrate` uses `DATABASE_URL_UNPOOLED`
and refuses to run when it is missing, points at a pooled host, or equals
`DATABASE_URL`.

For a production deployment, validate the environment without printing values:

```bash
pnpm check:env
```

The full order — environment, migrations, deploy, cron, prewarm, smoke test and
rollback — is in [`DEPLOY.md`](DEPLOY.md).

## Free-tier limits

| Resource | Per visitor | Per network |
| --- | ---: | ---: |
| Repositories opened | 3 per UTC day | 4 per UTC day |
| Chat questions | 15 per UTC day | 20 per UTC day |
| AI extras (overview summary, system design on a cache miss) | 6 per UTC day | 10 per UTC day |
| Digests | 10 per UTC day | 30 per UTC day |
| File cache writes | 10 MB per UTC day | — |

- Re-opening a curated repository with a ready index, or any cached repository,
  does not spend a repository unit.
- The deterministic `start_reading` and `how_to_run` chips spend no question
  units.
- A Gemini key supplied in Settings removes the per-visitor question and AI-extra
  quotas and the shared model breaker. A GitHub token bypasses the shared hourly
  GitHub budget.
- Burst limits still apply: 30 expensive POSTs per minute and 60 file or tree
  GETs per minute per visitor.

Limits are configuration, not constants. The defaults live in
`src/core/config/limits.ts` and `.env.example`; the pricing page reads the same
values.

## Tech stack

| Layer | Choice |
| --- | --- |
| Framework | Next.js 16 App Router, React 19 |
| Language | TypeScript with `strict` enabled, Zod at boundaries |
| Styling | Tailwind CSS v4 and a token-based design system |
| Database | Neon Postgres with Drizzle ORM |
| Cache and quotas | Upstash Redis |
| Parsing | Tree-sitter WebAssembly grammars |
| Highlighting | Shiki |
| Models | Google Gemini primary, optional OpenAI-compatible fallback |
| Tests | Vitest for units and routes, Playwright for the browser smoke test |
| Hosting | Vercel |

## Evaluation

Retrieval is deterministic: candidate generation and file selection run without
a model call. The regression set asks whether an expected file appears in the
top 25 selected files for each answerable question.

```bash
pnpm tsx scripts/eval/eval-retrieval.ts
```

Run on 2026-12-03 against the current indexes of `colinhacks/zod`,
`psf/requests` and `sindresorhus/ky`:

| Metric | Result |
| --- | ---: |
| Answerable questions | 27 |
| Recall@25 | 100.0% (27/27) |
| Mean reciprocal rank | 0.765 |
| Mean selection latency | 20.7 ms |

This measures retrieval only. It does not measure whether an answer is correct
or whether a citation supports its claim. The harness is
`scripts/eval/eval-retrieval.ts`; results are written to the git-ignored
`eval/results/` directory.

## Project structure

```text
src/app/          App Router pages, layouts, metadata and API routes
src/components/   Landing page, app shell, repository views, chat and diagram UI
src/core/         Analysis, chat pipeline, digest, GitHub, indexer, LLM and quota
src/lib/          Browser helpers and shared copy
drizzle/          SQL migration and Drizzle journal
scripts/          CLI utilities, deploy checks and evaluation harnesses
tests/            Vitest suites
e2e/              Playwright smoke test
.github/assets/   README screenshots and logo
```

## Documentation

- [`DEPLOY.md`](DEPLOY.md) — environment variables, migrations, Vercel setup,
  deploy order, prewarming, verification and rollback.
- [`OPERATIONS.md`](OPERATIONS.md) — day-to-day runbook and failure handling.
- [`PROTOCOL.md`](PROTOCOL.md) — the NDJSON chat stream protocol.
- [`DESIGN.md`](DESIGN.md) — product and interaction design.
- [`FRICTION_LOG.md`](FRICTION_LOG.md) — known obstacles and operator
  workarounds.
- [`CONTRIBUTING.md`](CONTRIBUTING.md) — local setup, checks and pull requests.
- [`SECURITY.md`](SECURITY.md) — how to report a vulnerability.
- [`LICENSE`](LICENSE) — MIT.

## Contributing

Issues and pull requests are welcome. Read [`CONTRIBUTING.md`](CONTRIBUTING.md)
first, run `pnpm typecheck`, `pnpm lint` and `pnpm test`, and add a note to
[`FRICTION_LOG.md`](FRICTION_LOG.md) if something in the repository slowed you
down.

## License

MIT. See [`LICENSE`](LICENSE).

## Acknowledgements

Replore is built with Next.js, React, Tree-sitter WASM grammars from
`tree-sitter-wasms`, Shiki, Neon Postgres, Upstash Redis and the Google Gemini
API, and it reads public repository data from GitHub. Not affiliated with
GitHub.
