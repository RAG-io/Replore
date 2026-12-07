# Replore — Technical & Architectural Decisions Log

This document records all significant technical choices, validations, and deviations according to the operating rules.

## Decision 1: Tree-sitter WASM Stack
- **Choice:** `web-tree-sitter@0.20.8` + `tree-sitter-wasms@0.1.13` pinned exactly.
- **Verification:** Verified in Node.js runtime that `web-tree-sitter@0.20.8` successfully loads grammars and parses TypeScript without the `dylink` metadata error seen in newer `web-tree-sitter` versions (0.27.x).

## Decision 2: Framework-Independent `src/core`
- **Choice:** All GitHub interactions, tree-sitter indexing, MiniSearch lexical search, LLM routing, issue parsing, and contribution plan extraction are placed inside `src/core/**` without any `next/*` imports.

## Decision 3: Local Dev & Graceful Degradation
- **Choice:** When external services (Upstash Redis, Neon Postgres, Gemini API key) are not yet configured in local environment, provide in-memory fallbacks or explicit mock/degradation responses so the application builds, runs tests, and allows UI preview without crashing.

## Decision 4: Re-scope to Guest-Only Code Exploration
- **Choice:** Re-scope Replore from an authenticated contributor workflow platform (OAuth, Issues, PRs, Playbook, Server Conversations) to a zero-login, free-tier-first exploration app (Overview, Chat, Files, Digest, Diagram, Trending).
- **Rationale:** Aligns with guest-only exploration architecture. Eliminates accounts, user database tables, server-side chat storage, and out-of-scope GitHub API surfaces. All visitor rate limits and quotas are mapped to anonymous HMAC cookies (`rp_anon`) with IP-hash fallback.

## Decision 5: Visitor-Only Identity, Quotas, and Schema Migration
- **Choice:** Standardize visitor identity and quotas to a single-tier guest model.
- **Identity & Quotas:**
  - `Actor = { id, ipHash, cookieToSet? }` with HMAC-SHA256 signed `rp_anon` cookie and IP-hash fallback. Completely removed all `tier` and `users` references.
  - Quota buckets: `repos` (3/day, distinct-set with free re-opening), `questions` (15/day, 1 unit), `aiExtras` (6/day), `digests` (10/day), `cacheBytes` (10 MB/day), and per-IP anti-abuse caps (4 repos and 20 questions per day).
  - Enforced atomic Lua reservation (`RESERVE_SET_MEMBER`, `RESERVE_COUNTER`) with reserve-then-refund on failure.
- **Database & Schema:**
  - Created safety backups for non-empty tables and dropped deprecated tables: `users`, `user_repos`, `conversations`, `messages`, `repo_playbooks`, `issue_explanations`.
  - Adapted `repo_index`: dropped `branch_hint`; added `dir_count`, `total_lines`, `stack`, `entry_points`, `loc`.
  - Adapted `llm_calls`: dropped `tier`.
  - Purged `repo_insights` of rows not in `('overview_ai', 'system_diagram')`.
- **Environment:**
  - Updated Zod validation in `src/core/config/env.ts` and `.env.example`. Removed all `USER_*`/`ANON_*` limits and Deep-mode variables.

## Decision 6: Framer-Clean Design System, Canonical Routing & Top-Bar Shell
- **Design Direction:** Adopted the "Framer-clean" aesthetic as the single design system: near-black background (`#050507`), Inter font with tight tracking (-0.035em), JetBrains Mono for code/eyebrows, single electric-blue accent (`--primary: #2f6bff`), pill-shaped interactive buttons (white CTA, dark secondary), thin low-contrast borders (`rgba(255,255,255,.08)`), and hero product card with a subtle blue glow. Replaced legacy cyan (`#00b4d8`) across all components.
- **Routing & Shell:**
  - Canonical routes: `/{owner}/{repo}` (Overview v1), `/{owner}/{repo}/chat`, `/{owner}/{repo}/files`, `/{owner}/{repo}/diagram`.
  - Alias routes: `/r/{owner}/{repo}/...` permitting owners that collide with reserved words.
  - Reserved words enforced via `parseRepoParams(owner, repo)`: `app`, `api`, `r`, `pricing`, `privacy`, `about`, `settings`, `_next`, `static`, etc.
  - Path construction standardized via `repoPath(owner, repo, tab, params)`.
  - Shell: Deleted `AppSidebar` and `repo-context.tsx`. Built sticky `AppTopBar` with repo chip, Overview/Chat/Files/Diagram underline tabs, quota meter popover, History popover, Share, GitHub link, and Settings gear.
  - Redirects: `/app/settings` -> `/settings`; `/app/chat`, `/app/explore`, `/app/analysis`, `/app/codebase` -> `/app`.
- **Landing Copy & Bento Features:**
  - Aligned landing copy strictly with existing capabilities: "Understand any repository. Explore its structure, languages and architecture."
  - Eliminated all legacy references to issues, contributions, PRs, Digest, Trending, and System design.
  - Bento features: Explore structure, Understand code, See the architecture, Free no sign-up.

## Decision 7: Honest dependency-graph fallback
- **Choice:** Do not draw a dependencies graph until at least five cross-directory import edges are resolved. Show the ranked module-size map instead.
- **Finding for `facebook/react`:** the graph buckets files by top-level directory (or `src/<child>`), retains only relative and `@/` imports, and treats bare workspace-package imports as external. React's package-to-package imports therefore do not become cross-node edges; relative imports commonly remain inside the same bucket. This produces zero retained edges. The server logs this condition through `analysis/analyzer.ts` without logging repository source.
- **Follow-up:** resolve workspace package names and configured path aliases before directory aggregation.

## Decision 8: Daily repository-ranking snapshots
- **Choice:** The only ranking source is the GitHub Search API, called by the daily cron job only. The read API only returns Redis snapshots.
- **Rejected:** OSS Insight `/v1/trends/repos/` returned empty rows with `data_quality.status: unavailable` after 2026-03-01. Scraping github.com/trending was also rejected.
- **Honesty:** Results are described as repositories ranked by stars among recently created repositories, or most-starred active repositories. They are never called “GitHub Trending.”
- **Operations:** Vercel Hobby cron is scheduled once daily at 01:00 UTC; it can run anywhere in that hour and only on production deployments. `CRON_SECRET` is required and the endpoint fails closed.

## Decision 9: Search authentication and BYOK transport
- **Root cause:** `scripts/refresh-trending.ts` originally ran under `tsx` without loading `.env.local`; additionally, the verified local `.env.local` currently has no `GITHUB_SERVER_PAT` or `GITHUB_TOKEN` entry. Either condition causes GitHub Search to use its unauthenticated 10 requests/minute limit.
- **Fix:** the script now loads `.env.local` before dynamically importing the refresh core. Search captures its rate-limit headers and aborts clearly if its first response reports a limit of 10 or less. A 403/429 may be retried once only when GitHub's reset/retry wait is at most 60 seconds and the job time budget permits it. A deployment/local operator must configure `GITHUB_SERVER_PAT` for authenticated Search; this fix does not edit `.env*` files.
- **BYOK boundary:** `Authorization` is reserved exclusively for the cron bearer secret. Visitor keys use `x-replore-github-token` and `x-replore-gemini-key`; the browser storage names remain `replore_github_token` and `replore_gemini_api_key`. Keys are validated, request-scoped, and redacted in errors.

## Decision 10: Deterministic Insights, Import Resolution, Workspace Architecture Graph, and WASM Tracing
- **WASM Bundling & Output Tracing:**
  - Configured `outputFileTracingIncludes` in `next.config.ts` for repository API routes and chat. Dynamic App Router segments use a repository-route glob so the Open route is actually matched by Next's trace collector.
  - Added `cjsRequire.resolve(...)` in `src/core/indexer/parser.ts` for both `web-tree-sitter/tree-sitter.wasm` and grammar binaries (`tree-sitter-wasms/out/tree-sitter-*.wasm`) with `/*turbopackIgnore: true*/` annotations.
  - Verified with the webpack build fallback that the Open route `.nft.json` includes `web-tree-sitter/tree-sitter.wasm` and all required grammar WASM files.
- **Import Resolution & React Graph Fix:**
  - Extended `import-resolver.ts` to handle relative paths, `.js` -> `.ts/.tsx` TypeScript ESM mapping, tsconfig/jsconfig `baseUrl` and `paths` (with comments and trailing commas), bare specifiers matching workspace packages and subpaths, and monorepo package aliases (e.g. `shared/ReactSymbols`).
  - Implemented Python import resolution for absolute modules and relative imports with levels (`.`, `..`).
  - Architecture graph operates in workspace mode when >= 2 workspace packages exist, assigning parsed files to workspace packages and retaining cross-package edges.
  - Directory mode utilizes dominant-directory descent (> 60% files, depth < 4) and folds < 1% into `(other)`.
  - Unresolved imports are never drawn.
- **Deterministic Insights at Index Time:**
  - Tech stack detection with curated map of >= 100 entries across 11 categories (`stack-map.ts`, `stack-detect.ts`).
  - Entry points mapped from `main`, `module`, `bin`, `exports["."]` + conventional files (`entry-points.ts`).
  - "Where to start reading" (<= 10 items) ordered as README -> entry points -> top imported files.
  - "How to run it" extracted from README fenced blocks under matching headings (100% verbatim substring), package.json scripts (`<pm> run <name>`), Makefile targets, and conventional commands (`how-to-run.ts`).
- **Resilience, Lock & Light Mode:**
  - Redis distributed lock `lock:index:{owner}/{repo}@{sha}` (180s PX) with Postgres status polling waiter every 1.5s (<= 120s); lock released in finally block.
  - Process CPU delta measured via `process.cpuUsage()` and incremented in Redis `g:cpu:YYYY-MM`.
  - Light mode triggered when monthly CPU >= 90%, archive exceeds cap, or uncompressed limit hit.
  - Failed builds store safe error in `repo_index`; the Open route owns the already-existing charged-slot refund because it has the visitor identity and reservation result.

## Decision 11: Order-Independent Plan-First Extraction, Declared Workspaces, and Test-Edge Exclusion
- **Context & Empirical Trap (Measured on `facebook/react` archive):**
  - The uncompressed tarball streams `compiler/` and `fixtures/` entries before `packages/`.
  - The first 30 manifests in archive order were `compiler/*` (11) + `fixtures/*` (19). Under an archive-order cap, `packages/*` manifests were never reached, resulting in wrong nodes and ~0 useful cross-package edges.
  - Similarly, test files in `compiler/` and `fixtures/` could consume `MAX_FILES_INDEXED` before core package code was streamed.
- **Plan-First Extraction:**
  - Before streaming the tarball, compute exact path sets from the repository tree: `parseSet`, `locSet`, `metaSet`, `workspaceManifestSet`.
  - The archive is streamed exactly once, extracting only planned paths (`plannedPaths: Set<string>`). All other tar entries are skipped without buffering.
  - Archive guards against zip-slip, entry count, and uncompressed bytes count all tar entry bodies regardless of skip status.
- **Declared Workspaces & picomatch Matching:**
  - Root workspace declarations are checked via tree blobs: `package.json` (`workspaces` array or object with `packages`), `pnpm-workspace.yaml` (`packages`), and `lerna.json` (`packages`).
  - Glob matching uses `picomatch` (pinned exact version).
  - Manifest cap `MAX_WORKSPACE_MANIFESTS` (default 200) applies across planned manifests.
  - When no workspace declaration exists, fallback discovery searches for `package.json` at depth <= 3, excluding `fixtures/`, `examples/`, `test*/`, `docs/`, and `node_modules/`.
- **Test-Edge Exclusion:**
  - Test files (`isTestPath`: `__tests__`, `*.test.*`, `*.spec.*`, `test/`, `tests/`, `e2e/`, `testdata`, `__snapshots__`) are strictly excluded from:
    1. Import resolution edges (neither importer nor importee).
    2. In-degree calculation.
    3. `stats.mostImported`.
    4. `entryPoints.startReading`.
- **Cache Invalidation & Schema Versioning (`INDEX_VERSION = 2`):**
  - Added `INDEX_VERSION = 2` constant (`src/core/indexer/version.ts`) and `index_version` column (`integer().default(1).notNull()`) in `repo_index`.
  - Cache lookup requires `indexVersion === INDEX_VERSION`. Rows with older versions are automatically rebuilt with the plan-first engine.
- **Database Migration Plan (Neon):**
  - Generated Drizzle migration `drizzle/0000_cool_absorbing_man.sql` containing `ALTER TABLE "repo_index" ADD COLUMN "index_version" integer DEFAULT 1 NOT NULL;`.
  - Operational rule: Apply to a Neon isolated branch first, test verification script, then apply to main.

## Decision 12: LLM Layer Architecture, Circuit Breakers, Daily Caps, BYOK, and Prompts
- **Provider Ordering & Breakers:**
  - Primary provider: Google Gemini (`GEMINI_MODEL`, e.g. `gemini-3.8-flash` or `gemini-2.5-flash`).
  - Fallback provider: OpenAI-compatible endpoint (`FALLBACK_BASE_URL`, `FALLBACK_MODEL`, e.g. Groq with `openai/gpt-oss-120b`).
  - Clean degradation: A missing API key disables that provider cleanly without startup or runtime crashes.
  - Circuit breaker: Provider-specific flag `brk:{provider}` in Redis with 60s default TTL or upstream `Retry-After`. Single Redis `GET` per provider per request to minimize overhead.
  - Mid-stream switching prohibition: If any text chunks have been yielded (`emittedAnyText === true`), provider switching is strictly forbidden to prevent corrupted completions; the router throws typed `STREAM_ERROR`.
- **Global Daily Caps:**
  - Uses atomic Redis Lua reservation `RESERVE_COUNTER_LUA` on `g:llm:{provider}:{day}` against `GLOBAL_LLM_DAILY_CAP_GEMINI` and `GLOBAL_LLM_DAILY_CAP_FALLBACK`.
  - Over cap returns typed error code `GLOBAL_LLM_BUSY`.
  - On provider call failure prior to completion/output, reserved units are automatically refunded via `redis.decrby`.
- **Structured Output & Repair:**
  - Provider-native JSON mode (`responseMimeType: "application/json"` or `response_format: { type: "json_object" }`) with fallback to prompt-based JSON.
  - Mandatory Zod schema validation on all structured responses.
  - Exactly ONE repair retry upon parse error or schema failure containing detailed Zod issues. A second failure raises `LLM_INVALID_OUTPUT`. Unvalidated data is never returned.
- **Context-Length Handling:**
  - Upstream token limit / context length rejections trigger an automatic one-time retry with user prompt context reduced to ~60%.
- **Zero-Leak BYOK Isolation:**
  - Visitor Gemini key extracted from `x-replore-gemini-key` header (never `Authorization`).
  - Valid BYOK key bypasses question/AI-extras quotas and global daily LLM caps (burst limiter still applies).
  - Strictly routes to Gemini with NO fallback provider (surfaces upstream Google errors).
  - Redaction: Key and canary patterns are aggressively scrubbed from all logs, database rows, cache keys, and error messages via `redactSecrets`.
- **Metadata-Only Telemetry:**
  - All completed or failed calls log asynchronously to `llm_calls` table without blocking user responses.
  - Strictly records `provider`, `model`, `purpose`, `tokens_in`, `tokens_out`, `latency_ms`, `status`.
  - Prompts, completions, source code, and keys are NEVER written to the database.
- **Versioned System Prompts:**
  - Standardized prompt modules in `src/core/llm/prompts/` exporting versioned constants (`ANSWER_PROMPT_VERSION = 1`, `OVERVIEW_PROMPT_VERSION = 1`, `SYSTEM_DESIGN_PROMPT_VERSION = 1`, `SELECTOR_PROMPT_VERSION = 1`).
  - Enforced 7-rule citation contract (`[[path:start-end]]`, outline-only, missing evidence, no ungrounded facts, no raw HTML).

## Decision 13: Architecture Graph Edge Weight Sorting, Workspace Subpath Resolution, and Test Package Node Exclusion
- **Root Cause & Edge Weight Visibility:**
  - Verification cross-package edge output originally iterated graph edge map entries without explicit weight sorting, displaying entries in map insertion order (which yielded lower-weight sample edges like 19, 1, 2, 1, 1).
  - Explicit descending sorting (`b.weight - a.weight`) reveals true dominant architectural edges, including `react-reconciler -> shared` (weight 105, minimum threshold 40) and `react-dom -> shared` (weight 50, exceeding the 80% threshold of measured `packages/react-dom/src` files importing `shared/*`).
  - Graph edges in `PersistedGraph` are now deterministically stored sorted descending by weight.
- **Workspace Subpath Resolution:**
  - Bare specifiers equal to or under a declared workspace package name resolve inside that package directory: testing subpath as given, `<pkgdir>/<subpath>`, and `<pkgdir>/src/<subpath>` with standard extensions and `/index`.
  - Unresolved imports are never drawn. Workspace package specifiers that fail resolution are categorized as unresolved rather than external third-party modules.
- **Python Relative Imports Resolution:**
  - Extended parser AST traversal and fallback regex to extract submodules imported via `from . import x`, `from .x import y`, and `from ..p import z`.
  - Import resolution handles relative imports using directory traversal levels, resolving to submodules or fallback to `__init__.py`. Verified on `psf/requests` resulting in 84 resolved relative imports and 0 unresolved.
- **Test-Only Package Graph Node Exclusion:**
  - Workspace packages whose names match `internal-test-utils`, `*-test-utils`, `jest-*`, `*-testing-library`, or `react-suspense-test-utils` are excluded from graph nodes.
  - Files within excluded test packages are kept in tree entries, parsed files, and line counts, but are excluded from graph node mapping and architecture edge aggregation.
  - `react-test-renderer` is a consumer-facing package and is explicitly NOT excluded from graph nodes.
- **Indexer Version Bump (`INDEX_VERSION = 3`):**
  - Bumped `INDEX_VERSION` to 3. Cached rows with older versions are automatically detected and rebuilt upon next access.

## Decision 14: Chat Pipeline Architecture, NDJSON Event Protocol, Deterministic Chips, and Citation Normalization
- **NDJSON Event Protocol & Shared Contracts:**
  - Exported discriminated union of events (`status`, `files`, `delta`, `block`, `citations`, `meta`, `quota`, `done`, `error`) and `ChatRequestSchema` in `src/core/chat/events.ts` for reuse across backend route and frontend components.
  - Enforced strict request limits: `message <= 4,000` chars (default `""` when action is supplied), `pinnedFiles <= 5`, `history <= 6` messages and `<= 6,000` characters total.
- **Deterministic Chips (Zero Question Quota):**
  - `action="start_reading"`: Emits structured block from `index.entryPoints.startReading` with 0 LLM calls and 0 question units charged.
  - `action="how_to_run"`: Emits structured block from `index.entryPoints.howToRun` with 0 LLM calls and 0 question units charged.
  - `action="overview"`: Emits structured block with `overview_ai` summary and key areas. Cached in `repo_insights` table and shared across visitors; on cache miss consumes 1 `ai_extras` quota unit (never a question unit).
- **File Selection & Deterministic Retrieval:**
  - File selection combines metadata files, symbol matches, MiniSearch lexical search (path-only in light mode), and memoized direct import neighbours into a ranked list of up to 25 files validated against the tree.
  - Evaluated on `eval-retrieval.ts`: Achieved 100.0% Recall@25 (27/27) and 0.664 MRR with 9.4 ms average latency. Because retrieval recall is well above target, the deterministic retriever is retained without adding an extra LLM selector call, keeping normal queries at <= 1 LLM call on a cache miss.
- **Answer Cache & Question Unit Refund:**
  - Answer cache key: `cache:ans:${ANSWER_PROMPT_VERSION}:${commitSha}:${hash(normalizedQuestion)}` with 24-hour TTL in Redis.
  - Active only when history is empty, nothing pinned, and no action. Never includes BYOK secrets or actor identifiers.
  - Requires 100% citation validity to cache. On cache hit, replays cached stream with `cached: true` and refunds the reserved question unit.
  - Early disconnects (`request.signal` abort) and stream failures before the first output token automatically refund the question unit.
- **Citation Normalization & Verification:**
  - Normalizes canonical `[[path:start-end]]`, `L` prefix forms `[[path:L10-L25]]`, single lines `[[path:12]]`, and en-dash variants `[[path:10–25]]`.
  - Verifies loaded status, line bounds (`1 <= start <= end <= lineCount`), and symbol ranges for `OUTLINE_ONLY` files.
  - Invalid citations are replaced with plain text plus `(could not verify citation)` marker, never rendered as links. Citations event includes permalinks with commit SHA.
- **Distinct File-Pair Edge Weights & Index Version Bump (`INDEX_VERSION = 4`):**
  - Edge weights and sample pairs are keyed by distinct `(fromFile, toFile)` pairs, preventing multiple specifiers in a single file from inflating edge weights. Import in-degree also uses distinct importing files.
  - Bumped `INDEX_VERSION` to 4.

## Decision 15: Chat Fix-Up — Ranking, Parallel Loading, Cache Safety, and Honest Evals
- **Candidate Ranking (`src/core/chat/candidates.ts`):**
  - Demoted non-primary directories: `bench`, `benchmarks`, `example(s)`, `docs`, `locale(s)`, `playground`, `v2`, `v3`, `test`, `tests`, `__tests__`, `test-d`, and `spec`. Demotion is suppressed when the question names the matching category, using a word-boundary check (`\btest`, `\bbench`, ...) so words like "latest" do not disable demotion.
  - The tree path index is always searched in addition to the parsed-file symbol index. Large files excluded from AST parsing (for example `packages/zod/src/v4/core/schemas.ts`) can therefore still be selected and included as outline-only evidence.
  - Repository and owner names are removed from the boost token set; otherwise every path in a repo matched the repo name.
  - Path/basename matches are ranked ahead of symbol-only matches among source candidates.
  - The import-adjacency memo key includes owner, repo, and commit (`owner/repo@sha`), preventing cross-repository cache collisions when callers request `HEAD` for several repos.
  - History questions keep all meta files but cap code candidates at 5.
- **File Loading and Context (`src/core/chat/pipeline.ts`, `src/core/chat/context-builder.ts`):**
  - Blob loading runs with at most 6 concurrent workers while preserving selection order.
  - Every GitHub blob read reserves 1 unit of the shared hourly budget; a failed fetch refunds the reservation, and `GITHUB_BUSY` denials are counted in stage timing.
  - `buildPromptContext` skips a file that does not fit the remaining budget instead of aborting the whole list, so one huge file cannot starve later outline/small evidence.
  - The pipeline now passes `env.CONTEXT_CHAR_BUDGET`; history questions use a 30,000-character cap so deterministic history facts fit the fallback provider's per-minute token limit.
  - `reportsMissingEvidence` also recognises "not enough evidence", "insufficient evidence", "not enough information", "do not contain", and "missing from the provided".
- **Cache Rules:**
  - Cached answers are skipped when evidence was missing or any citation is unverified, and when history, pinned files, or an action are present.
  - Evidence-missing detection is phrase-based. Answers that state absence only as "there is no ..." are not matched by `reportsMissingEvidence`, though an invalid citation also prevents caching.
  - `ANSWER_PROMPT_VERSION` is 2, invalidating answers cached before the ranking/context fixes.
  - Answer cache keys never contain visitor keys or actor identifiers.
- **Deterministic Chips and Events:**
  - `start_reading` and `how_to_run` meta events report `provider: "deterministic"`, `model: "none"`; cache replays report `provider: "cache"`, `model: "cache"`.
  - `buildStartReadingList` excludes bench/example/doc/script paths and lists the root README from the tree even when its contents were too large for the meta allowlist.
  - `INDEX_VERSION` is 5 because persisted `entry_points` changed.
- **Route Terminal Ordering (`src/app/api/chat/route.ts`):**
  - The route emits the `quota` snapshot immediately before `done` for every stream, including cache replays; the pipeline still emits its own `done` for CLI consumers.
  - Enqueue is guarded so a disconnected client cannot throw inside the stream controller.
  - Question units are refunded on cache replay, early failure, abort before output, or an internal stream error.
  - Quota storage failures return `503 QUOTA_BACKEND_DOWN`; an exhausted allowance returns `429 QUOTA_QUESTIONS_EXHAUSTED`.
- **LLM Telemetry and Fallback:**
  - `llm_calls` has no BYOK column, so BYOK is encoded as `purpose: "byok:<purpose>"`; the key itself is never stored.
  - OpenAI-compatible providers treat 413 "request too large" and per-minute token-limit messages as context-length errors and retry once with the existing ~60% context reduction.
- **Evaluation Method:**
  - `eval/questions.json` is a named hand-written regression set. Its ground truth was not edited to change scores.
  - `eval/benchmark.json` is generated by `scripts/eval/build-benchmark.ts` from real merged PR titles in `colinhacks/zod`, `psf/requests`, and `sindresorhus/ky`; expected files are PR-changed source files that still exist at HEAD. Question provenance is the PR number.
  - `sindresorhus/ky` remains in the citation set because it exercises a modern fetch wrapper distinct from zod and requests.

## Decision 16: Shared Commit Resolution, Deterministic Overview, and Streamed Open

- **Commit identity:** Repository opening resolves the current commit SHA before indexing. The persisted index, citations, and GitHub permalinks all use that SHA, so a shared link keeps pointing at the reviewed revision when the default branch moves.
- **Overview split:** `GET /overview` builds facts from the persisted index, the repository tree, and optional GitHub metadata. It does not import an LLM path and is deterministic for a commit. `POST /overview/ai` is the only page request that can generate text; a cached summary is free, a cache miss reserves one AI extra, and a failed generation refunds it. Provider, quota, and storage failures are reported as an unavailable summary while deterministic facts stay visible.
- **Language shares:** Language percentages are computed from byte counts and rounded so the displayed values sum to exactly 100. Unknown language names fall back to a stable generated color.
- **Candidate filtering:** Binary assets, fonts, lockfiles, and issue/pull-request templates are excluded from chat candidates and pinned files through one shared path predicate. The predicate is also used where candidate sets are intersected with the repository tree.
- **Open protocol:** `/open` streams newline-delimited events with the resolved SHA, progress stages, a terminal ready event, a fresh quota snapshot, and refunds on failure. Indexer stages that describe parsing are mapped to a single parsing stage for the client.
- **Endpoint cleanup:** The old analysis and index-meta endpoints were removed. The diagram consumes the deterministic persisted graph at `/graph`; the overview consumes `/overview`.
- **Report export:** The Markdown report is generated in the browser from the overview payload, so exporting and sharing do not add server calls or quota usage.
- **WASM tracing:** `outputFileTracingIncludes` covers every repository route and the chat route, including pnpm's content-addressed package paths. Production builds are checked by inspecting the open route's `.nft.json` manifest.
- **Index version:** `INDEX_VERSION` remains 5. The overview and graph endpoints read existing persisted fields; no persisted index shape changed in this work.

## Decision 17: Chat UI, File Deep Links, and Command Palette

- **One protocol definition:** The browser uses the same `ChatRequestSchema` and `ChatEventSchema` as the server. History is trimmed in the client to six turns and 6,000 characters, the newest turn is truncated rather than dropped, and the message is capped at 4,000 characters with at most five pinned files. Newline-delimited events are validated one by one; a malformed line ends the stream instead of being rendered.
- **Bring-your-own-key boundary:** The Gemini key is read from browser storage and sent only as `x-replore-gemini-key`. Request construction has no key field, and tests assert the key never appears in the body.
- **Citation rendering:** Verified citations become buttons only when the citations event contains the same path and range with `valid: true`. The Markdown tree is sanitized first, then a rehype pass injects the buttons, so answer markup cannot create links. Unverified citations stay plain text with a `couldn't verify` note. Clicking a button dispatches a window event; the drawer resolves the file independently and highlights the cited lines.
- **Server-side highlighting:** Shiki runs on the server and returns one escaped HTML fragment per line. The client places each fragment inside a table row with a line number, avoiding a second highlighter and preventing raw source from being interpreted as markup. Highlighting is skipped above 180,000 characters or 4,000 lines; binary content is detected by extension and NUL bytes and is not downloaded.
- **Deep links:** `?path=` and `?lines=` are the canonical file link. Ranges are positive integers, may be written in either order, and are normalized. Opening a link expands the ancestor folders and scrolls the first cited line to the center. Outline selections write the same parameters, so the address bar always describes what is on screen.
- **Tree limits:** Every directory is capped at 500 visible children with a Show N more row. The flattened row list keeps keyboard navigation and the cap consistent at the root and at nested levels, while a filter bypasses the cap so search can reach every path.
- **Search index contract:** `/search-index` returns only tree files, language names, and symbol ranges. Symbols are capped at 20,000 with exported symbols first. A SHA-qualified response is immutable and cacheable for an hour; an unversioned response is `no-store`. The palette builds a MiniSearch index in the browser, caches it per `owner/repo@sha`, and asks for no new endpoint data on each keystroke.
- **Palette behavior:** cmdk filtering is disabled because MiniSearch already ranks results; cmdk supplies focus, selection, and dialog behavior. Files and symbols are limited to eight each, and repository actions are hidden when no repository is selected. The palette is the single entry point for the six actions, so the top bar and Cmd+K stay in sync.
- **History and restoration:** Conversations persist in this browser through the existing session store, capped at 20 messages. The latest session for a repository is restored on direct visits; an explicit `?id=` still selects a specific session. Files hand a pinned path to Chat through `?pinned=` rather than sharing state across routes.
- **Error copy:** Protocol-specific failures (`BURST_LIMIT_EXCEEDED`, `LLM_TIMEOUT`, `LLM_ERROR`, `LLM_STREAM_ERROR`, `CLIENT_ABORTED`, `INTERNAL_ERROR`) map to visitor copy, and an error event leaves the partial answer visible but not marked complete.
- **Invalid-citation marker:** The verification stage replaces an invalid token with `path (couldn't verify)` as plain text; it never emits a link. This aligns the stream with the chat rendering and the Markdown export, which use the same wording.

## Decision 18: Digest, Diagram, and Network Quotas

- **Pair reservations:** Question, AI-extra, and digest counters are reserved on the visitor key first and on the network key second. The visitor reservation is refunded immediately if the network key rejects, so a request blocked by either scope is free. Refunds take an optional IP hash and decrement both counters, which keeps the shared network key accurate after an early failure or abort.
- **BYOK boundary:** A visitor Gemini key skips question and AI-extra charges because the visitor pays the provider directly. Repository, digest, and cache budgets still apply because they protect server work and shared storage.
- **Digest budget:** The rendered digest is capped at `budgetTokens * 4` characters, with 64 characters reserved for the final header so the cap survives header growth. The tree gets at most 15% of the budget and loses depth before files. README and root manifests are planned first, but each is capped to its known size and truncated rather than allowed to overrun the budget.
- **Budget units:** Token counts are always labelled approximate and use `ceil(chars / 4)`. The UI and CLI report the same number, so a digest that says 31,981 tokens occupies at most 32,000 in the budget check.
- **No server storage:** Digest text is assembled per request from the archive and returned to the browser. Nothing digest-specific is written to Redis, Postgres, or the file cache; only the CPU and quota counters are touched.
- **Repo-too-large contract:** Index-backed read routes return HTTP 422 `REPO_TOO_LARGE` with the same visitor copy. The streaming `/open` route cannot change its status after the first event, so it keeps the typed `error` event it already emits.
- **Dependency determinism:** The layout uses a seed derived from node ids, file counts, edge endpoints, and weights, runs a fixed number of ticks, performs a deterministic separation pass, and then fits the canvas. No wall-clock time or random source enters the result, so repeated requests and tests produce identical coordinates.
- **Node overlap:** Collision separation runs before scaling and both radii and positions are scaled together, so a cleared overlap stays cleared. The dependency layout unit test checks every pair against the sum of radii.
- **System design support:** Only raw model output is stored in `repo_insights(kind='system_diagram')`. Edge support is recomputed on every read from the persisted parsed files and the current tree, so a cached design never claims an import that no longer exists and no index schema change or `INDEX_VERSION` bump is needed.
- **System design charges:** A cached design is free. A cache miss charges one AI extra unless a visitor key is supplied. A failed or unusable generation refunds the reservation and returns HTTP 200 with `available: false`, because the failure is not a client error and the rest of the diagram page remains usable.
- **Mermaid output:** Mermaid is exported as text and never rendered in the app. Labels escape quotes, brackets, pipes, and newlines so a pasted diagram stays valid without adding a renderer dependency.
- **Light mode:** A light-mode index has no parsed import edges, so every system design connection is marked inferred. The UI shows a banner rather than presenting the model's suggestions as verified.

## Decision 19: Responsive Repository Shell and Visual System

- **New shell, preserved pages:** Repository routes now render `RepoShell` instead of `AppTopBar`. The landing page, `/app`, `/pricing`, `/about`, `/privacy`, and `/settings` keep the simple top navigation; `/settings` shares the shell frame only when a repository is open. No API route, quota, indexing, LLM, or chat pipeline code changed.
- **Desktop navigation:** A 240 px sidebar collapses to a 64 px icon rail. The collapsed state is written to `localStorage` (`replore.sidebar.collapsed`) inside `try/catch` and mirrored to the `replore.sidebar` cookie so the server can render the correct width on the next request and avoid a load shift.
- **Mobile navigation:** Below 1024 px the sidebar is removed, the top bar keeps the logo, a truncated repository name, search, and a menu button, and five destinations move to a fixed bottom tab bar with safe-area padding. The drawer is `min(84vw, 320px)`, traps focus, closes on Esc, backdrop click, or route change, and restores focus to the menu button.
- **Unavailable destinations:** Chat, Files, Digest, and Diagram remain visible in facts-only mode with `aria-disabled`, reduced opacity, and a one-line reason in `title`/`aria-label`. Light-mode indexes keep all tabs enabled.
- **Page actions:** Each repository view registers its primary action through `ShellPageActionProvider` / `useShellPageAction`, so the top bar owns the single action. Duplicate in-page buttons for “Ask questions”, “Generate digest”, and the diagram tab toggle were removed.
- **Visual direction:** Warm graphite surfaces (`#0b0b0a` to `#161613`), bone text (`#f3f0e8`), one oxide accent (`#ff6a3d`), radii of 4/8/10/14 px, and two elevation levels. `--text-subtle` is `#87837a`, which measures 4.80:1 on the card surface and at least 4.96:1 on every other surface. Primary is at least 6.37:1, primary ink on primary is 6.70:1, and status colours are at least 7.15:1 on cards.
- **Landing and utility pages:** The landing hero is a two-column asymmetric layout with a compact sample panel, followed by a full product preview; both previews are labelled “Sample data”. Features, how-it-works, pricing, about, privacy, and the hub use left-aligned hairline sections instead of centred icon tiles. The only glow is on the landing hero. No emoji, stock illustration, gradient text, or icon-in-circle bullet grid is used on app screens.
- **Documentation and tests:** `docs/DESIGN.md` records tokens, type, spacing, components, contrast, motion, and anti-slop rules; `tests/shell-nav.test.ts` covers active-tab resolution, canonical links, facts-only disabled reasons, and breadcrumbs.
- **Accessibility:** Landmarks are labelled, icon-only controls have names, the skip link targets `#repo-content`, focus rings use `--ring`, micro-metadata keeps AA contrast, and reduced motion collapses all animation. Lighthouse reports 100 for accessibility, best practices, and SEO on `/` and the repository Overview, with no failing audits.
- **Verification:** Typecheck, lint, 419 tests, and the production build pass. Screenshots cover 1440, 1024, 390, and 360 px with `scrollWidth === clientWidth` on every tested surface. A facts-only repository screenshot was not captured; the disabled-tab reasons are covered by unit tests instead.

## Decision 20: Brand, Provenance, Hybrid Diagram and Digest Hygiene

- **Brand mark:** A single oxide `R` on a graphite tile replaces the old blue asset everywhere. The mark is drawn inline with CSS tokens so it stays sharp at 16 px; the same geometry is exported as `icon.svg`, `apple-icon.png`, a multi-size `favicon.ico`, a monochrome file, and a 1200×630 social image built from the token palette. The wordmark uses the heading face. No old blue hex values or asset paths remain.
- **Provenance:** One badge component carries three labels — Deterministic, AI-assisted and AI-generated — with a shared mapping module. Every surface that mixes facts and model output declares its label from that module; the badge has a native tooltip and hidden explanatory text. The chat answer footer reports the serving model and the verified/total citation count from data already present in the stored message.
- **Workspace expansion:** When a single workspace package holds more than 60% of parsed source files it is replaced by its own directory children, up to three levels below that package's source root. Sibling packages remain, tiny nodes fold into `(other)`, and node/edge minimums are preserved. The index version was bumped so stale persisted graphs are rebuilt.
- **Hybrid design:** The component and edge sets come from the persisted graph; the model only supplies names, roles, kinds, layer groups, edge labels and optional extra edges. Solid edges are import-backed by construction, extras are dashed and inferred, and model text cannot add unknown ids or downgrade a verified edge. The cache key version was bumped so older stored designs are regenerated.
- **Diagram presentation:** Layout fits the true content bounds, cards show a kind chip and two file names, edge labels appear on hover and in the list, and a “How it works” panel shows the paragraph plus deterministic entry points. Kind colours are shared between the canvas and the SVG export; tooling is muted and never classified as a service.
- **Digest hygiene:** Root dotfiles/config, scratch scripts, locale/i18n, legacy version and wiki/docs paths are excluded unless explicitly named; near-identical READMEs collapse to one copy and at most one other markdown file is kept. Any single file above 8% of the budget becomes an outline. The file ranking and exclusion logic is deterministic.

## Decision 21: Tree fidelity, ranked expansion and central modules

- A hidden or collapsed directory is emitted as one summary line and the walk of that path stops immediately. Files under it are never attached to the last visible ancestor, which fixes the zod case where docs/bench/treeshake files appeared beside real packages.
- Directory expansion ranks by source-file count, graph membership and import in-degree. Two levels below the main source root are always expanded when the line budget allows; tooling directories stay summarized. Locale/i18n directories are summarized in the tree even though their files are excluded from the digest.
- Outlines carry the first source line of each exported declaration (capped at 100 characters) alongside kind, name and line range, within the existing token cap.
- Central modules are found generically by import in-degree inside the main source root; an oversized central module is represented by a token-capped preview instead of being dropped by the per-file size limit.

## Decision 22: Skeleton fidelity and evidence-aware selection

- Workspace descent expands the largest package when it holds at least 40% of parsed files and leads the next package by 1.5x; descent inside that package uses its own file count as the denominator, so zod expands into v4/core, v4/classic, v4/mini, v3 and locales while keeping workspace siblings. Expansion decisions and per-node counts are printed by the index CLI.
- Every cross-node edge in the deterministic skeleton is emitted as a verified, solid edge with its original file samples. Model output may only relabel those edges or add dashed edges between existing ids; tooling nodes are merged and classified by path rules before the model runs.
- Flat repositories build a file-level skeleton from resolved imports when the module graph has fewer than six cross-node edges. System input always carries a real README excerpt cut at a paragraph or fence boundary, and generation retries once with a shorter input and smaller output cap if the first call fails.
- Digest selection emits outlines rather than full text for low-evidence files, generates outlines from source when no symbol metadata exists, penalizes type-only modules, and restricts the central tag to high in-degree or top-ranked files. Collapsed tree directories list their highest in-degree files before the summary line.

## Decision 23: Readable diagrams and budget-led digest selection

- The system view counts verified connections from the edges it actually renders, shows the one-line role on each card (with a deterministic "N files, top: <file>" fallback), hides isolated components until requested, and routes edges around unrelated group boxes.
- The dependency view defaults to the deterministic layered module layout; the force layout is an opt-in mode. Labels strip the shared path prefix down to the first informative directory, and locales, legacy versions and tooling stay hidden until requested.
- Digest selection prefers full text up to the per-file cap for top-ranked files, treats files under roughly 400 tokens as full text, emits top-level-only outlines otherwise, excludes demoted tooling directories, and admits up to three design documents when budget remains. The README cap scales with the budget to 8,000 characters and cuts before a code-block lead-in.

## Decision 24: Curated directory, readable graphs and whole-file digest

- **Curated directory:** Trending and GitHub search are gone. `/app` is a paste box plus a fixed eight-repository curated grid; `/api/curated` reads only `repo_index` and reports `ready` when the latest stored row matches the current `INDEX_VERSION`. A curated repo skips the repository quota only when its ready row exists at the resolved head SHA; cold or stale entries charge normally. Prewarm skips only when a current index and both AI caches exist. The daily cron now only purges stale caches.
- **Dependency readability:** The default view keeps the 20 largest and most connected modules and the 40 heaviest edges, with per-node coverage so no selected node is isolated. Layered routing uses four barycenter sweeps, virtual nodes below real nodes, gap lanes and back-edge lanes capped modulo five. Edge paths are polylines; labels have opaque backgrounds and the viewBox unions circles and labels with padding.
- **System readability:** A rank wraps after five cards, cards are 220×100, roles wrap to two lines, and edge labels are placed off cards with overlaps hidden. The canvas renders at a minimum 0.85 scale and scrolls horizontally; prompt input carries member paths and kind hints, version siblings merge, and selection uses size plus weighted degree centrality with extended tooling classification.
- **Digest integrity:** Budget-mode files are included whole or outlined; a file that fits neither is omitted instead of being cut mid-content. Large manifests become short metadata summaries, leading license blocks are stripped before rendering, and files are ranked by package strength (sum of member scores) before per-file density so a package is read as a block.
- **Verification:** Typecheck, lint, 462 tests and the production build pass. Digest eval records manifest summaries and mid-file cuts and fails on any cut; diagram eval records column size and hidden labels and fails on columns over five cards. 1440 px screenshots cover landing, app, repository overview, dependencies, system design, chat, files, settings, pricing and about.

## Decision 25: Structure-only fallback and consistent filters

- A stored design is reused only when every named component id exists in the current skeleton. A structure-only view is never reused and is never persisted as a shared design. A cache miss returns an unpersisted structure view with a Deterministic badge, an "AI summary unavailable" notice and a Retry action that charges one AI unit.
- Skeleton ids get display names from their last meaningful path segment, with the full path in the tooltip; a card truncates only when its measured width cannot hold the text.
- The system canvas scales to fit down to 0.7, then scrolls and starts on the most-connected node. Repeated edge labels are drawn at most once and hidden when they collide with a card or another label.
- The module graph shares the system view's support-path rules, so playground, locale and version directories are classified identically. Labels are placed in edge-free space, so no path crosses a label pill; the viewBox keeps 16 px on every side.
- Digest full mode applies the same default exclusions as the token budget: dot paths, duplicate licenses, boilerplate and placeholder READMEs; design documents survive in both modes and in the tree. Tree sizes come from the index and every included file is kept visible. Large manifests are summarised in both modes and the tree cap is 8% of the budget.
- Index rows only accept resolved commit SHAs; a literal alias can no longer be stored or selected as the latest ready index.
