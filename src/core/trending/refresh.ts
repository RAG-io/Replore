import { env } from "../config/env";
import { reserveGitHubOperation, GITHUB_OPERATION_ESTIMATES } from "../github/budget";
import { redis } from "../redis/client";
import { searchRepositories } from "./github-search";
import { TRENDING_LANGUAGES, type TrendingLanguageFilter, type TrendingPeriod } from "./languages";
import { filterTrendingRepos } from "./quality-filter";
import { makeSnapshot, trendingSnapshotKey } from "./snapshot";

export interface TrendingRefreshResult { partial: boolean; refreshed: string[]; failed: string[]; skipped: string[]; remaining: string[] }

const periods: TrendingPeriod[] = ["week", "month", "popular"];
const languages: TrendingLanguageFilter[] = ["All", ...TRENDING_LANGUAGES];
const pause = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

export async function refreshTrending(now = new Date()): Promise<TrendingRefreshResult> {
  const reservation = await reserveGitHubOperation(GITHUB_OPERATION_ESTIMATES.dailyRefresh);
  const combinations = periods.flatMap((period) => languages.map((language) => ({ period, language })));
  const refreshed: string[] = []; const failed: string[] = []; const skipped: string[] = [];
  const started = Date.now(); let requests = 0; let stopped = false;
  try {
    for (let index = 0; index < combinations.length; index++) {
      const combination = combinations[index]!;
      const key = trendingSnapshotKey(combination.period, combination.language);
      if ((Date.now() - started) / 1000 >= env.DAILY_JOB_TIME_BUDGET_SECONDS) {
        return { partial: true, refreshed, failed, skipped, remaining: combinations.slice(index).map((item) => trendingSnapshotKey(item.period, item.language)) };
      }
      if (stopped) { skipped.push(key); continue; }
      try {
        const raw = await searchRepositories(combination.period, combination.language, undefined, now);
        requests++;
        const items = filterTrendingRepos(raw);
        if (items.length < 5) { failed.push(key); continue; }
        await redis.set(key, makeSnapshot(items, now), { ex: env.TRENDING_SNAPSHOT_TTL_HOURS * 3600 });
        refreshed.push(key);
      } catch (error: unknown) {
        requests++;
        failed.push(key);
        const status = (error as { status?: number }).status;
        const message = error instanceof Error ? error.message : "";
        if (status === 403 || status === 429 || message.includes("GITHUB_RATE_LIMITED")) stopped = true;
      }
      if (index < combinations.length - 1 && !stopped) await pause(env.TRENDING_SEARCH_DELAY_MS);
    }
    return { partial: failed.length > 0 || skipped.length > 0, refreshed, failed, skipped, remaining: [] };
  } finally {
    await reservation.refundUnused(requests).catch(() => {});
  }
}
