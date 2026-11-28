#!/usr/bin/env tsx
/**
 * scripts/prewarm-curated.ts — Warm the curated repositories.
 *
 * Usage:
 *   pnpm tsx scripts/prewarm-curated.ts
 *
 * For every curated repository this opens the index, generates the overview
 * summary, and generates the system design with server credentials. Repositories
 * whose current head commit already has an index and both AI results are
 * skipped. Runs sequentially with a three second pause between repositories and
 * prints status, latency, and LLM requests used for each one.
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

const PAUSE_MS = 3000;
const WIDTH = 72;

function hr(): string {
  return "─".repeat(WIDTH);
}

function formatDuration(ms: number): string {
  return `${(ms / 1000).toFixed(2)} s`;
}

function pad(value: string, width: number): string {
  return value.length >= width ? value : value + " ".repeat(width - value.length);
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function main(): Promise<void> {
  loadLocalEnv();

  if (!process.env.GITHUB_SERVER_PAT) {
    console.warn("Notice: GITHUB_SERVER_PAT is not set; GitHub requests use the unauthenticated limit.");
  }
  if (!process.env.GEMINI_API_KEY && !process.env.FALLBACK_API_KEY) {
    console.warn("Notice: no server LLM key is configured; AI steps will be skipped.");
  }

  const { CURATED_REPOS } = await import("../src/core/config/curated");
  const { getDefaultBranchSha } = await import("../src/core/github/repo");
  const { getOrBuildRepoIndex, getReadyIndexVersion } = await import("../src/core/indexer/index-repo");
  const { INDEX_VERSION } = await import("../src/core/indexer/version");
  const { readOverviewAiCache, generateOverviewAiUncached } = await import(
    "../src/core/analysis/overview-ai"
  );
  const { readSystemDiagram, generateSystemDiagramUncached } = await import(
    "../src/core/analysis/system-diagram-store"
  );

  console.log(hr());
  console.log(`Replore prewarm-curated  ·  ${CURATED_REPOS.length} repositories`);
  console.log(hr());

  let totalLlm = 0;
  let failures = 0;
  let skipped = 0;

  for (let index = 0; index < CURATED_REPOS.length; index++) {
    const entry = CURATED_REPOS[index]!;
    const label = `${entry.owner}/${entry.repo}`;
    const started = Date.now();
    let llmRequests = 0;
    const onLlmRequest = () => {
      llmRequests++;
    };

    try {
      const { sha } = await getDefaultBranchSha(entry.owner, entry.repo);
      const readyVersion = await getReadyIndexVersion(entry.owner, entry.repo, sha);
      const indexReady = readyVersion === INDEX_VERSION;

      const repoIndex = await getOrBuildRepoIndex(entry.owner, entry.repo, sha);

      const overviewCached = await readOverviewAiCache(entry.owner, entry.repo, sha);
      const diagramCached = await readSystemDiagram(entry.owner, entry.repo, sha, repoIndex);

      if (indexReady && overviewCached && diagramCached) {
        skipped++;
        console.log(
          `${pad(label, 26)} skipped (already warmed at ${sha.slice(0, 12)})  ` +
            `${pad(formatDuration(Date.now() - started), 9)}  LLM 0`
        );
      } else {
        let overviewStatus = "cached";
        if (!overviewCached) {
          const overview = await generateOverviewAiUncached({
            owner: entry.owner,
            repo: entry.repo,
            commitSha: sha,
            index: repoIndex,
            fallbackOnError: false,
            onLlmRequest,
          });
          overviewStatus = overview ? "generated" : "failed";
        }

        let diagramStatus = "cached";
        let componentCount = diagramCached?.components.length ?? 0;
        if (!diagramCached) {
          const diagram = await generateSystemDiagramUncached({
            owner: entry.owner,
            repo: entry.repo,
            commitSha: sha,
            index: repoIndex,
            onLlmRequest,
          });
          diagramStatus = diagram ? "generated" : "failed";
          componentCount = diagram?.components.length ?? 0;
        }

        const indexStatus = indexReady ? "ready" : "built";
        console.log(
          `${pad(label, 26)} ${pad(indexStatus, 6)}  ` +
            `overview ${pad(overviewStatus, 9)}  system ${pad(diagramStatus, 9)} ` +
            `(${componentCount} components)  ${pad(formatDuration(Date.now() - started), 9)}  ` +
            `LLM ${llmRequests}`
        );

        if (overviewStatus === "failed" || diagramStatus === "failed") {
          failures++;
        }
      }
    } catch (error: unknown) {
      failures++;
      console.log(
        `${pad(label, 26)} failed  ${pad(formatDuration(Date.now() - started), 9)}  ` +
          `LLM ${llmRequests}  ${error instanceof Error ? error.message : String(error)}`
      );
    }

    totalLlm += llmRequests;
    if (index < CURATED_REPOS.length - 1) await sleep(PAUSE_MS);
  }

  console.log(hr());
  console.log(
    `Done · ${CURATED_REPOS.length} repositories · ${skipped} skipped · ` +
      `${failures} with failures · ${totalLlm} LLM requests`
  );
  if (failures > 0) process.exitCode = 1;
}

main().catch((error: unknown) => {
  console.error("Error:", error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
