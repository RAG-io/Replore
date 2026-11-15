#!/usr/bin/env tsx
/**
 * scripts/cli-llm-smoke.ts — LLM live smoke test.
 * Usage: pnpm tsx scripts/cli-llm-smoke.ts
 *
 * Runs:
 * 1. One JSON structured generation call (small zod schema)
 * 2. One streamed text generation call
 * on each configured provider (Gemini and Fallback).
 *
 * Prints provider, model, latency, token usage, and PASS/FAIL.
 * NEVER prints API keys or secrets.
 */

import fs from "node:fs";
import path from "node:path";
import { z } from "zod";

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

const TestSchema = z.object({
  greeting: z.string(),
  capability: z.string(),
  success: z.boolean(),
});

async function main(): Promise<void> {
  loadLocalEnv();

  const args = process.argv.slice(2);
  const isRouterMode = args.includes("--router");
  const forceGeminiFail = args.includes("--force-gemini-fail") || args.includes("--force-fallback");

  console.log("==================================================================");
  console.log(
    isRouterMode
      ? `Replore — LLM Router Smoke Test ${forceGeminiFail ? "(FORCING GEMINI FAILURE FOR LIVE FALLBACK)" : ""}`
      : "Replore — LLM Smoke Test Suite (Direct Adapters)"
  );
  console.log("==================================================================");

  if (isRouterMode) {
    const { llmRouter } = await import("../src/core/llm/router");
    const { redis } = await import("../src/core/redis/client");

    let routerPassed = true;
    const testModel = forceGeminiFail ? "gemini-invalid-forced-failure-model" : process.env.GEMINI_MODEL || "gemini-2.5-flash";

    console.log(`\nMode: Router Execution (model target: ${testModel})`);
    if (forceGeminiFail) {
      console.log("Note: Deliberately passing invalid model to Gemini to verify live fallback to secondary provider.");
    }

    // 1. JSON Mode through Router
    process.stdout.write("  [1/2] Router JSON generation: ");
    const startJson = Date.now();
    try {
      const res = await llmRouter.generateJson({
        system: "You are a test assistant. Return strictly valid JSON adhering to the schema.",
        user: "Acknowledge this test call with greeting='Hello from Router', capability='code_analysis', success=true.",
        schema: TestSchema,
        model: testModel,
        purpose: "smoke_test",
        signal: AbortSignal.timeout(15000),
      });
      const latency = Date.now() - startJson;
      const tokens = res.usage ? `${res.usage.totalTokens} tokens` : "n/a";
      const isGeminiBroken = await redis.get("brk:gemini").catch(() => null);
      const servedBy = isGeminiBroken || forceGeminiFail ? "Fallback (secondary)" : "Gemini (primary)";
      const fallbackOccurred = !!(isGeminiBroken || forceGeminiFail);

      console.log(`PASS (${latency} ms, ${tokens})`);
      console.log(`    Provider served : ${servedBy}`);
      console.log(`    Fallback event  : ${fallbackOccurred ? "YES (Gemini failed/breaker tripped -> fallback served)" : "NO (served by primary)"}`);
      console.log(`    Result          : ${JSON.stringify(res.data)}`);
    } catch (err: unknown) {
      console.log(`FAIL (${Date.now() - startJson} ms)`);
      console.error(`    Error: ${(err as Error).message}`);
      routerPassed = false;
    }

    // 2. Streamed Text through Router
    process.stdout.write("\n  [2/2] Router Stream generation: ");
    const startStream = Date.now();
    try {
      const stream = llmRouter.streamText({
        system: "You are a test assistant. Keep response under 15 words.",
        user: "Say 'Router stream test verified'.",
        model: testModel,
        purpose: "smoke_test",
        signal: AbortSignal.timeout(15000),
      });

      let collected = "";
      for await (const chunk of stream) {
        if ("text" in chunk) {
          collected += chunk.text;
        }
      }
      const latency = Date.now() - startStream;
      const isGeminiBroken = await redis.get("brk:gemini").catch(() => null);
      const servedBy = isGeminiBroken || forceGeminiFail ? "Fallback (secondary)" : "Gemini (primary)";
      const fallbackOccurred = !!(isGeminiBroken || forceGeminiFail);

      console.log(`PASS (${latency} ms)`);
      console.log(`    Provider served : ${servedBy}`);
      console.log(`    Fallback event  : ${fallbackOccurred ? "YES (fallback served stream)" : "NO (served by primary)"}`);
      console.log(`    Output          : "${collected.trim().replace(/\n/g, " ")}"`);
    } catch (err: unknown) {
      console.log(`FAIL (${Date.now() - startStream} ms)`);
      console.error(`    Error: ${(err as Error).message}`);
      routerPassed = false;
    }

    console.log("\n==================================================================");
    console.log(routerPassed ? "ROUTER SMOKE RESULT: PASS" : "ROUTER SMOKE RESULT: FAIL");
    console.log("==================================================================");

    process.exit(routerPassed ? 0 : 1);
  }

  const { GeminiProvider } = await import("../src/core/llm/gemini");
  const { OpenAiCompatProvider } = await import("../src/core/llm/openai-compat");

  let overallPassed = true;

  // ── 1. Google Gemini Smoke Test ─────────────────────────────────────────
  const hasGemini = !!process.env.GEMINI_API_KEY;
  console.log("\n[1/2] Testing Google Gemini Provider...");
  if (!hasGemini) {
    console.log("  Status: SKIPPED (GEMINI_API_KEY is not configured in .env.local)");
  } else {
    const gemini = new GeminiProvider();
    const model = process.env.GEMINI_MODEL || "gemini-2.5-flash";

    // 1a. JSON Mode
    process.stdout.write(`  JSON mode (${model}): `);
    const startJson = Date.now();
    try {
      const res = await gemini.generateJson({
        system: "You are a test assistant. Return strictly valid JSON adhering to the schema.",
        user: "Acknowledge this test call with greeting='Hello from Replore', capability='code_analysis', success=true.",
        schema: TestSchema,
        model,
        purpose: "smoke_test",
        signal: AbortSignal.timeout(10000),
      });
      const latency = Date.now() - startJson;
      const tokens = res.usage ? `${res.usage.totalTokens} tokens` : "n/a";
      console.log(`PASS (${latency} ms, ${tokens})`);
      console.log(`    Result: ${JSON.stringify(res.data)}`);
    } catch (err: unknown) {
      console.log(`FAIL (${Date.now() - startJson} ms)`);
      console.error(`    Error: ${(err as Error).message}`);
      overallPassed = false;
    }

    // 1b. Streamed Text
    process.stdout.write(`  Streaming mode (${model}): `);
    const startStream = Date.now();
    try {
      const stream = gemini.streamText({
        system: "You are a test assistant. Keep response under 15 words.",
        user: "Say 'Stream test verified' and name one code analysis metric.",
        model,
        purpose: "smoke_test",
        signal: AbortSignal.timeout(10000),
      });

      let collected = "";
      for await (const chunk of stream) {
        if ("text" in chunk) {
          collected += chunk.text;
        }
      }
      const latency = Date.now() - startStream;
      console.log(`PASS (${latency} ms)`);
      console.log(`    Output: "${collected.trim().replace(/\n/g, " ")}"`);
    } catch (err: unknown) {
      console.log(`FAIL (${Date.now() - startStream} ms)`);
      console.error(`    Error: ${(err as Error).message}`);
      overallPassed = false;
    }
  }

  // ── 2. Fallback Provider Smoke Test ─────────────────────────────────────
  const hasFallback = !!process.env.FALLBACK_API_KEY;
  console.log("\n[2/2] Testing Fallback (OpenAI-compatible) Provider...");
  if (!hasFallback) {
    console.log("  Status: SKIPPED (FALLBACK_API_KEY is not configured in .env.local)");
  } else {
    const fallback = new OpenAiCompatProvider();
    const model = process.env.FALLBACK_MODEL || "llama-3.3-70b-versatile";

    // 2a. JSON Mode
    process.stdout.write(`  JSON mode (${model}): `);
    const startJson = Date.now();
    try {
      const res = await fallback.generateJson({
        system: "You are a test assistant. Return strictly valid JSON adhering to the schema.",
        user: "Acknowledge this test call with greeting='Hello from Fallback', capability='code_analysis', success=true.",
        schema: TestSchema,
        model,
        purpose: "smoke_test",
        signal: AbortSignal.timeout(10000),
      });
      const latency = Date.now() - startJson;
      const tokens = res.usage ? `${res.usage.totalTokens} tokens` : "n/a";
      console.log(`PASS (${latency} ms, ${tokens})`);
      console.log(`    Result: ${JSON.stringify(res.data)}`);
    } catch (err: unknown) {
      console.log(`FAIL (${Date.now() - startJson} ms)`);
      console.error(`    Error: ${(err as Error).message}`);
      overallPassed = false;
    }

    // 2b. Streamed Text
    process.stdout.write(`  Streaming mode (${model}): `);
    const startStream = Date.now();
    try {
      const stream = fallback.streamText({
        system: "You are a test assistant. Keep response under 15 words.",
        user: "Say 'Fallback stream test verified'.",
        model,
        purpose: "smoke_test",
        signal: AbortSignal.timeout(10000),
      });

      let collected = "";
      for await (const chunk of stream) {
        if ("text" in chunk) {
          collected += chunk.text;
        }
      }
      const latency = Date.now() - startStream;
      console.log(`PASS (${latency} ms)`);
      console.log(`    Output: "${collected.trim().replace(/\n/g, " ")}"`);
    } catch (err: unknown) {
      console.log(`FAIL (${Date.now() - startStream} ms)`);
      console.error(`    Error: ${(err as Error).message}`);
      overallPassed = false;
    }
  }

  console.log("\n==================================================================");
  console.log(overallPassed ? "SMOKE SUITE RESULT: PASS" : "SMOKE SUITE RESULT: FAIL");
  console.log("==================================================================");

  process.exit(overallPassed ? 0 : 1);
}

main().catch((err: unknown) => {
  console.error("cli-llm-smoke fatal:", err instanceof Error ? err.message : err);
  process.exit(1);
});

