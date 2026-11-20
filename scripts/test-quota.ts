import fs from "node:fs";
import path from "node:path";
import { sql } from "drizzle-orm";

// 1. Ensure .env.local is loaded
function loadLocalEnv(): void {
  for (const name of [".env.local", ".env"]) {
    const envPath = path.join(process.cwd(), name);
    if (!fs.existsSync(envPath)) continue;
    for (const line of fs.readFileSync(envPath, "utf8").split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith("#")) continue;
      const match = trimmed.match(/^([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/);
      if (!match || process.env[match[1]!] !== undefined) continue;
      const raw = match[2]!.trim();
      process.env[match[1]!] = raw.replace(/^(?:"([\s\S]*)"|'([\s\S]*)')$/, "$1$2");
    }
  }
}
loadLocalEnv();

async function runTests() {
  const missing: string[] = [];
  if (!process.env.DATABASE_URL_UNPOOLED && !process.env.DATABASE_URL) {
    missing.push("DATABASE_URL_UNPOOLED (or DATABASE_URL)");
  }
  if (!process.env.UPSTASH_REDIS_REST_URL) {
    missing.push("UPSTASH_REDIS_REST_URL");
  }
  if (!process.env.UPSTASH_REDIS_REST_TOKEN) {
    missing.push("UPSTASH_REDIS_REST_TOKEN");
  }

  if (missing.length > 0) {
    console.error(`Missing required environment variable(s): ${missing.join(", ")}`);
    console.error("Please configure these in .env.local or your environment.");
    process.exit(1);
  }

  console.log("=========================================================");
  console.log("REPLORE — QUOTA VERIFICATION");
  console.log("=========================================================\n");

  const { db } = await import("../src/core/db/client");
  const { redis } = await import("../src/core/redis/client");
  const {
    reserveRepoQuota,
    reserveQuestionQuota,
    reserveAiExtraQuota,
    reserveDigestQuota,
    reserveCacheBytes,
    refundCounter,
    refundRepo,
    getActorQuotaUsage,
    getUtcDayString,
  } = await import("../src/core/quota/quota");
  const { QUOTA_LIMITS, ANTI_ABUSE } = await import("../src/core/config/limits");

  // -----------------------------------------------------------------
  // 1. NEON POSTGRESQL VERIFICATION
  // -----------------------------------------------------------------
  console.log("--- [1/3] Testing Neon Postgres (HTTP Driver & Schema) ---");
  const dbResult = await db.execute(sql`SELECT NOW() as now, current_database() as db_name, version()`);
  const firstRow = dbResult.rows[0] as { now: string; db_name: string; version: string };
  console.log("✓ Connected to Neon Postgres successfully!");
  console.log("  Database Name:", firstRow?.db_name);
  console.log("  Timestamp:    ", firstRow?.now);
  console.log("  Postgres:     ", String(firstRow?.version).split("on")[0]?.trim());

  // Verify guest-only schema tables exist
  const tableCheck = await db.execute(sql`
    SELECT table_name
    FROM information_schema.tables
    WHERE table_schema = 'public'
      AND table_name IN ('repo_index', 'file_blob_cache', 'repo_insights', 'feedback', 'llm_calls')
    ORDER BY table_name
  `);
  const tables = tableCheck.rows.map((r) => (r as { table_name: string }).table_name);
  console.log("  Active guest-only schema tables:", tables);
  if (tables.length < 5) {
    throw new Error(`Expected 5 active tables, found ${tables.length}`);
  }

  // Verify dropped tables do not exist
  const droppedCheck = await db.execute(sql`
    SELECT table_name
    FROM information_schema.tables
    WHERE table_schema = 'public'
      AND table_name IN ('users', 'user_repos', 'conversations', 'messages', 'repo_playbooks', 'issue_explanations')
  `);
  if (droppedCheck.rows.length > 0) {
    const tableNames = (droppedCheck.rows as { table_name: string }[]).map((r) => r.table_name).join(", ");
    throw new Error(`Found deprecated tables that should be dropped: ${tableNames}`);
  }
  console.log("  ✓ Deprecated tables verified dropped.");

  // Verify column adaptations
  const repoIndexCols = await db.execute(sql`
    SELECT column_name
    FROM information_schema.columns
    WHERE table_name = 'repo_index' AND column_name IN ('branch_hint', 'dir_count', 'total_lines', 'stack', 'entry_points', 'loc')
  `);
  const foundCols = (repoIndexCols.rows as { column_name: string }[]).map((r) => r.column_name);
  if (foundCols.includes("branch_hint")) {
    throw new Error("branch_hint column should have been dropped from repo_index");
  }
  if (!foundCols.includes("dir_count") || !foundCols.includes("stack") || !foundCols.includes("loc")) {
    throw new Error(`Missing expected columns on repo_index: ${foundCols.join(", ")}`);
  }
  console.log("  ✓ repo_index column adaptations verified.");

  const llmCallsCols = await db.execute(sql`
    SELECT column_name
    FROM information_schema.columns
    WHERE table_name = 'llm_calls' AND column_name = 'tier'
  `);
  if (llmCallsCols.rows.length > 0) {
    throw new Error("tier column should have been dropped from llm_calls");
  }
  console.log("  ✓ llm_calls tier column dropped verified.");

  // -----------------------------------------------------------------
  // 2. UPSTASH REDIS CONNECTIVITY
  // -----------------------------------------------------------------
  console.log("\n--- [2/3] Testing Upstash Redis REST Client ---");
  const pingResult = await redis.ping();
  console.log("✓ Connected to Upstash Redis successfully!");
  console.log("  PING response:", pingResult);

  // -----------------------------------------------------------------
  // 3. LUA ATOMIC SCRIPTS & QUOTA ENFORCEMENT
  // -----------------------------------------------------------------
  console.log("\n--- [3/3] Testing Lua Scripts & Quota Rules ---");
  const testId = Date.now();
  const testActor = `actor_test_${testId}`;
  const testIpHash = `iphash_test_${testId}`;
  const day = getUtcDayString();

  // A. Repo Quota: 3 repos allowed, 4th rejected, re-open free
  console.log(`  [A] Testing Repository Quota (Limit = ${QUOTA_LIMITS.reposPerDay} repos/day):`);
  const repo1 = await reserveRepoQuota(testActor, testIpHash, "facebook/react");
  console.log("    1. Open 'facebook/react':", repo1);
  if (!repo1.allowed || repo1.used !== 1 || !repo1.charged) {
    throw new Error("Repo 1 reservation failed");
  }

  const repo1Reopen = await reserveRepoQuota(testActor, testIpHash, "facebook/react");
  console.log("    2. Re-open 'facebook/react' (Idempotent):", repo1Reopen);
  if (!repo1Reopen.allowed || repo1Reopen.used !== 1 || repo1Reopen.charged) {
    throw new Error("Idempotent repo re-open failed: should not charge extra quota");
  }

  const repo2 = await reserveRepoQuota(testActor, testIpHash, "colinhacks/zod");
  console.log("    3. Open 'colinhacks/zod':", repo2);
  if (!repo2.allowed || repo2.used !== 2 || !repo2.charged) {
    throw new Error("Repo 2 reservation failed");
  }

  const repo3 = await reserveRepoQuota(testActor, testIpHash, "expressjs/express");
  console.log("    4. Open 'expressjs/express':", repo3);
  if (!repo3.allowed || repo3.used !== 3 || !repo3.charged) {
    throw new Error("Repo 3 reservation failed");
  }

  const repo4 = await reserveRepoQuota(testActor, testIpHash, "vuejs/core");
  console.log("    5. Open 4th repo 'vuejs/core' (Exceeds Limit):", repo4);
  if (repo4.allowed) {
    throw new Error("Repo 4 should have been BLOCKED by quota limit of 3!");
  }
  console.log("    ✓ Quota correctly allowed 3 distinct repos and rejected the 4th!");

  // B. Quota Refund on failure
  console.log("\n  [B] Testing Repo Quota Refund on Error:");
  await refundRepo(testActor, testIpHash, "expressjs/express");
  const afterRefundReopen = await reserveRepoQuota(testActor, testIpHash, "expressjs/express");
  console.log("    Re-opened refunded repo 'expressjs/express':", afterRefundReopen);
  if (!afterRefundReopen.allowed || !afterRefundReopen.charged) {
    throw new Error("Repo slot refund failed: should allow re-reserving");
  }
  console.log("    ✓ Repo slot refund verified!");

  // C. Question Quota (Counter Lua)
  console.log(`\n  [C] Testing Question Quota (Limit = ${QUOTA_LIMITS.questionsPerDay}/day):`);
  const q1 = await reserveQuestionQuota(testActor, testIpHash, 1);
  console.log("    1. Reserve Question (1 unit):", q1);
  if (!q1.allowed || q1.used !== 1) throw new Error("Question reserve failed");

  await refundCounter(testActor, "questions", 1, testIpHash);
  const qSummaryAfterRefund = await getActorQuotaUsage(testActor);
  console.log("    2. Refunded 1 question unit. Current questions used:", qSummaryAfterRefund.questions.used);
  if (qSummaryAfterRefund.questions.used !== 0) {
    throw new Error(`Refund failed: expected 0 used, got ${qSummaryAfterRefund.questions.used}`);
  }
  console.log("    ✓ Question counter reserve and refund verified!");

  // D. AI Extras Quota
  console.log(`\n  [D] Testing AI Extras Quota (Limit = ${QUOTA_LIMITS.aiExtrasPerDay}/day):`);
  const ai1 = await reserveAiExtraQuota(testActor, testIpHash, 1);
  console.log("    1. Reserve AI Extra (1 unit):", ai1);
  if (!ai1.allowed || ai1.used !== 1) throw new Error("AI Extra reserve failed");

  // E. Digest Quota
  console.log(`\n  [E] Testing Digest Quota (Limit = ${QUOTA_LIMITS.digestsPerDay}/day):`);
  const d1 = await reserveDigestQuota(testActor, testIpHash, 1);
  console.log("    1. Reserve Digest (1 unit):", d1);
  if (!d1.allowed || d1.used !== 1) throw new Error("Digest reserve failed");

  // F. Cache Bytes Quota
  console.log(`\n  [F] Testing Cache Bytes Quota (Limit = ${QUOTA_LIMITS.fileCacheBytesPerDay} bytes/day):`);
  const cb1 = await reserveCacheBytes(testActor, 1024);
  console.log("    1. Reserve 1024 bytes cache write:", cb1);
  if (!cb1.allowed || cb1.used !== 1024) throw new Error("Cache bytes reserve failed");

  // G. Per-IP Anti-Abuse Cap
  console.log(`\n  [G] Testing Per-IP Anti-Abuse Cap (${ANTI_ABUSE.ipReposPerDay} distinct repos per IP):`);
  const abuseIpHash = `abuse_ip_${testId}`;
  // Fill IP set with ANTI_ABUSE.ipReposPerDay repos across different actors
  for (let i = 1; i <= ANTI_ABUSE.ipReposPerDay; i++) {
    const actorX = `actor_${testId}_${i}`;
    const res = await reserveRepoQuota(actorX, abuseIpHash, `org/repo-${i}`);
    if (!res.allowed) {
      throw new Error(`IP repo slot ${i} unexpectedly rejected`);
    }
  }
  // Now attempt (ANTI_ABUSE.ipReposPerDay + 1)th repo from same IP with a fresh actor
  const freshActor = `fresh_actor_${testId}`;
  const overIpRes = await reserveRepoQuota(freshActor, abuseIpHash, `org/repo-overflow`);
  console.log(`    Attempted repo #${ANTI_ABUSE.ipReposPerDay + 1} on same IP:`, overIpRes);
  if (overIpRes.allowed) {
    throw new Error(`Per-IP cap failed: repo #${ANTI_ABUSE.ipReposPerDay + 1} should have been rejected!`);
  }
  console.log("    ✓ Per-IP distinct repo cap correctly blocked excess repo creation!");

  // H. Full Summary
  const summary = await getActorQuotaUsage(testActor);
  console.log("\n  [H] Final Actor Quota Summary:", JSON.stringify(summary, null, 2));

  // Assert no tier in QuotaSnapshot
  if ("tier" in summary) {
    throw new Error("QuotaSnapshot must not contain 'tier' property");
  }

  // Cleanup Redis test keys
  const keysToClean = [
    `q:repos:${testActor}:${day}`,
    `q:iprepos:${testIpHash}:${day}`,
    `q:questions:${testActor}:${day}`,
    `q:aiextras:${testActor}:${day}`,
    `q:digests:${testActor}:${day}`,
    `q:cachebytes:${testActor}:${day}`,
    `q:iprepos:${abuseIpHash}:${day}`,
  ];
  for (let i = 1; i <= ANTI_ABUSE.ipReposPerDay; i++) {
    keysToClean.push(`q:repos:actor_${testId}_${i}:${day}`);
  }
  keysToClean.push(`q:repos:${freshActor}:${day}`);

  await Promise.all(keysToClean.map((k) => redis.del(k)));
  console.log("  ✓ Cleaned up all test Redis keys.");

  console.log("\n=========================================================");
  console.log("ALL REAL DATABASE & REDIS QUOTA TESTS PASSED SUCCESSFULLY");
  console.log("=========================================================");
}

runTests().catch((err) => {
  console.error("\n❌ TEST FAILED:", err);
  process.exit(1);
});
