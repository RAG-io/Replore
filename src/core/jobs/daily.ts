import { sql } from "drizzle-orm";
import { env } from "../config/env";
import { db } from "../db/client";
import { redis } from "../redis/client";

export interface DailyTaskResult { name: string; ok: boolean; durationMs: number; detail: string }
export interface DailyJobResult { ok: boolean; tasks: DailyTaskResult[] }

export interface CachePurgeResult {
  deletedBlobs: number;
  deletedIndexes: number;
  deletedInsights: number;
  deletedLlmCalls: number;
}

/** Neon's HTTP driver reports `rows`; tolerate a plain array for test doubles. */
function affectedRows(result: unknown): number {
  if (Array.isArray(result)) return result.length;
  if (result && typeof result === "object" && Array.isArray((result as { rows?: unknown[] }).rows)) {
    return ((result as { rows: unknown[] }).rows).length;
  }
  return 0;
}

/**
 * Best-effort bounded cache/telemetry eviction. Never changes indexed content
 * semantics: the newest snapshot per repository is always retained.
 *
 * Storage ceilings:
 * - file_blob_cache: 48 h idle purge + CACHE_GLOBAL_MAX_MB byte budget (LRU).
 * - repo_index: newest commit per repository, then MAX_INDEX_SNAPSHOTS globally.
 * - repo_insights: only for commits that still have a retained index snapshot.
 * - llm_calls: LLM_CALLS_RETENTION_DAYS telemetry window.
 */
export async function purgeCaches(): Promise<CachePurgeResult> {
  const maxBlobBytes = env.CACHE_GLOBAL_MAX_MB * 1024 * 1024;
  const maxSnapshots = env.MAX_INDEX_SNAPSHOTS;
  const llmRetentionDays = env.LLM_CALLS_RETENTION_DAYS;

  // 1. Drop idle file bodies.
  const staleBlobs = await db.execute(sql`
    DELETE FROM file_blob_cache
    WHERE last_used_at < now() - interval '48 hours'
    RETURNING blob_sha
  `);

  // 2. Keep the most recently used bodies under the byte budget.
  const overBudgetBlobs = await db.execute(sql`
    DELETE FROM file_blob_cache
    WHERE blob_sha IN (
      SELECT blob_sha FROM (
        SELECT blob_sha, SUM(size) OVER (ORDER BY last_used_at DESC, blob_sha) AS running_bytes
        FROM file_blob_cache
      ) ranked
      WHERE running_bytes > ${maxBlobBytes}
    )
    RETURNING blob_sha
  `);

  // 3. Collapse repository history to the newest usable snapshot per repository.
  //    24 h grace keeps a just-replaced snapshot around if a build is retried.
  const oldSnapshots = await db.execute(sql`
    DELETE FROM repo_index AS older
    USING repo_index AS newer
    WHERE older.owner = newer.owner
      AND older.repo = newer.repo
      AND newer.status = 'ready'
      AND older.status <> 'building'
      AND older.created_at < now() - interval '24 hours'
      AND (
        newer.created_at > older.created_at
        OR (newer.created_at = older.created_at AND newer.commit_sha > older.commit_sha)
      )
    RETURNING older.owner, older.repo, older.commit_sha
  `);

  // 4. Failed builds older than a day are dead weight.
  const failedSnapshots = await db.execute(sql`
    DELETE FROM repo_index
    WHERE status = 'failed'
      AND created_at < now() - interval '24 hours'
    RETURNING owner, repo, commit_sha
  `);

  // 5. Global count ceiling, least recently used first.
  const overflowSnapshots = await db.execute(sql`
    DELETE FROM repo_index
    WHERE (owner, repo, commit_sha) IN (
      SELECT owner, repo, commit_sha FROM (
        SELECT owner, repo, commit_sha,
               ROW_NUMBER() OVER (ORDER BY last_used_at DESC, created_at DESC) AS rank
        FROM repo_index
        WHERE status = 'ready'
      ) ranked
      WHERE rank > ${maxSnapshots}
    )
    RETURNING owner, repo, commit_sha
  `);

  // 6. Insights for commits we no longer retain.
  const orphanInsights = await db.execute(sql`
    DELETE FROM repo_insights AS insight
    WHERE NOT EXISTS (
      SELECT 1 FROM repo_index AS index_row
      WHERE index_row.owner = insight.owner
        AND index_row.repo = insight.repo
        AND index_row.commit_sha = insight.commit_sha
    )
    RETURNING insight.owner
  `);

  // 7. Bound LLM telemetry growth.
  const oldLlmCalls = await db.execute(sql`
    DELETE FROM llm_calls
    WHERE ts < now() - make_interval(days => ${llmRetentionDays})
    RETURNING id
  `);

  return {
    deletedBlobs: affectedRows(staleBlobs) + affectedRows(overBudgetBlobs),
    deletedIndexes:
      affectedRows(oldSnapshots) + affectedRows(failedSnapshots) + affectedRows(overflowSnapshots),
    deletedInsights: affectedRows(orphanInsights),
    deletedLlmCalls: affectedRows(oldLlmCalls),
  };
}

export async function runDailyJob(): Promise<DailyJobResult> {
  const tasks: DailyTaskResult[] = [];
  for (const task of [{ name: "purgeCaches", run: purgeCaches }]) {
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
