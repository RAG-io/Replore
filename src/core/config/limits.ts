import { env } from "./env";

/**
 * Replore — Product quota and limit defaults.
 *
 * Section 3 & 7: Free-tier limits and model names are configuration, not constants.
 * Everything numeric comes from config/limits.ts + env.
 * Guest-only single visitor model.
 */

export const QUOTA_LIMITS = {
  get reposPerDay() {
    return env.REPOS_PER_DAY;
  },
  get fileCacheBytesPerDay() {
    return env.CACHE_WRITE_MB_PER_DAY * 1024 * 1024;
  },
  get questionsPerDay() {
    return env.QUESTIONS_PER_DAY;
  },
  get aiExtrasPerDay() {
    return env.AI_EXTRAS_PER_DAY;
  },
  get digestsPerDay() {
    return env.DIGESTS_PER_DAY;
  },
} as const;

export const ANTI_ABUSE = {
  get ipReposPerDay() {
    return env.IP_REPOS_PER_DAY;
  },
  get ipQuestionsPerDay() {
    return env.IP_QUESTIONS_PER_DAY;
  },
  get ipAiExtrasPerDay() {
    return env.IP_AI_EXTRAS_PER_DAY;
  },
  get ipDigestsPerDay() {
    return env.IP_DIGESTS_PER_DAY;
  },
  postBurstPerMinute: 30,
  fileTreeBurstPerMinute: 60,
} as const;

export const GLOBAL_BREAKERS = {
  get llmDailyCapGemini() {
    return env.GLOBAL_LLM_DAILY_CAP_GEMINI;
  },
  get llmDailyCapFallback() {
    return env.GLOBAL_LLM_DAILY_CAP_FALLBACK;
  },
  get cpuMonthlyBudgetSeconds() {
    return env.GLOBAL_CPU_MONTHLY_BUDGET_SECONDS;
  },
  cpuLightModeThreshold: 0.9,
  cpuDigestRefuseThreshold: 0.98,
  get githubHourlyCap() {
    return env.GITHUB_HOURLY_CAP;
  },
} as const;

export const INDEXING_LIMITS = {
  get maxArchiveBytes() {
    return env.MAX_ARCHIVE_MB * 1024 * 1024;
  },
  get maxSourceBytes() {
    return env.MAX_SOURCE_MB * 1024 * 1024;
  },
  get maxFilesIndexed() {
    return env.MAX_FILES_INDEXED;
  },
  get maxFileBytes() {
    return env.MAX_FILE_KB * 1024;
  },
  get maxUncompressedBytes() {
    return env.MAX_UNCOMPRESSED_MB * 1024 * 1024;
  },
  get maxTarEntries() {
    return env.MAX_TAR_ENTRIES;
  },
  get maxTreePaths() {
    return env.MAX_TREE_PATHS;
  },
  get maxWorkspaceManifests() {
    return env.MAX_WORKSPACE_MANIFESTS;
  },
  get contextCharBudget() {
    return env.CONTEXT_CHAR_BUDGET;
  },
  normalModeFileLimit: 25,
} as const;

export const FULL_MODE_TOKEN_CAP = 300_000;

export const DIGEST_LIMITS = {
  get maxDigestBytes() {
    return env.DIGEST_MAX_MB * 1024 * 1024;
  },
  get maxDigestFiles() {
    return env.DIGEST_MAX_FILES;
  },
} as const;
