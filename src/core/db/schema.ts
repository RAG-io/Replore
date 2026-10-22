import {
  pgTable,
  uuid,
  bigint,
  text,
  varchar,
  boolean,
  integer,
  smallint,
  bigserial,
  timestamp,
  jsonb,
  primaryKey,
  index,
} from "drizzle-orm/pg-core";

/**
 * 1. users
 * Upsert on sign-in. Never store OAuth access token in database.
 */
export const users = pgTable("users", {
  id: uuid("id").primaryKey().defaultRandom(),
  githubId: bigint("github_id", { mode: "number" }).unique().notNull(),
  login: text("login").notNull(),
  name: text("name"),
  email: text("email"),
  avatarUrl: text("avatar_url").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  lastSeenAt: timestamp("last_seen_at", { withTimezone: true }).defaultNow().notNull(),
});

/**
 * 2. user_repos
 * Powers "Repositories" page and recently opened repos per user.
 */
export const userRepos = pgTable(
  "user_repos",
  {
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    owner: text("owner").notNull(),
    repo: text("repo").notNull(),
    lastOpenedAt: timestamp("last_opened_at", { withTimezone: true }).defaultNow().notNull(),
    lastBranch: text("last_branch").notNull(),
    pinned: boolean("pinned").default(false).notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.userId, table.owner, table.repo] }),
  ]
);

/**
 * 3. conversations
 * Signed-in users only. Multi-turn chat persistence.
 */
export const conversations = pgTable(
  "conversations",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    owner: text("owner").notNull(),
    repo: text("repo").notNull(),
    branch: text("branch").notNull(),
    title: varchar("title", { length: 80 }).notNull(),
    mode: text("mode").notNull(), // 'lite' | 'deep'
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index("conversations_user_updated_idx").on(table.userId, table.updatedAt.desc()),
  ]
);

/**
 * 4. messages
 * Multi-turn chat messages within a conversation.
 */
export const messages = pgTable(
  "messages",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    conversationId: uuid("conversation_id")
      .notNull()
      .references(() => conversations.id, { onDelete: "cascade" }),
    role: text("role").notNull(), // 'user' | 'assistant' | 'system'
    content: text("content").notNull(),
    blocks: jsonb("blocks"),
    citations: jsonb("citations"),
    filesUsed: jsonb("files_used"),
    provider: text("provider").notNull(),
    model: text("model").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index("messages_conversation_created_idx").on(table.conversationId, table.createdAt),
  ]
);

/**
 * 5. feedback
 * User evaluation and thumbs up/down feedback.
 */
export const feedback = pgTable("feedback", {
  id: uuid("id").primaryKey().defaultRandom(),
  messageId: uuid("message_id")
    .notNull()
    .references(() => messages.id, { onDelete: "cascade" }),
  userId: uuid("user_id").references(() => users.id, { onDelete: "set null" }),
  rating: smallint("rating").notNull(), // -1 or 1
  comment: text("comment"),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});

/**
 * 6. repo_index
 * Public shared repository index cache keyed by (owner, repo, commit_sha).
 * Follows Section 6.1 (with stats, graph, and workspace_packages; no findings/deps columns).
 */
export const repoIndex = pgTable(
  "repo_index",
  {
    owner: text("owner").notNull(),
    repo: text("repo").notNull(),
    commitSha: text("commit_sha").notNull(),
    branchHint: text("branch_hint").notNull(),
    status: text("status").notNull(), // 'building' | 'ready' | 'failed'
    mode: text("mode").notNull(), // 'full' | 'light'
    error: text("error"),
    fileCount: integer("file_count").notNull(),
    sourceBytes: integer("source_bytes").notNull(),
    languages: jsonb("languages").notNull(),
    tree: jsonb("tree").notNull(),
    map: jsonb("map"),
    metaFiles: jsonb("meta_files").notNull(),
    stats: jsonb("stats"),
    graph: jsonb("graph"),
    workspacePackages: jsonb("workspace_packages"),
    structure: jsonb("structure").notNull(),
    cpuMs: integer("cpu_ms").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    lastUsedAt: timestamp("last_used_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.owner, table.repo, table.commitSha] }),
    index("repo_index_last_used_idx").on(table.lastUsedAt),
  ]
);

/**
 * 7. file_blob_cache
 * On-demand file contents, budgeted per user and LRU evicted.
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
 * 8. repo_playbooks
 * Contribution playbooks keyed by (owner, repo, commit_sha).
 */
export const repoPlaybooks = pgTable(
  "repo_playbooks",
  {
    owner: text("owner").notNull(),
    repo: text("repo").notNull(),
    commitSha: text("commit_sha").notNull(),
    playbook: jsonb("playbook").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.owner, table.repo, table.commitSha] }),
  ]
);

/**
 * 9. issue_explanations
 * Issue explanations keyed by (owner, repo, issue_number, issue_updated_at).
 */
export const issueExplanations = pgTable(
  "issue_explanations",
  {
    owner: text("owner").notNull(),
    repo: text("repo").notNull(),
    issueNumber: integer("issue_number").notNull(),
    issueUpdatedAt: text("issue_updated_at").notNull(),
    commitSha: text("commit_sha").notNull(),
    explanation: jsonb("explanation").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    primaryKey({
      columns: [table.owner, table.repo, table.issueNumber, table.issueUpdatedAt],
    }),
  ]
);

/**
 * 10. repo_insights
 * Insights payload: overview, architecture_summary, findings_triage, pr_explain:{n}.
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
  ]
);

/**
 * 11. llm_calls
 * Telemetry for token usage, latency, purpose, and tier without storing prompts.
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
  tier: text("tier").notNull(),
});

export type User = typeof users.$inferSelect;
export type NewUser = typeof users.$inferInsert;

export type Conversation = typeof conversations.$inferSelect;
export type NewConversation = typeof conversations.$inferInsert;

export type Message = typeof messages.$inferSelect;
export type NewMessage = typeof messages.$inferInsert;

export type RepoIndexRow = typeof repoIndex.$inferSelect;
export type NewRepoIndexRow = typeof repoIndex.$inferInsert;
