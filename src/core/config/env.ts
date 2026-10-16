import { z } from "zod";

/**
 * Replore — Environment variable validation via Zod.
 * Obeying Operating Rule 5: Validate every boundary with Zod.
 * Framework-independent (no next/* imports).
 */

const envSchema = z.object({
  // Auth
  AUTH_SECRET: z.string().default("replore-dev-secret-key-at-least-32-chars-long"),
  AUTH_GITHUB_ID: z.string().optional(),
  AUTH_GITHUB_SECRET: z.string().optional(),

  // Database & Cache
  DATABASE_URL: z.string().optional(),
  UPSTASH_REDIS_REST_URL: z.string().optional(),
  UPSTASH_REDIS_REST_TOKEN: z.string().optional(),

  // GitHub
  GITHUB_TOKEN: z.string().optional(),

  // LLM — Gemini Primary
  GEMINI_API_KEY: z.string().optional(),
  GEMINI_SELECTOR_MODEL: z.string().default("gemini-2.0-flash"),
  GEMINI_CHAT_MODEL: z.string().default("gemini-2.0-flash"),
  GEMINI_DEEP_MODEL: z.string().default("gemini-2.0-flash"),

  // LLM — Fallback
  FALLBACK_BASE_URL: z.string().default("https://api.groq.com/openai/v1"),
  FALLBACK_API_KEY: z.string().optional(),
  FALLBACK_MODEL: z.string().default("llama-3.3-70b-versatile"),

  // Feature flags
  ENABLE_WEB_SEARCH: z
    .string()
    .default("false")
    .transform((val) => val === "true"),

  // Limits
  ANON_REPOS_PER_DAY: z.coerce.number().default(2),
  USER_REPOS_PER_DAY: z.coerce.number().default(10),
  ANON_CACHE_MB: z.coerce.number().default(5),
  USER_CACHE_MB: z.coerce.number().default(15),
  ANON_QUESTIONS_PER_DAY: z.coerce.number().default(10),
  USER_QUESTIONS_PER_DAY: z.coerce.number().default(60),
  ANON_GUIDES_PER_DAY: z.coerce.number().default(5),
  USER_GUIDES_PER_DAY: z.coerce.number().default(20),
  ANON_IP_REPOS_PER_DAY: z.coerce.number().default(20),

  GLOBAL_LLM_DAILY_CAP_GEMINI: z.coerce.number().default(1000),
  GLOBAL_LLM_DAILY_CAP_FALLBACK: z.coerce.number().default(500),
  GLOBAL_CPU_MONTHLY_BUDGET_SECONDS: z.coerce.number().default(7200),
  GITHUB_ANON_HOURLY_CAP: z.coerce.number().default(3000),

  MAX_ARCHIVE_MB: z.coerce.number().default(40),
  MAX_SOURCE_MB: z.coerce.number().default(8),
  MAX_FILES_INDEXED: z.coerce.number().default(4000),
  MAX_FILE_KB: z.coerce.number().default(128),
  MAX_UNCOMPRESSED_MB: z.coerce.number().default(300),
  MAX_TAR_ENTRIES: z.coerce.number().default(20000),
  CONTEXT_CHAR_BUDGET_LITE: z.coerce.number().default(120000),
  CONTEXT_CHAR_BUDGET_DEEP: z.coerce.number().default(300000),
  CACHE_GLOBAL_MAX_MB: z.coerce.number().default(300),

  NEXT_PUBLIC_APP_URL: z.string().default("http://localhost:3000"),
  NEXT_PUBLIC_DEMO_VIDEO_URL: z.string().optional(),
  NODE_ENV: z.enum(["development", "production", "test"]).default("development"),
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
