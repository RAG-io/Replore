import { z } from "zod";

/**
 * Replore — Environment variable validation via Zod.
 * Obeying Operating Rule 5: Validate every boundary with Zod.
 * Framework-independent (no next/* imports).
 */

function envNumber(defaultValue: number, options?: { int?: boolean; positive?: boolean; nonnegative?: boolean }) {
  return z.preprocess((val, ctx) => {
    if (val === undefined || val === "") return defaultValue;
    if (typeof val === "number") {
      if (Number.isNaN(val)) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, message: "must be a number" });
        return z.NEVER;
      }
      return val;
    }
    if (typeof val === "string") {
      const trimmed = val.trim();
      if (!/^-?\d+(?:\.\d+)?$/.test(trimmed)) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, message: "must be a number" });
        return z.NEVER;
      }
      const num = Number(trimmed);
      if (Number.isNaN(num)) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, message: "must be a number" });
        return z.NEVER;
      }
      if (options?.int && !Number.isInteger(num)) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, message: "must be an integer" });
        return z.NEVER;
      }
      if (options?.positive && num <= 0) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, message: "must be positive" });
        return z.NEVER;
      }
      if (options?.nonnegative && num < 0) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, message: "must be non-negative" });
        return z.NEVER;
      }
      return num;
    }
    ctx.addIssue({ code: z.ZodIssueCode.custom, message: "must be a number" });
    return z.NEVER;
  }, z.number().default(defaultValue));
}

export const envSchema = z.object({
  // Security / Identity
  COOKIE_SECRET: z.string().default("replore-dev-secret-key-at-least-32-chars-long"),

  // Data
  DATABASE_URL: z.string().optional(),
  DATABASE_URL_UNPOOLED: z.string().optional(),
  UPSTASH_REDIS_REST_URL: z.string().optional(),
  UPSTASH_REDIS_REST_TOKEN: z.string().optional(),

  // GitHub (one shared token for the whole app; public-repo read-only)
  GITHUB_SERVER_PAT: z.string().optional(),
  GITHUB_TOKEN: z.string().optional(),

  // LLM — Gemini Primary
  GEMINI_API_KEY: z.string().optional(),
  GEMINI_MODEL: z.string().default("gemini-2.5-flash"),
  GEMINI_SELECTOR_MODEL: z.string().default("gemini-2.5-flash"),
  GEMINI_CHAT_MODEL: z.string().default("gemini-2.5-flash"),

  // LLM — Fallback (OpenAI-compatible)
  FALLBACK_BASE_URL: z.string().default("https://api.groq.com/openai/v1"),
  FALLBACK_API_KEY: z.string().optional(),
  FALLBACK_MODEL: z.string().default("llama-3.3-70b-versatile"),
  LLM_TIMEOUT_MS: envNumber(30000),

  // Daily repository-ranking snapshots (GitHub Search only)
  TRENDING_SNAPSHOT_TTL_HOURS: envNumber(72, { int: true, positive: true }),
  TRENDING_STALE_AFTER_HOURS: envNumber(36, { int: true, positive: true }),
  TRENDING_MIN_STARS: envNumber(20, { int: true, nonnegative: true }),
  TRENDING_DENYLIST: z.string().default(""),
  TRENDING_SEARCH_DELAY_MS: envNumber(2500, { int: true, nonnegative: true }),
  DAILY_JOB_TIME_BUDGET_SECONDS: envNumber(240, { int: true, positive: true }),

  // Visitor quotas
  REPOS_PER_DAY: envNumber(3),
  QUESTIONS_PER_DAY: envNumber(15),
  AI_EXTRAS_PER_DAY: envNumber(6),
  DIGESTS_PER_DAY: envNumber(10),
  CACHE_WRITE_MB_PER_DAY: envNumber(10),
  IP_REPOS_PER_DAY: envNumber(20),
  IP_QUESTIONS_PER_DAY: envNumber(60),
  IP_AI_EXTRAS_PER_DAY: envNumber(20),
  IP_DIGESTS_PER_DAY: envNumber(30),

  // Global breakers
  GLOBAL_LLM_DAILY_CAP_GEMINI: envNumber(1000),
  GLOBAL_LLM_DAILY_CAP_FALLBACK: envNumber(500),
  GLOBAL_CPU_MONTHLY_BUDGET_SECONDS: envNumber(7200),
  GITHUB_HOURLY_CAP: envNumber(3500),

  // Indexing and digest caps
  MAX_ARCHIVE_MB: envNumber(50),
  MAX_UNCOMPRESSED_MB: envNumber(100),
  MAX_SOURCE_MB: envNumber(8),
  MAX_FILES_INDEXED: envNumber(4000),
  MAX_FILE_KB: envNumber(128),
  MAX_TAR_ENTRIES: envNumber(20000),
  MAX_TREE_PATHS: envNumber(60000),
  MAX_WORKSPACE_MANIFESTS: envNumber(200),
  MAX_GRAPH_NODES: envNumber(40),
  MIN_GRAPH_NODES: envNumber(8),
  MIN_GRAPH_EDGES: envNumber(5),
  DIGEST_MAX_MB: envNumber(2.5),
  DIGEST_MAX_FILES: envNumber(1500),
  CONTEXT_CHAR_BUDGET: envNumber(120000),
  CACHE_GLOBAL_MAX_MB: envNumber(300),

  CRON_SECRET: z.string().optional(),
  NEXT_PUBLIC_DEMO_VIDEO_URL: z.string().optional(),
  NEXT_PUBLIC_APP_URL: z.string().default("http://localhost:3000"),
  NODE_ENV: z.enum(["development", "production", "test"]).default("development"),
}).superRefine((data, ctx) => {
  if (data.MAX_TREE_PATHS < 60000) {
    console.warn("MAX_TREE_PATHS overrides the default; large repositories will be rejected");
  }
  if (data.NODE_ENV === "production") {
    const secret = data.COOKIE_SECRET;
    const isTooShort = !secret || secret.length < 32;
    const isPlaceholder =
      secret === "replore-development-secret-must-be-at-least-32-chars-long" ||
      secret === "replore-dev-secret-key-at-least-32-chars-long";
    if (isTooShort || isPlaceholder) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["COOKIE_SECRET"],
        message:
          "In production, COOKIE_SECRET must be at least 32 characters and must not match the default placeholder.",
      });
    }

    const cronSecret = data.CRON_SECRET;
    if (!cronSecret || cronSecret.length < 16) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["CRON_SECRET"],
        message: "In production, CRON_SECRET must be at least 16 characters.",
      });
    }
  }
});

export type Env = z.infer<typeof envSchema>;

let parsedEnv: Env | null = null;

export function getEnv(): Env {
  if (!parsedEnv) {
    const result = envSchema.safeParse(process.env);
    if (!result.success) {
      const loggedVars = new Set<string>();
      for (const issue of result.error.issues) {
        const varName = String(issue.path[0] ?? "UNKNOWN");
        if (!loggedVars.has(varName)) {
          loggedVars.add(varName);
          console.error(`Invalid environment variable: ${varName} ${issue.message}`);
        }
      }
      throw new Error(
        "Invalid environment configuration: " +
          Array.from(loggedVars)
            .map((v) => `${v} must be valid`)
            .join(", ")
      );
    }
    parsedEnv = result.data;
  }
  return parsedEnv;
}

export const env = new Proxy({} as Env, {
  get(_target, prop: string) {
    const e = getEnv();
    return e[prop as keyof Env];
  },
});
