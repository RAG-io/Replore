/**
 * Replore — Product quota and limit defaults.
 *
 * Every numeric value here is the DEFAULT. All can be overridden via env
 * (see env.ts). Nothing here is a hard-coded constant — the spec requires
 * that "free-tier limits and model names are configuration, not constants."
 */

/* ─── Per-user daily quotas ─── */
export const QUOTA_DEFAULTS = {
  /** Distinct repos opened per UTC day */
  anon: {
    reposPerDay: 2,
    fileCacheWritesBytesPerDay: 5 * 1024 * 1024, // 5 MB
    questionsPerDay: 10,
    guidesPerDay: 5,
    deepModeAllowed: false,
  },
  loggedIn: {
    reposPerDay: 10,
    fileCacheWritesBytesPerDay: 15 * 1024 * 1024, // 15 MB
    questionsPerDay: 60,
    guidesPerDay: 20,
    deepModeAllowed: true,
  },
} as const;

/** Deep mode costs 2 question units instead of 1 */
export const DEEP_MODE_QUESTION_COST = 2;

/* ─── Anti-abuse caps ─── */
export const ANTI_ABUSE = {
  /** Anonymous per-IP distinct repos/day (generous for shared NAT) */
  anonIpDistinctReposPerDay: 20,
  /** Per-IP burst limit on expensive POST routes (per minute) */
  postBurstPerMinute: 30,
} as const;

/* ─── Global breakers ─── */
export const GLOBAL_BREAKERS = {
  /** Per provider daily LLM request cap (~70% of real daily quota) */
  llmDailyCap: Number(process.env["GLOBAL_LLM_DAILY_CAP"] ?? 1000),
  /** Monthly CPU budget for indexing (seconds) — default half of Vercel Hobby ~4 CPU-hours */
  cpuMonthlyBudgetSeconds: Number(
    process.env["GLOBAL_CPU_MONTHLY_BUDGET_SECONDS"] ?? 7200
  ),
  /** CPU budget threshold to enter light mode (fraction, 0–1) */
  cpuLightModeThreshold: 0.9,
  /** GitHub anon hourly cap — calls made with shared server PAT */
  githubAnonHourlyCap: Number(
    process.env["GITHUB_ANON_HOURLY_CAP"] ?? 3000
  ),
} as const;

/* ─── Indexing limits ─── */
export const INDEXING = {
  /** Max repo size to index (tarball bytes) */
  maxRepoTarballBytes: 100 * 1024 * 1024, // 100 MB
  /** Max files to index per repo */
  maxFilesPerRepo: 10_000,
  /** Max single file size to cache/parse */
  maxFileSizeBytes: 512 * 1024, // 512 KB
  /** Max dependencies to check for advisories (E4) */
  maxDepsForAdvisories: 200,
  /** Files loaded per normal question */
  normalModeFileLimit: 25,
  /** Files loaded per deep-mode question */
  deepModeFileLimit: 50,
} as const;

/* ─── LLM configuration ─── */
export const LLM_DEFAULTS = {
  /** Max tokens for normal responses */
  maxOutputTokens: 4096,
  /** Max tokens for deep responses */
  maxOutputTokensDeep: 8192,
  /** Temperature */
  temperature: 0.2,
  /** Max retries for structured output repair */
  structuredOutputRetries: 1,
} as const;
