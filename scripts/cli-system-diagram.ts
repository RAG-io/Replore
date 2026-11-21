#!/usr/bin/env tsx
/**
 * scripts/cli-system-diagram.ts — Generate a system design through the real router.
 *
 * Usage:
 *   pnpm tsx scripts/cli-system-diagram.ts owner/repo
 *
 * This path does not touch visitor quota. It prints the provider that served the
 * request, latency, prompt size, and component/edge verification counts.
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

  const input = process.argv[2];
  if (!input) {
    throw new Error("Usage: pnpm tsx scripts/cli-system-diagram.ts owner/repo");
  }

  const { parseRepoInput } = await import("../src/core/github/validate");
  const { getDefaultBranchSha } = await import("../src/core/github/repo");
  const { getOrBuildRepoIndex } = await import("../src/core/indexer/index-repo");
  const { SYSTEM_DESIGN_PROMPT } = await import("../src/core/llm/prompts/system-design");
  const {
    buildSystemDiagramPromptInput,
    SystemDiagramSchema,
  } = await import("../src/core/analysis/system-diagram");
  const { enrichSystemDiagram } = await import(
    "../src/core/analysis/system-diagram-store"
  );
  const { llmRouter } = await import("../src/core/llm/router");
  const { env } = await import("../src/core/config/env");

  const { owner, repo } = parseRepoInput(input);
  console.log("─".repeat(72));
  console.log(`Replore cli-system-diagram  ·  ${owner}/${repo}`);
  console.log("─".repeat(72));

  const { sha, defaultBranch } = await getDefaultBranchSha(owner, repo);
  console.log(`Branch: ${defaultBranch}  SHA: ${sha.slice(0, 12)}…`);

  const index = await getOrBuildRepoIndex(owner, repo, sha, undefined, (stage, detail) => {
    process.stdout.write(`  [${stage}] ${detail ?? ""}\n`);
  });

  const prompt = buildSystemDiagramPromptInput(index);
  const stats = prompt.stats;
  console.log(`Index mode       : ${index.mode}`);
  console.log(`Tree paths       : ${index.tree.length.toLocaleString()}`);
  console.log(`Prompt chars     : ${prompt.chars.toLocaleString()}`);
  console.log(`Estimated tokens : ≈ ${prompt.estimatedTokens.toLocaleString()} (chars/4)`);
  console.log(
    `Input trimmed    : README ${stats.readmeChars} chars${stats.readmeTruncated ? " (cut)" : ""}; ` +
      `structure ${stats.structureRows}${(index.structure ?? []).length > stats.structureRows ? " (cut)" : ""}; ` +
      `dirs ${stats.directoriesIncluded}/${stats.directoriesTotal}; ` +
      `nodes ${stats.graphNodes}; edges ${stats.graphEdgesIncluded}/${stats.graphEdgesTotal}`
  );

  const started = Date.now();
  const response = await llmRouter.generateJson({
    model: env.GEMINI_MODEL,
    system: SYSTEM_DESIGN_PROMPT,
    user: prompt.text,
    schema: SystemDiagramSchema,
    temperature: 0.2,
    purpose: "system_design",
    maxOutputTokens: 3500,
  });
  const latencyMs = Date.now() - started;

  const diagram = enrichSystemDiagram(index, response.data);

  console.log("─".repeat(72));
  console.log(`Provider         : ${response.provider}`);
  console.log(`Latency          : ${(latencyMs / 1000).toFixed(2)} s (${latencyMs} ms)`);
  if (response.usage) {
    console.log(
      `Tokens           : in ${response.usage.promptTokens.toLocaleString()}, ` +
        `out ${response.usage.completionTokens.toLocaleString()}, ` +
        `total ${response.usage.totalTokens.toLocaleString()}`
    );
    if (response.usage.finishReason) {
      console.log(`Finish reason    : ${response.usage.finishReason}`);
    }
    if (response.usage.attempts && response.usage.attempts.length > 0) {
      for (const att of response.usage.attempts) {
        const failureInfo = att.error ? ` [failed: ${att.error}]` : "";
        console.log(
          `  Attempt ${att.attempt}      : finish reason "${att.finishReason ?? "unknown"}", output tokens ${att.outputTokens?.toLocaleString() ?? "unknown"}${failureInfo}`
        );
      }
    }
  }
  console.log(`Title            : ${diagram.title}`);
  console.log(`Components       : ${diagram.components.length}`);
  for (const c of diagram.components) {
    console.log(`  - [${c.kind}] ${c.name} (${c.id})`);
  }
  console.log(`Edges            : ${diagram.edges.length}`);
  console.log(`Verified edges   : ${diagram.meta.verifiedEdges}`);
  console.log(`Inferred edges   : ${diagram.meta.inferredEdges}`);
  console.log(`Dropped          : ${diagram.meta.droppedPaths} paths, ${diagram.meta.droppedComponents} components, ${diagram.meta.droppedEdges} edges`);
  if (diagram.meta.droppedDetails) {
    if (diagram.meta.droppedDetails.components.length > 0) {
      console.log(`Dropped components (${diagram.meta.droppedDetails.components.length}):`);
      for (const c of diagram.meta.droppedDetails.components) {
        console.log(`  - ${c.id}: ${c.reason}`);
      }
    }
    if (diagram.meta.droppedDetails.edges.length > 0) {
      console.log(`Dropped edges (${diagram.meta.droppedDetails.edges.length}):`);
      for (const e of diagram.meta.droppedDetails.edges) {
        console.log(`  - ${e.from} -> ${e.to}: ${e.reason}`);
      }
    }
  }
  console.log(
    `Usable diagram   : ${diagram.components.length >= 2 && diagram.edges.length > 0 ? "yes" : "no"}`
  );
  console.log("─".repeat(72));
}

main().catch((error: unknown) => {
  console.error("Error:", error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
