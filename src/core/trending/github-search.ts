import { z } from "zod";
import { createOctokit, wrapGitHubError } from "../github/client";
import type { TrendingLanguageFilter, TrendingPeriod } from "./languages";

const searchItemSchema = z.object({
  full_name: z.string().min(1), description: z.string().nullable(), language: z.string().nullable(),
  stargazers_count: z.number().int().nonnegative(), forks_count: z.number().int().nonnegative(),
  created_at: z.string(), pushed_at: z.string().nullable(), html_url: z.string().url(),
  fork: z.boolean(), archived: z.boolean(), mirror_url: z.string().nullable(),
});

export type GitHubSearchItem = z.infer<typeof searchItemSchema>;

export interface SearchRateLimit {
  limit: number | null;
  remaining: number | null;
  reset: string | null;
  retryAfter: number | null;
}

export interface GitHubSearchResult {
  items: GitHubSearchItem[];
  rateLimit: SearchRateLimit;
}

export class GitHubSearchError extends Error {
  constructor(message: string, readonly status: number | undefined, readonly rateLimit: SearchRateLimit) {
    super(message);
  }
}

function rateLimitFromHeaders(headers: Headers | Record<string, string | number | undefined>): SearchRateLimit {
  const get = (name: string): string | null => headers instanceof Headers
    ? headers.get(name)
    : String(headers[name] ?? headers[name.toLowerCase()] ?? "") || null;
  const asNumber = (value: string | null) => value && /^\d+$/.test(value) ? Number(value) : null;
  const resetEpoch = asNumber(get("x-ratelimit-reset"));
  return {
    limit: asNumber(get("x-ratelimit-limit")),
    remaining: asNumber(get("x-ratelimit-remaining")),
    reset: resetEpoch ? new Date(resetEpoch * 1000).toISOString() : null,
    retryAfter: asNumber(get("retry-after")),
  };
}

export function buildRepositorySearchQuery(period: TrendingPeriod, language: TrendingLanguageFilter, now = new Date()): string {
  const days = period === "week" ? 7 : 30;
  const since = new Date(now);
  since.setUTCDate(since.getUTCDate() - days);
  const date = since.toISOString().slice(0, 10);
  const base = period === "popular"
    ? `pushed:>${date} stars:>5000 archived:false mirror:false is:public`
    : `created:>${date} archived:false mirror:false is:public`;
  return language === "All" ? base : `${base} language:${JSON.stringify(language)}`;
}

export async function searchRepositories(period: TrendingPeriod, language: TrendingLanguageFilter, token?: string, now = new Date()): Promise<GitHubSearchResult> {
  const octokit = createOctokit(token);
  try {
    const response = await octokit.rest.search.repos({
      q: buildRepositorySearchQuery(period, language, now), sort: "stars", order: "desc", per_page: 50,
    });
    return { items: z.array(searchItemSchema).parse(response.data.items), rateLimit: rateLimitFromHeaders(response.headers) };
  } catch (error: unknown) {
    const response = (error as { response?: { headers?: Record<string, string> } }).response;
    throw new GitHubSearchError(
      wrapGitHubError(error).message,
      (error as { status?: number }).status,
      rateLimitFromHeaders(response?.headers ?? {}),
    );
  }
}
