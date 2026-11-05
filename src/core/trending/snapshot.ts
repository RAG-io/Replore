import { z } from "zod";
import type { TrendingLanguageFilter, TrendingPeriod } from "./languages";
import type { TrendingRepo } from "./quality-filter";

export const trendingSnapshotSchema = z.object({
  items: z.array(z.object({ fullName: z.string(), description: z.string(), language: z.string(), stars: z.number(), forks: z.number(), createdAt: z.string(), pushedAt: z.string().nullable(), url: z.string().url() })).max(30),
  fetchedAt: z.string(), snapshotDate: z.string(),
});
export type TrendingSnapshot = z.infer<typeof trendingSnapshotSchema>;

export function trendingSnapshotKey(period: TrendingPeriod, language: TrendingLanguageFilter): string {
  return `trending:${period}:${language}`;
}

export function makeSnapshot(items: TrendingRepo[], now = new Date()): TrendingSnapshot {
  return { items, fetchedAt: now.toISOString(), snapshotDate: now.toISOString().slice(0, 10) };
}
