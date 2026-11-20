#!/usr/bin/env tsx
/**
 * measures the bounded system-design prompt input without calling a model.
 *
 * Usage:
 *   pnpm tsx scripts/measure-system-design-prompt.ts colinhacks/zod psf/requests facebook/react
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

  const inputs = process.argv.slice(2);
  if (inputs.length === 0) {
    throw new Error(
      "Usage: pnpm tsx scripts/measure-system-design-prompt.ts owner/repo [owner/repo ...]"
    );
  }

  const { parseRepoInput } = await import("../src/core/github/validate");
  const { getDefaultBranchSha } = await import("../src/core/github/repo");
  const { getOrBuildRepoIndex } = await import("../src/core/indexer/index-repo");
  const { buildSystemDiagramPromptInput } = await import(
    "../src/core/analysis/system-diagram"
  );

  for (const input of inputs) {
    const { owner, repo } = parseRepoInput(input);
    const { sha } = await getDefaultBranchSha(owner, repo);
    const index = await getOrBuildRepoIndex(owner, repo, sha, undefined, (stage, detail) => {
      if (stage === "status" || stage === "fetching_tree") {
        process.stdout.write(`  [${stage}] ${detail ?? ""}\n`);
      }
    });

    const prompt = buildSystemDiagramPromptInput(index);
    const stats = prompt.stats;

    console.log("─".repeat(72));
    console.log(`${owner}/${repo}@${sha.slice(0, 12)}`);
    console.log(`  index mode        : ${index.mode}`);
    console.log(`  tree paths        : ${index.tree.length.toLocaleString()}`);
    console.log(`  prompt chars      : ${prompt.chars.toLocaleString()}`);
    console.log(`  estimated tokens  : ≈ ${prompt.estimatedTokens.toLocaleString()} (chars/4)`);
    console.log(
      `  README            : ${stats.readmeChars.toLocaleString()} chars${stats.readmeTruncated ? " (trimmed)" : ""}`
    );
    console.log(
      `  structure rows    : ${stats.structureRows}${(index.structure ?? []).length > stats.structureRows ? ` of ${(index.structure ?? []).length} (trimmed)` : ""}`
    );
    console.log(
      `  directories       : ${stats.directoriesIncluded}${stats.directoriesTruncated ? ` of ${stats.directoriesTotal} (trimmed)` : ""}`
    );
    console.log(`  graph nodes       : ${stats.graphNodes}`);
    console.log(
      `  graph edges       : ${stats.graphEdgesIncluded}${stats.graphEdgesTruncated ? ` of ${stats.graphEdgesTotal} (top by weight)` : ""}`
    );
  }
  console.log("─".repeat(72));
}

main().catch((error: unknown) => {
  console.error("Error:", error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
