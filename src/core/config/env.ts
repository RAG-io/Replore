/**
 * Replore — Environment variable configuration.
 *
 * Every secret/service URL comes from env vars. This file validates
 * them at startup and exports typed accessors. In the full build,
 * these would be validated with zod at import time.
 *
 * NOTE: Do not import next/* here — this file lives in src/core/
 * and must remain framework-independent.
 */

function required(key: string): string {
  const value = process.env[key];
  if (!value) {
    throw new Error(`Missing required environment variable: ${key}`);
  }
  return value;
}

function optional(key: string, fallback: string): string {
  return process.env[key] ?? fallback;
}

/** Lazy accessor — avoids crashing at import time during build */
export const env = {
  /* ─── Auth ─── */
  get AUTH_SECRET() {
    return required("AUTH_SECRET");
  },
  get GITHUB_CLIENT_ID() {
    return required("GITHUB_CLIENT_ID");
  },
  get GITHUB_CLIENT_SECRET() {
    return required("GITHUB_CLIENT_SECRET");
  },

  /* ─── GitHub ─── */
  get GITHUB_PAT() {
    return required("GITHUB_PAT");
  },

  /* ─── Database ─── */
  get DATABASE_URL() {
    return required("DATABASE_URL");
  },

  /* ─── Redis ─── */
  get UPSTASH_REDIS_REST_URL() {
    return required("UPSTASH_REDIS_REST_URL");
  },
  get UPSTASH_REDIS_REST_TOKEN() {
    return required("UPSTASH_REDIS_REST_TOKEN");
  },

  /* ─── LLM — Primary (Gemini) ─── */
  get GEMINI_API_KEY() {
    return required("GEMINI_API_KEY");
  },
  get GEMINI_MODEL() {
    return optional("GEMINI_MODEL", "gemini-2.0-flash");
  },
  get GEMINI_MODEL_DEEP() {
    return optional("GEMINI_MODEL_DEEP", "gemini-2.5-flash-preview-05-20");
  },

  /* ─── LLM — Fallback ─── */
  get FALLBACK_LLM_BASE_URL() {
    return optional("FALLBACK_LLM_BASE_URL", "https://api.groq.com/openai/v1");
  },
  get FALLBACK_LLM_API_KEY() {
    return optional("FALLBACK_LLM_API_KEY", "");
  },
  get FALLBACK_LLM_MODEL() {
    return optional("FALLBACK_LLM_MODEL", "llama-3.3-70b-versatile");
  },

  /* ─── App ─── */
  get NEXTAUTH_URL() {
    return optional("NEXTAUTH_URL", "http://localhost:3000");
  },
  get NODE_ENV() {
    return optional("NODE_ENV", "development");
  },

  /** Feature flags */
  get FEATURE_WEB_SEARCH() {
    return optional("FEATURE_WEB_SEARCH", "false") === "true";
  },
} as const;
