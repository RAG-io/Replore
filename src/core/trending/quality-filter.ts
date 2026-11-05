import { env } from "../config/env";
import type { GitHubSearchItem } from "./github-search";

export interface TrendingRepo {
  fullName: string; description: string; language: string; stars: number; forks: number;
  createdAt: string; pushedAt: string | null; url: string;
}

function denied(fullName: string): boolean {
  const [owner] = fullName.toLowerCase().split("/");
  return env.TRENDING_DENYLIST.split(",").map((entry) => entry.trim().toLowerCase()).filter(Boolean)
    .some((entry) => entry === fullName.toLowerCase() || entry === `${owner}/*`);
}

export function filterTrendingRepos(items: GitHubSearchItem[]): TrendingRepo[] {
  const result: TrendingRepo[] = [];
  for (const item of items) {
    if (!item.description?.trim() || !item.language || item.stargazers_count < env.TRENDING_MIN_STARS || item.fork || item.archived || item.mirror_url || denied(item.full_name)) continue;
    result.push({ fullName: item.full_name, description: item.description.trim(), language: item.language, stars: item.stargazers_count, forks: item.forks_count, createdAt: item.created_at, pushedAt: item.pushed_at, url: item.html_url });
    if (result.length === 30) break;
  }
  return result;
}
