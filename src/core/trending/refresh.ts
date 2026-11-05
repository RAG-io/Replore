import { env } from "../config/env";
import { reserveGitHubOperation, GITHUB_OPERATION_ESTIMATES } from "../github/budget";
import { redis } from "../redis/client";
import { GitHubSearchError, type GitHubSearchResult, type SearchRateLimit, searchRepositories } from "./github-search";
import { TRENDING_LANGUAGES, type TrendingLanguageFilter, type TrendingPeriod } from "./languages";
import { filterTrendingRepos } from "./quality-filter";
import { makeSnapshot, trendingSnapshotKey } from "./snapshot";

export interface TrendingRefreshResult {
  partial: boolean; refreshed: string[]; failed: string[]; skipped: string[]; remaining: string[];
  rateLimit: SearchRateLimit | null; authenticated: boolean | null; error?: string;
}

const periods: TrendingPeriod[] = ["week", "month", "popular"];
const languages: TrendingLanguageFilter[] = ["All", ...TRENDING_LANGUAGES];
const pause = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

function remainingKeys(combinations: { period: TrendingPeriod; language: TrendingLanguageFilter }[], index: number): string[] {
  return combinations.slice(index).map((item) => trendingSnapshotKey(item.period, item.language));
}

function waitMsForRateLimit(rateLimit: SearchRateLimit): number | null {
  if (rateLimit.retryAfter !== null) return rateLimit.retryAfter * 1000;
  if (rateLimit.reset) return Math.max(0, new Date(rateLimit.reset).getTime() - Date.now());
  return null;
}

export interface RefreshDependencies {
  search?: (period: TrendingPeriod, language: TrendingLanguageFilter, token?: string, now?: Date) => Promise<GitHubSearchResult>;
  sleep?: (ms: number) => Promise<void>;
  nowMs?: () => number;
}

export async function refreshTrending(now = new Date(), dependencies: RefreshDependencies = {}): Promise<TrendingRefreshResult> {
  const search = dependencies.search ?? searchRepositories;
  const sleep = dependencies.sleep ?? pause;
  const nowMs = dependencies.nowMs ?? Date.now;
  const reservation = await reserveGitHubOperation(GITHUB_OPERATION_ESTIMATES.dailyRefresh);
  const combinations = periods.flatMap((period) => languages.map((language) => ({ period, language })));
  const refreshed: string[] = []; const failed: string[] = []; const skipped: string[] = [];
  const started = nowMs(); let requests = 0; let stopped = false;
  let lastRateLimit: SearchRateLimit | null = null;
  let authenticated: boolean | null = null;
  try {
    for (let index = 0; index < combinations.length; index++) {
      const combination = combinations[index]!;
      const key = trendingSnapshotKey(combination.period, combination.language);
      if ((nowMs() - started) / 1000 >= env.DAILY_JOB_TIME_BUDGET_SECONDS) {
        return { partial: true, refreshed, failed, skipped, remaining: remainingKeys(combinations, index), rateLimit: lastRateLimit, authenticated };
      }
      if (stopped) { skipped.push(key); continue; }
      let retried = false;
      while (true) {
        try {
          const response = await search(combination.period, combination.language, undefined, now);
          requests++;
          lastRateLimit = response.rateLimit;
          authenticated = response.rateLimit.limit === null ? authenticated : response.rateLimit.limit >= 30;
          if (requests === 1 && response.rateLimit.limit !== null && response.rateLimit.limit <= 10) {
            failed.push(key);
            skipped.push(...remainingKeys(combinations, index + 1));
            return { partial: true, refreshed, failed, skipped, remaining: [], rateLimit: lastRateLimit, authenticated, error: "Search requests are unauthenticated" };
          }
          const items = filterTrendingRepos(response.items);
          if (items.length < 5) { failed.push(key); break; }
          await redis.set(key, makeSnapshot(items, now), { ex: env.TRENDING_SNAPSHOT_TTL_HOURS * 3600 });
          refreshed.push(key);
          break;
        } catch (error: unknown) {
          requests++;
          const searchError = error instanceof GitHubSearchError ? error : undefined;
          if (searchError) {
            lastRateLimit = searchError.rateLimit;
            authenticated = searchError.rateLimit.limit === null ? authenticated : searchError.rateLimit.limit >= 30;
          }
          const status = (error as { status?: number }).status;
          const message = error instanceof Error ? error.message : "";
          const rateLimited = status === 403 || status === 429 || message.includes("GITHUB_RATE_LIMITED");
          const waitMs = searchError ? waitMsForRateLimit(searchError.rateLimit) : null;
          const withinBudget = (nowMs() - started + (waitMs ?? 0)) / 1000 < env.DAILY_JOB_TIME_BUDGET_SECONDS;
          if (rateLimited && !retried && waitMs !== null && waitMs <= 60_000 && withinBudget) {
            retried = true;
            await sleep(waitMs);
            continue;
          }
          failed.push(key);
          if (rateLimited) stopped = true;
          break;
        }
      }
      if (index < combinations.length - 1 && !stopped) await sleep(env.TRENDING_SEARCH_DELAY_MS);
    }
    return { partial: failed.length > 0 || skipped.length > 0, refreshed, failed, skipped, remaining: [], rateLimit: lastRateLimit, authenticated };
  } finally {
    await reservation.refundUnused(requests).catch(() => {});
  }
}
