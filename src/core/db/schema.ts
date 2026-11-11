import {
  pgTable,
  uuid,
  text,
  integer,
  smallint,
  bigserial,
  timestamp,
  jsonb,
  primaryKey,
  index,
} from "drizzle-orm/pg-core";

/**
 * 1. repo_index
 * Public shared repository index cache keyed by (owner, repo, commit_sha).
 * Follows Section 6.1: Shared by all visitors (public repos only).
 */
export const repoIndex = pgTable(
  "repo_index",
  {
    owner: text("owner").notNull(),
    repo: text("repo").notNull(),
    commitSha: text("commit_sha").notNull(),
    status: text("status").notNull(), // 'building' | 'ready' | 'failed'
    mode: text("mode").notNull(), // 'full' | 'light'
    error: text("error"),
    fileCount: integer("file_count").notNull(),
    dirCount: integer("dir_count").default(0).notNull(),
    sourceBytes: integer("source_bytes").notNull(),
    totalLines: integer("total_lines"),
    languages: jsonb("languages").notNull(),
    tree: jsonb("tree").notNull(),
    map: jsonb("map"),
    metaFiles: jsonb("meta_files").notNull(),
    stats: jsonb("stats"),
    graph: jsonb("graph"),
    workspacePackages: jsonb("workspace_packages"),
    structure: jsonb("structure").notNull(),
    stack: jsonb("stack"),
    entryPoints: jsonb("entry_points"),
    loc: jsonb("loc"),
    cpuMs: integer("cpu_ms").notNull(),
    indexVersion: integer("index_version").default(1).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    lastUsedAt: timestamp("last_used_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.owner, table.repo, table.commitSha] }),
    index("repo_index_last_used_idx").on(table.lastUsedAt),
  ]
);

/**
 * 2. file_blob_cache
 * On-demand file contents, budgeted per visitor and LRU evicted.
 */
export const fileBlobCache = pgTable(
  "file_blob_cache",
  {
    blobSha: text("blob_sha").primaryKey(),
    size: integer("size").notNull(),
    content: text("content").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    lastUsedAt: timestamp("last_used_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index("file_blob_cache_last_used_idx").on(table.lastUsedAt),
  ]
);

/**
 * 3. repo_insights
 * Insights payload: overview_ai, system_diagram. Keyed by (owner, repo, commit_sha, kind).
 */
export const repoInsights = pgTable(
  "repo_insights",
  {
    owner: text("owner").notNull(),
    repo: text("repo").notNull(),
    commitSha: text("commit_sha").notNull(),
    kind: text("kind").notNull(),
    payload: jsonb("payload").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    primaryKey({
      columns: [table.owner, table.repo, table.commitSha, table.kind],
    }),
    index("repo_insights_owner_repo_idx").on(table.owner, table.repo),
  ]
);

/**
 * 4. feedback
 * Anonymous feedback: rating (-1 / 1) with optional comment on repo.
 * Follows Section 6.1: No question text, no user id.
 */
export const feedback = pgTable("feedback", {
  id: uuid("id").primaryKey().defaultRandom(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  owner: text("owner").notNull(),
  repo: text("repo").notNull(),
  commitSha: text("commit_sha").notNull(),
  rating: smallint("rating").notNull(), // -1 or 1
  comment: text("comment"),
});

/**
 * 5. llm_calls
 * Telemetry for token usage, latency, purpose without storing prompts or code.
 */
export const llmCalls = pgTable("llm_calls", {
  id: bigserial("id", { mode: "number" }).primaryKey(),
  ts: timestamp("ts", { withTimezone: true }).defaultNow().notNull(),
  provider: text("provider").notNull(),
  model: text("model").notNull(),
  purpose: text("purpose").notNull(),
  tokensIn: integer("tokens_in"),
  tokensOut: integer("tokens_out"),
  latencyMs: integer("latency_ms").notNull(),
  status: text("status").notNull(),
});

export type RepoIndexRow = typeof repoIndex.$inferSelect;
export type NewRepoIndexRow = typeof repoIndex.$inferInsert;

export type FileBlobCacheRow = typeof fileBlobCache.$inferSelect;
export type NewFileBlobCacheRow = typeof fileBlobCache.$inferInsert;

export type RepoInsightsRow = typeof repoInsights.$inferSelect;
export type NewRepoInsightsRow = typeof repoInsights.$inferInsert;

export type FeedbackRow = typeof feedback.$inferSelect;
export type NewFeedbackRow = typeof feedback.$inferInsert;

export type LlmCallRow = typeof llmCalls.$inferSelect;
export type NewLlmCallRow = typeof llmCalls.$inferInsert;
