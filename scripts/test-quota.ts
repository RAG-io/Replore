import fs from "node:fs";
import path from "node:path";
import { sql, eq } from "drizzle-orm";

// 1. Ensure .env.local is loaded
function loadEnv() {
  const envPath = path.resolve(process.cwd(), ".env.local");
  if (fs.existsSync(envPath)) {
    const lines = fs.readFileSync(envPath, "utf-8").split("\n");
    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith("#")) continue;
      const eqIdx = trimmed.indexOf("=");
      if (eqIdx !== -1) {
        const key = trimmed.slice(0, eqIdx).trim();
        let val = trimmed.slice(eqIdx + 1).trim();
        if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
          val = val.slice(1, -1);
        }
        process.env[key] = val;
      }
    }
  }
}
loadEnv();

async function runTests() {
  console.log("=========================================================");
  console.log("REPLORE — DATABASE & REDIS QUOTA END-TO-END VERIFICATION");
  console.log("=========================================================\n");

  const { db } = await import("../src/core/db/client");
  const { users, conversations } = await import("../src/core/db/schema");
  const { redis } = await import("../src/core/redis/client");
  const {
    reserveRepoQuota,
    reserveQuestionQuota,
    reserveGuideQuota,
    refundCounter,
    getActorQuotaUsage,
    getUtcDayString,
  } = await import("../src/core/quota/quota");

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

  // Test CRUD on users and conversations
  const testGithubId = 888777666;
  console.log("\n  Testing Drizzle ORM CRUD operations...");

  const [insertedUser] = await db
    .insert(users)
    .values({
      githubId: testGithubId,
      login: "test-quota-runner",
      name: "Quota Runner",
      email: "quota-runner@replore.dev",
      avatarUrl: "https://avatars.githubusercontent.com/u/888777666",
    })
    .onConflictDoUpdate({
      target: users.githubId,
      set: { lastSeenAt: new Date() },
    })
    .returning();

  if (!insertedUser) throw new Error("Insert user failed");

  console.log("  ✓ User record inserted/updated:", {
    id: insertedUser.id,
    login: insertedUser.login,
    githubId: insertedUser.githubId,
  });

  const [insertedConv] = await db
    .insert(conversations)
    .values({
      userId: insertedUser.id,
      owner: "facebook",
      repo: "react",
      branch: "main",
      title: "Test Conversation For Quota Verification",
      mode: "lite",
    })
    .returning();

  if (!insertedConv) throw new Error("Insert conversation failed");

  console.log("  ✓ Conversation record inserted:", {
    id: insertedConv.id,
    title: insertedConv.title,
    mode: insertedConv.mode,
  });

  // Query back
  const userInDb = await db.query.users.findFirst({
    where: eq(users.githubId, testGithubId),
  });
  if (!userInDb) throw new Error("Failed to find inserted user");
  console.log("  ✓ Verified user retrieved from database.");

  // Clean up
  await db.delete(users).where(eq(users.githubId, testGithubId));
  console.log("  ✓ Cleaned up test database records (cascade deleted).");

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
  const testActor = `actor_test_${Date.now()}`;
  const day = getUtcDayString();

  // A. Repo Quota (Set Member Lua)
  console.log("  [A] Testing Repository Quota (Anon limit = 2 repos/day):");
  const repo1 = await reserveRepoQuota(testActor, true, "facebook/react");
  console.log("    1. Open 'facebook/react':", repo1);
  if (!repo1.allowed || repo1.used !== 1 || !repo1.charged) {
    throw new Error("Repo 1 reservation failed");
  }

  const repo1Reopen = await reserveRepoQuota(testActor, true, "facebook/react");
  console.log("    2. Re-open 'facebook/react' (Idempotent):", repo1Reopen);
  if (!repo1Reopen.allowed || repo1Reopen.used !== 1 || repo1Reopen.charged) {
    throw new Error("Idempotent repo re-open failed: should not charge extra quota");
  }

  const repo2 = await reserveRepoQuota(testActor, true, "colinhacks/zod");
  console.log("    3. Open 'colinhacks/zod':", repo2);
  if (!repo2.allowed || repo2.used !== 2 || !repo2.charged) {
    throw new Error("Repo 2 reservation failed");
  }

  const repo3 = await reserveRepoQuota(testActor, true, "expressjs/express");
  console.log("    4. Open 3rd repo 'expressjs/express' (Exceeds Limit):", repo3);
  if (repo3.allowed) {
    throw new Error("Repo 3 should have been BLOCKED by quota limit of 2!");
  }
  console.log("    ✓ Quota correctly rejected 3rd repository for anonymous actor!");

  // B. Question Quota (Counter Lua)
  console.log("\n  [B] Testing Question Quota (Lite = 1 unit, Deep = 2 units):");
  const qLite = await reserveQuestionQuota(testActor, true, false);
  console.log("    1. Reserve Lite Question (1 unit):", qLite);
  if (!qLite.allowed || qLite.used !== 1) throw new Error("Lite question reserve failed");

  const qDeep = await reserveQuestionQuota(testActor, true, true);
  console.log("    2. Reserve Deep Question (2 units):", qDeep);
  if (!qDeep.allowed || qDeep.used !== 3) throw new Error("Deep question reserve failed");

  // C. Quota Refund
  console.log("\n  [C] Testing Quota Refund on Error:");
  await refundCounter(testActor, "questions", 2);
  const qUsageAfterRefund = await getActorQuotaUsage(testActor, true);
  console.log("    Refunded 2 units. Current questions used:", qUsageAfterRefund.questions.used);
  if (qUsageAfterRefund.questions.used !== 1) {
    throw new Error(`Refund failed: expected 1 used, got ${qUsageAfterRefund.questions.used}`);
  }
  console.log("    ✓ Quota counter refund verified!");

  // D. Guide Quota
  console.log("\n  [D] Testing Guide Quota:");
  const guide1 = await reserveGuideQuota(testActor, true);
  console.log("    1. Reserve Guide (Playbook/Explainer):", guide1);

  // E. Full Summary
  const summary = await getActorQuotaUsage(testActor, true);
  console.log("\n  [E] Final Actor Quota Summary:", summary);

  // Cleanup Redis test keys
  await Promise.all([
    redis.del(`q:repos:${testActor}:${day}`),
    redis.del(`q:questions:${testActor}:${day}`),
    redis.del(`q:guides:${testActor}:${day}`),
  ]);
  console.log("  ✓ Cleaned up test Redis keys.");

  console.log("\n=========================================================");
  console.log("ALL REAL DATABASE & REDIS QUOTA TESTS PASSED SUCCESSFULLY");
  console.log("=========================================================");
}

runTests().catch((err) => {
  console.error("\n❌ TEST FAILED:", err);
  process.exit(1);
});
