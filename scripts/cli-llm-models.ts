#!/usr/bin/env tsx
/**
 * scripts/cli-llm-models.ts — LLM model verification.
 * Usage: pnpm tsx scripts/cli-llm-models.ts
 *
 * Lists usable model IDs for Gemini and Fallback provider.
 * Verifies whether configured GEMINI_MODEL and FALLBACK_MODEL appear in provider lists.
 * Exits non-zero if a configured model is missing from its provider.
 * NEVER prints API keys.
 */

import fs from "node:fs";
import path from "node:path";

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

async function main(): Promise<void> {
  loadLocalEnv();

  console.log("==================================================================");
  console.log("Replore — LLM Model Compatibility Check");
  console.log("==================================================================");

  let allValid = true;

  // ── 1. Google Gemini Provider ───────────────────────────────────────────
  const geminiKey = process.env.GEMINI_API_KEY;
  const configuredGeminiModel = process.env.GEMINI_MODEL || "gemini-2.5-flash";

  console.log("\n[Provider 1: Google Gemini]");
  if (!geminiKey) {
    console.log("Status: NOT CONFIGURED (GEMINI_API_KEY is not set)");
  } else {
    try {
      const url = `https://generativelanguage.googleapis.com/v1beta/models?key=${geminiKey}`;
      const res = await fetch(url);
      if (!res.ok) {
        throw new Error(`HTTP ${res.status}: ${res.statusText}`);
      }
      const data = (await res.json()) as { models?: Array<{ name: string; supportedGenerationMethods?: string[] }> };
      const rawModels = data.models || [];
      const contentModels = rawModels
        .filter((m) => m.supportedGenerationMethods?.includes("generateContent"))
        .map((m) => m.name.replace(/^models\//, ""));

      const flashModels = contentModels.filter(
        (m) => m.toLowerCase().includes("flash") || m.toLowerCase().includes("flash-lite")
      );
      console.log(`Available Gemini Flash & Flash-Lite models (${flashModels.length} reported):`);
      for (const m of flashModels) {
        const isCurrent = m === configuredGeminiModel;
        console.log(`  ${isCurrent ? "✓ [ACTIVE]" : "  "} ${m}`);
      }

      const found = contentModels.some(
        (m) => m === configuredGeminiModel || m === `models/${configuredGeminiModel}`
      );

      if (found) {
        console.log(
          `Result: PASS — Configured GEMINI_MODEL="${configuredGeminiModel}" exists (free-tier eligibility: unknown (check AI Studio)).`
        );
      } else {
        console.warn(
          `Result: FAIL — Configured GEMINI_MODEL="${configuredGeminiModel}" was not found in available models.`
        );
        allValid = false;
      }
    } catch (err: unknown) {
      console.error(`Gemini model listing failed: ${(err as Error).message}`);
      allValid = false;
    }
  }

  // ── 2. Fallback Provider (OpenAI-compatible) ─────────────────────────────
  const fallbackKey = process.env.FALLBACK_API_KEY;
  const fallbackBaseUrl = process.env.FALLBACK_BASE_URL || "https://api.groq.com/openai/v1";
  const configuredFallbackModel = process.env.FALLBACK_MODEL || "llama-3.3-70b-versatile";

  console.log("\n[Provider 2: Fallback (OpenAI-compatible)]");
  console.log(`Base URL: ${fallbackBaseUrl}`);
  if (!fallbackKey) {
    console.log("Status: NOT CONFIGURED (FALLBACK_API_KEY is not set)");
  } else {
    try {
      const normalizedBase = fallbackBaseUrl.replace(/\/+$/, "");
      const res = await fetch(`${normalizedBase}/models`, {
        headers: {
          Authorization: `Bearer ${fallbackKey}`,
        },
      });

      if (!res.ok) {
        throw new Error(`HTTP ${res.status}: ${res.statusText}`);
      }

      const data = (await res.json()) as { data?: Array<{ id: string }> };
      const models = (data.data || []).map((m) => m.id);

      console.log(`Available Fallback models (${models.length} reported):`);
      for (const m of models.slice(0, 10)) {
        const isCurrent = m === configuredFallbackModel;
        console.log(`  ${isCurrent ? "✓ [ACTIVE]" : "  "} ${m}`);
      }

      const found = models.includes(configuredFallbackModel);
      if (found) {
        console.log(`Result: PASS — Configured FALLBACK_MODEL="${configuredFallbackModel}" is verified.`);
      } else {
        console.warn(
          `Result: FAIL — Configured FALLBACK_MODEL="${configuredFallbackModel}" was not found in provider models.`
        );
        allValid = false;
      }
    } catch (err: unknown) {
      console.error(`Fallback model listing failed: ${(err as Error).message}`);
      allValid = false;
    }
  }

  console.log("\n==================================================================");
  console.log(allValid ? "OVERALL: PASS" : "OVERALL: FAIL");
  console.log("==================================================================");

  process.exit(allValid ? 0 : 1);
}

main().catch((err: unknown) => {
  console.error("cli-llm-models error:", err instanceof Error ? err.message : err);
  process.exit(1);
});

