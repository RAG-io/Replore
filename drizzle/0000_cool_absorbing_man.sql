CREATE TABLE "feedback" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"owner" text NOT NULL,
	"repo" text NOT NULL,
	"commit_sha" text NOT NULL,
	"rating" smallint NOT NULL,
	"comment" text
);
--> statement-breakpoint
CREATE TABLE "file_blob_cache" (
	"blob_sha" text PRIMARY KEY NOT NULL,
	"size" integer NOT NULL,
	"content" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"last_used_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "llm_calls" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"ts" timestamp with time zone DEFAULT now() NOT NULL,
	"provider" text NOT NULL,
	"model" text NOT NULL,
	"purpose" text NOT NULL,
	"tokens_in" integer,
	"tokens_out" integer,
	"latency_ms" integer NOT NULL,
	"status" text NOT NULL
);
--> statement-breakpoint
CREATE TABLE "repo_index" (
	"owner" text NOT NULL,
	"repo" text NOT NULL,
	"commit_sha" text NOT NULL,
	"status" text NOT NULL,
	"mode" text NOT NULL,
	"error" text,
	"file_count" integer NOT NULL,
	"dir_count" integer DEFAULT 0 NOT NULL,
	"source_bytes" integer NOT NULL,
	"total_lines" integer,
	"languages" jsonb NOT NULL,
	"tree" jsonb NOT NULL,
	"map" jsonb,
	"meta_files" jsonb NOT NULL,
	"stats" jsonb,
	"graph" jsonb,
	"workspace_packages" jsonb,
	"structure" jsonb NOT NULL,
	"stack" jsonb,
	"entry_points" jsonb,
	"loc" jsonb,
	"cpu_ms" integer NOT NULL,
	"index_version" integer DEFAULT 1 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"last_used_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "repo_index_owner_repo_commit_sha_pk" PRIMARY KEY("owner","repo","commit_sha")
);
--> statement-breakpoint
CREATE TABLE "repo_insights" (
	"owner" text NOT NULL,
	"repo" text NOT NULL,
	"commit_sha" text NOT NULL,
	"kind" text NOT NULL,
	"payload" jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "repo_insights_owner_repo_commit_sha_kind_pk" PRIMARY KEY("owner","repo","commit_sha","kind")
);
--> statement-breakpoint
CREATE INDEX "file_blob_cache_last_used_idx" ON "file_blob_cache" USING btree ("last_used_at");--> statement-breakpoint
CREATE INDEX "repo_index_last_used_idx" ON "repo_index" USING btree ("last_used_at");--> statement-breakpoint
CREATE INDEX "repo_insights_owner_repo_idx" ON "repo_insights" USING btree ("owner","repo");