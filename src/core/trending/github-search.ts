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

export async function searchRepositories(period: TrendingPeriod, language: TrendingLanguageFilter, token?: string, now = new Date()): Promise<GitHubSearchItem[]> {
  const octokit = createOctokit(token);
  try {
    const response = await octokit.rest.search.repos({
      q: buildRepositorySearchQuery(period, language, now), sort: "stars", order: "desc", per_page: 50,
    });
    return z.array(searchItemSchema).parse(response.data.items);
  } catch (error: unknown) {
    throw wrapGitHubError(error);
  }
}
