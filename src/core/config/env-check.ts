import { envSchema } from "./env";

/**
 * Production environment validation used by `pnpm check:env`.
 *
 * This module only inspects the object it is given. It never reads a file and
 * never returns a value: callers receive a status per variable name so the CLI
 * can print a table without exposing secrets.
 */

export type EnvStatus = "OK" | "MISSING" | "INVALID";

export type EnvRecord = Record<string, string | undefined>;

export interface EnvCheckRow {
  name: string;
  status: EnvStatus;
  detail?: string;
}

export interface EnvCheckResult {
  rows: EnvCheckRow[];
  problems: number;
  ok: boolean;
}

interface RequiredVariable {
  name: string;
  /** An accepted alternative name, e.g. GITHUB_TOKEN for GITHUB_SERVER_PAT. */
  alias?: string;
  /** Static explanation shown instead of a value. */
  hint?: string;
}

const REQUIRED: readonly RequiredVariable[] = [
  { name: "COOKIE_SECRET", hint: "at least 32 characters, not the development placeholder" },
  { name: "DATABASE_URL", hint: "Neon pooled connection string" },
  { name: "DATABASE_URL_UNPOOLED", hint: "Neon direct connection string" },
  { name: "UPSTASH_REDIS_REST_URL", hint: "Upstash REST endpoint" },
  { name: "UPSTASH_REDIS_REST_TOKEN", hint: "Upstash REST token" },
  { name: "GITHUB_SERVER_PAT", alias: "GITHUB_TOKEN", hint: "public read-only GitHub token" },
  { name: "GEMINI_API_KEY", hint: "Gemini API key" },
  { name: "GEMINI_MODEL", hint: "primary model name" },
  { name: "FALLBACK_MODEL", hint: "fallback model name" },
  { name: "CRON_SECRET", hint: "at least 16 characters" },
  { name: "NEXT_PUBLIC_APP_URL", hint: "https canonical URL" },
] as const;

const OPTIONAL_KEYS: readonly string[] = [
  "GITHUB_TOKEN",
  "FALLBACK_BASE_URL",
  "FALLBACK_API_KEY",
  "GEMINI_SELECTOR_MODEL",
  "GEMINI_CHAT_MODEL",
  "NEXT_PUBLIC_DEMO_VIDEO_URL",
  "LLM_TIMEOUT_MS",
  "REPOS_PER_DAY",
  "QUESTIONS_PER_DAY",
  "AI_EXTRAS_PER_DAY",
  "DIGESTS_PER_DAY",
  "CACHE_WRITE_MB_PER_DAY",
  "IP_REPOS_PER_DAY",
  "IP_QUESTIONS_PER_DAY",
  "IP_AI_EXTRAS_PER_DAY",
  "IP_DIGESTS_PER_DAY",
  "GLOBAL_LLM_DAILY_CAP_GEMINI",
  "GLOBAL_LLM_DAILY_CAP_FALLBACK",
  "GLOBAL_CPU_MONTHLY_BUDGET_SECONDS",
  "GITHUB_HOURLY_CAP",
  "MAX_ARCHIVE_MB",
  "MAX_UNCOMPRESSED_MB",
  "MAX_SOURCE_MB",
  "MAX_FILES_INDEXED",
  "MAX_FILE_KB",
  "MAX_TAR_ENTRIES",
  "MAX_TREE_PATHS",
  "MAX_WORKSPACE_MANIFESTS",
  "MAX_GRAPH_NODES",
  "MIN_GRAPH_NODES",
  "MIN_GRAPH_EDGES",
  "DIGEST_MAX_MB",
  "DIGEST_MAX_FILES",
  "CONTEXT_CHAR_BUDGET",
  "CACHE_GLOBAL_MAX_MB",
  "MAX_INDEX_SNAPSHOTS",
  "LLM_CALLS_RETENTION_DAYS",
] as const;

function raw(env: EnvRecord, name: string): string {
  const value = env[name];
  return typeof value === "string" ? value.trim() : "";
}

function parseUrl(value: string): URL | null {
  try {
    return new URL(value);
  } catch {
    return null;
  }
}

function isLocalHostname(hostname: string): boolean {
  const host = hostname.toLowerCase();
  return host === "localhost" || host === "127.0.0.1" || host === "::1" || host === "[::1]";
}

function issueMap(env: EnvRecord): Map<string, string> {
  const issues = new Map<string, string>();
  const result = envSchema.safeParse({ ...env, NODE_ENV: "production" });
  if (result.success) return issues;

  for (const issue of result.error.issues) {
    const name = String(issue.path[0] ?? "");
    if (!name || issues.has(name)) continue;
    issues.set(name, issue.message);
  }
  return issues;
}

function customIssue(
  env: EnvRecord,
  name: string,
  issues: Map<string, string>
): string | undefined {
  if (issues.has(name)) return issues.get(name);

  switch (name) {
    case "NEXT_PUBLIC_APP_URL": {
      const parsed = parseUrl(raw(env, name));
      if (!parsed) return "must be a valid URL";
      if (parsed.protocol !== "https:") return "must use https in production";
      if (isLocalHostname(parsed.hostname)) return "must not point at localhost in production";
      return undefined;
    }
    case "DATABASE_URL": {
      const parsed = parseUrl(raw(env, name));
      if (!parsed) return "must be a valid postgres URL";
      if (!["postgres:", "postgresql:"].includes(parsed.protocol)) {
        return "must be a postgres URL";
      }
      if (!parsed.hostname.includes("-pooler")) {
        return "must be the pooled host (hostname contains -pooler)";
      }
      return undefined;
    }
    case "DATABASE_URL_UNPOOLED": {
      const parsed = parseUrl(raw(env, name));
      if (!parsed) return "must be a valid postgres URL";
      if (!["postgres:", "postgresql:"].includes(parsed.protocol)) {
        return "must be a postgres URL";
      }
      if (parsed.hostname.includes("-pooler")) {
        return "must be the direct host, not the -pooler host";
      }
      if (raw(env, "DATABASE_URL") === raw(env, name)) {
        return "must differ from DATABASE_URL";
      }
      return undefined;
    }
    case "UPSTASH_REDIS_REST_URL": {
      const parsed = parseUrl(raw(env, name));
      if (!parsed) return "must be a valid URL";
      if (parsed.protocol !== "https:") return "must use https in production";
      if (isLocalHostname(parsed.hostname)) return "must not point at localhost in production";
      return undefined;
    }
    default:
      return undefined;
  }
}

/**
 * Validate a process environment as production configuration.
 *
 * Required variables are always listed. Optional variables are listed only when
 * they are present, so the table stays readable and a clean run is obvious.
 */
export function checkEnv(env: EnvRecord = process.env): EnvCheckResult {
  const issues = issueMap(env);
  const rows: EnvCheckRow[] = [];

  for (const variable of REQUIRED) {
    const value = raw(env, variable.name);
    if (!value) {
      if (variable.alias && raw(env, variable.alias)) {
        rows.push({
          name: variable.name,
          status: "OK",
          detail: `using ${variable.alias}`,
        });
        continue;
      }
      rows.push({
        name: variable.name,
        status: "MISSING",
        detail: variable.hint,
      });
      continue;
    }

    const detail = customIssue(env, variable.name, issues);
    if (detail) {
      rows.push({ name: variable.name, status: "INVALID", detail });
      continue;
    }

    rows.push({ name: variable.name, status: "OK" });
  }

  for (const name of OPTIONAL_KEYS) {
    if (!raw(env, name)) continue;
    const detail = issues.get(name);
    rows.push(
      detail
        ? { name, status: "INVALID", detail }
        : { name, status: "OK", detail: "optional" }
    );
  }

  const problems = rows.filter((row) => row.status !== "OK").length;
  return { rows, problems, ok: problems === 0 };
}

export function formatEnvCheck(result: EnvCheckResult): string {
  const nameWidth = Math.max(28, ...result.rows.map((row) => row.name.length));
  const statusWidth = 8;
  const lines = [
    `${"VARIABLE".padEnd(nameWidth)}  ${"STATUS".padEnd(statusWidth)}  DETAIL`,
    `${"-".repeat(nameWidth)}  ${"-".repeat(statusWidth)}  ${"-".repeat(6)}`,
  ];

  for (const row of result.rows) {
    lines.push(
      `${row.name.padEnd(nameWidth)}  ${row.status.padEnd(statusWidth)}  ${row.detail ?? ""}`.trimEnd()
    );
  }

  lines.push("");
  lines.push(
    result.ok
      ? `Environment OK: ${result.rows.length} variables checked.`
      : `Environment check failed: ${result.problems} problem(s).`
  );
  return lines.join("\n");
}
