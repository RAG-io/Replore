import { env } from "./env";

/**
 * Replore — Product quota and limit defaults.
 *
 * Section 3 & 7: Free-tier limits and model names are configuration, not constants.
 * Everything numeric comes from config/limits.ts + env.
 */

export const QUOTA_LIMITS = {
  anon: {
    get reposPerDay() {
      return env.ANON_REPOS_PER_DAY;
    },
    get fileCacheBytesPerDay() {
      return env.ANON_CACHE_MB * 1024 * 1024;
    },
    get questionsPerDay() {
      return env.ANON_QUESTIONS_PER_DAY;
    },
    get guidesPerDay() {
      return env.ANON_GUIDES_PER_DAY;
    },
    deepModeAllowed: false,
  },
  loggedIn: {
    get reposPerDay() {
      return env.USER_REPOS_PER_DAY;
    },
    get fileCacheBytesPerDay() {
      return env.USER_CACHE_MB * 1024 * 1024;
    },
    get questionsPerDay() {
      return env.USER_QUESTIONS_PER_DAY;
    },
    get guidesPerDay() {
      return env.USER_GUIDES_PER_DAY;
    },
    deepModeAllowed: true,
  },
} as const;

export const ANTI_ABUSE = {
  get anonIpDistinctReposPerDay() {
    return env.ANON_IP_REPOS_PER_DAY;
  },
  postBurstPerMinute: 30,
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
  get githubAnonHourlyCap() {
    return env.GITHUB_ANON_HOURLY_CAP;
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
  get contextCharBudgetLite() {
    return env.CONTEXT_CHAR_BUDGET_LITE;
  },
  get contextCharBudgetDeep() {
    return env.CONTEXT_CHAR_BUDGET_DEEP;
  },
  normalModeFileLimit: 25,
  deepModeFileLimit: 50,
} as const;
