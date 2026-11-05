import { and, asc, eq, lt } from "drizzle-orm";
import { env } from "../config/env";
import { db } from "../db/client";
import { fileBlobCache, repoIndex, repoInsights } from "../db/schema";
import { redis } from "../redis/client";
import { refreshTrending } from "../trending/refresh";

export interface DailyTaskResult { name: string; ok: boolean; durationMs: number; detail: string }
export interface DailyJobResult { ok: boolean; tasks: DailyTaskResult[] }

/** Best-effort bounded cache eviction; never changes schema or indexed content semantics. */
export async function purgeCaches(): Promise<{ deletedBlobs: number; deletedIndexes: number; deletedInsights: number }> {
  const cutoff = new Date(Date.now() - 48 * 60 * 60 * 1000);
  const stale = await db.delete(fileBlobCache).where(lt(fileBlobCache.lastUsedAt, cutoff)).returning({ blobSha: fileBlobCache.blobSha });
  const maxBytes = env.CACHE_GLOBAL_MAX_MB * 1024 * 1024;
  const blobs = await db.select({ blobSha: fileBlobCache.blobSha, size: fileBlobCache.size }).from(fileBlobCache).orderBy(asc(fileBlobCache.lastUsedAt));
  let total = blobs.reduce((sum, row) => sum + row.size, 0);
  let deletedBlobs = stale.length;
  for (const blob of blobs) {
    if (total <= maxBytes) break;
    await db.delete(fileBlobCache).where(eq(fileBlobCache.blobSha, blob.blobSha));
    total -= blob.size; deletedBlobs++;
  }
  // Index/insight rows have variable TOAST sizes; evict their oldest rows only when blob data alone did not restore the configured budget.
  let deletedIndexes = 0; let deletedInsights = 0;
  if (total > maxBytes) {
    const [index] = await db.select({ owner: repoIndex.owner, repo: repoIndex.repo, commitSha: repoIndex.commitSha }).from(repoIndex).orderBy(asc(repoIndex.lastUsedAt)).limit(1);
    if (index) { await db.delete(repoIndex).where(and(eq(repoIndex.owner, index.owner), eq(repoIndex.repo, index.repo), eq(repoIndex.commitSha, index.commitSha))); deletedIndexes = 1; }
    const [insight] = await db.select({ owner: repoInsights.owner, repo: repoInsights.repo, commitSha: repoInsights.commitSha, kind: repoInsights.kind }).from(repoInsights).orderBy(asc(repoInsights.createdAt)).limit(1);
    if (insight) { await db.delete(repoInsights).where(and(eq(repoInsights.owner, insight.owner), eq(repoInsights.repo, insight.repo), eq(repoInsights.commitSha, insight.commitSha), eq(repoInsights.kind, insight.kind))); deletedInsights = 1; }
  }
  return { deletedBlobs, deletedIndexes, deletedInsights };
}

export async function runDailyJob(): Promise<DailyJobResult> {
  const tasks: DailyTaskResult[] = [];
  for (const task of [
    { name: "refreshTrending", run: refreshTrending },
    { name: "purgeCaches", run: purgeCaches },
  ]) {
    const started = Date.now();
    try {
      const detail = JSON.stringify(await task.run());
      tasks.push({ name: task.name, ok: true, durationMs: Date.now() - started, detail });
    } catch (error: unknown) {
      tasks.push({ name: task.name, ok: false, durationMs: Date.now() - started, detail: error instanceof Error ? error.message : "Unknown failure" });
    }
  }
  const result = { ok: tasks.every((task) => task.ok), tasks };
  await redis.set("job:daily:last", result, { ex: 72 * 60 * 60 });
  return result;
}
