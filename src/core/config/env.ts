import { z } from "zod";

/**
 * Replore — Environment variable validation via Zod.
 * Obeying Operating Rule 5: Validate every boundary with Zod.
 * Framework-independent (no next/* imports).
 */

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
  LLM_TIMEOUT_MS: z.coerce.number().default(30000),

  // Daily repository-ranking snapshots (GitHub Search only)
  TRENDING_SNAPSHOT_TTL_HOURS: z.coerce.number().int().positive().default(72),
  TRENDING_STALE_AFTER_HOURS: z.coerce.number().int().positive().default(36),
  TRENDING_MIN_STARS: z.coerce.number().int().nonnegative().default(20),
  TRENDING_DENYLIST: z.string().default(""),
  TRENDING_SEARCH_DELAY_MS: z.coerce.number().int().nonnegative().default(2500),
  DAILY_JOB_TIME_BUDGET_SECONDS: z.coerce.number().int().positive().default(240),

  // Visitor quotas (defaults from Section 3.2)
  REPOS_PER_DAY: z.coerce.number().default(3),
  QUESTIONS_PER_DAY: z.coerce.number().default(15),
  AI_EXTRAS_PER_DAY: z.coerce.number().default(6),
  DIGESTS_PER_DAY: z.coerce.number().default(10),
  CACHE_WRITE_MB_PER_DAY: z.coerce.number().default(10),
  IP_REPOS_PER_DAY: z.coerce.number().default(20),
  IP_QUESTIONS_PER_DAY: z.coerce.number().default(60),
  IP_AI_EXTRAS_PER_DAY: z.coerce.number().default(20),
  IP_DIGESTS_PER_DAY: z.coerce.number().default(30),

  // Global breakers
  GLOBAL_LLM_DAILY_CAP_GEMINI: z.coerce.number().default(1000),
  GLOBAL_LLM_DAILY_CAP_FALLBACK: z.coerce.number().default(500),
  GLOBAL_CPU_MONTHLY_BUDGET_SECONDS: z.coerce.number().default(7200),
  GITHUB_HOURLY_CAP: z.coerce.number().default(3500),

  // Indexing and digest caps
  MAX_ARCHIVE_MB: z.coerce.number().default(50),
  MAX_UNCOMPRESSED_MB: z.coerce.number().default(100),
  MAX_SOURCE_MB: z.coerce.number().default(8),
  MAX_FILES_INDEXED: z.coerce.number().default(4000),
  MAX_FILE_KB: z.coerce.number().default(128),
  MAX_TAR_ENTRIES: z.coerce.number().default(20000),
  MAX_TREE_PATHS: z.coerce.number().default(20000),
  MAX_WORKSPACE_MANIFESTS: z.coerce.number().default(200),
  MAX_GRAPH_NODES: z.coerce.number().default(40),
  MIN_GRAPH_NODES: z.coerce.number().default(8),
  MIN_GRAPH_EDGES: z.coerce.number().default(5),
  DIGEST_MAX_MB: z.coerce.number().default(2.5),
  DIGEST_MAX_FILES: z.coerce.number().default(1500),
  CONTEXT_CHAR_BUDGET: z.coerce.number().default(120000),
  CACHE_GLOBAL_MAX_MB: z.coerce.number().default(300),

  CRON_SECRET: z.string().optional(),
  NEXT_PUBLIC_DEMO_VIDEO_URL: z.string().optional(),
  NEXT_PUBLIC_APP_URL: z.string().default("http://localhost:3000"),
  NODE_ENV: z.enum(["development", "production", "test"]).default("development"),
}).superRefine((data, ctx) => {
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
      console.error("Environment validation error:", result.error.format());
      throw new Error("Invalid environment configuration: " + JSON.stringify(result.error.issues));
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
