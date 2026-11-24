#!/usr/bin/env tsx
/**
 * scripts/cli-index.ts — Repository indexer CLI.
 * Usage: pnpm tsx scripts/cli-index.ts owner/repo
 *
 * Indexes a repository and prints a comprehensive report:
 * mode, files, dirs, source MB, LOC by language, symbols, languages,
 * stack chips, entry points, start-reading list, how-to-run sections,
 * graph mode/nodes/edges/unresolved, top 5 edges, cpu_ms.
 *
 * Uses the shared GitHub budget — do NOT loop this in scripts.
 */

import fs from "node:fs";
import path from "node:path";
import type { StackChip } from "../src/core/analysis/stack-detect";
import type { EntryPoint } from "../src/core/analysis/entry-points";
import type { HowToRunResult } from "../src/core/analysis/how-to-run";
import type { PersistedGraph } from "../src/core/analysis/graph-builder";
import type { IndexStats } from "../src/core/analysis/stats";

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

const KIND_BADGE: Record<string, string> = {
  verbatim: "✦ Verbatim",
  derived: "⬡ Derived",
  conventional: "● Conventional",
};

function hr(char = "─", width = 72) {
  return char.repeat(width);
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(2)} MB`;
}

async function main() {
  loadLocalEnv();

  if (!process.env.GITHUB_SERVER_PAT) {
    console.warn("Notice: GITHUB_SERVER_PAT is not set; indexing will use unauthenticated GitHub limit (60 req/hr).");
  }

  const { getOrBuildRepoIndex } = await import("../src/core/indexer/index-repo");
  const { parseRepoInput } = await import("../src/core/github/validate");
  const { getDefaultBranchSha } = await import("../src/core/github/repo");

  const arg = process.argv[2];
  if (!arg) {
    console.error("Usage: pnpm tsx scripts/cli-index.ts owner/repo");
    process.exit(1);
  }

  let owner: string;
  let repo: string;
  try {
    const parsed = parseRepoInput(arg);
    owner = parsed.owner;
    repo = parsed.repo;
  } catch (err) {
    console.error(`Invalid repo: ${(err as Error).message}`);
    process.exit(1);
  }

  console.log(hr());
  console.log(`Replore cli-index  ·  ${owner}/${repo}`);
  console.log(hr());

  // Resolve SHA
  let commitSha: string;
  try {
    const resolved = await getDefaultBranchSha(owner, repo);
    commitSha = resolved.sha;
    console.log(`Branch: ${resolved.defaultBranch}  SHA: ${commitSha.slice(0, 12)}…`);
  } catch (err) {
    console.error("Failed to resolve SHA:", (err as Error).message);
    process.exit(1);
  }

  // Index
  const index = await getOrBuildRepoIndex(
    owner, repo, commitSha, undefined,
    (stage, detail) => {
      process.stdout.write(`  [${stage}] ${detail ?? ""}\n`);
    }
  );

  console.log(hr());
  console.log(`Mode        : ${index.mode}`);
  console.log(`Files       : ${index.tree.length.toLocaleString()}`);
  console.log(`Directories : ${index.dirCount.toLocaleString()}`);
  console.log(`Source size : ${formatBytes(index.sourceBytes)}`);
  console.log(`CPU time    : ${index.cpuMs} ms`);

  // Languages
  console.log(hr("─", 40));
  console.log("Languages (bytes):");
  const totalBytes = Object.values(index.languages).reduce((a, b) => a + b, 0) || 1;
  for (const [lang, bytes] of Object.entries(index.languages).sort((a, b) => b[1] - a[1]).slice(0, 10)) {
    const pct = ((bytes / totalBytes) * 100).toFixed(1).padStart(5);
    console.log(`  ${lang.padEnd(16)} ${pct}%  ${formatBytes(bytes)}`);
  }

  // LOC
  if (index.loc) {
    console.log(hr("─", 40));
    console.log("LOC by language (approximate, text files only):");
    const totalLines = Object.values(index.loc).reduce((a, b) => a + b, 0);
    for (const [lang, lines] of Object.entries(index.loc).sort((a, b) => b[1] - a[1]).slice(0, 10)) {
      console.log(`  ${lang.padEnd(16)} ${lines.toLocaleString()} lines`);
    }
    console.log(`  ${"TOTAL".padEnd(16)} ${totalLines.toLocaleString()} lines`);
  }

  // Symbols
  const totalSymbols = index.parsedFiles.reduce((a, f) => a + f.symbols.length, 0);
  console.log(hr("─", 40));
  console.log(`Parsed files : ${index.parsedFiles.length.toLocaleString()}`);
  console.log(`Symbols      : ${totalSymbols.toLocaleString()}`);

  // Stack chips
  if (index.stack) {
    const chips = index.stack as StackChip[];
    console.log(hr("─", 40));
    console.log("Stack chips:");
    for (const chip of chips) {
      console.log(`  [${chip.category}] ${chip.label}  ← ${chip.evidence}`);
    }
  }

  // Entry points & start-reading
  if (index.entryPoints) {
    const ep = index.entryPoints as { entries: EntryPoint[]; startReading: EntryPoint[]; howToRun: HowToRunResult };
    if (ep.entries?.length) {
      console.log(hr("─", 40));
      console.log("Entry points:");
      for (const e of ep.entries) {
        console.log(`  ${e.path}  — ${e.reason}`);
      }
    }
    if (ep.startReading?.length) {
      console.log(hr("─", 40));
      console.log("Where to start reading:");
      ep.startReading.forEach((e, i) => {
        console.log(`  ${i + 1}. ${e.path}  [${e.kind}]  — ${e.reason}`);
      });
    }
    if (ep.howToRun?.sections?.length) {
      console.log(hr("─", 40));
      console.log("How to run:");
      for (const section of ep.howToRun.sections) {
        console.log(`  ── ${section.title}`);
        for (const item of section.items) {
          const badge = KIND_BADGE[item.kind] ?? item.kind;
          console.log(`    ${badge}  ${item.command}`);
          console.log(`    source: ${item.source.path}${item.source.hint ? " · " + item.source.hint.slice(0, 80) : ""}`);
        }
      }
      for (const note of ep.howToRun.notes ?? []) {
        console.log(`  NOTE: ${note}`);
      }
    }
  }

  // Graph
  if (index.graph) {
    const g = index.graph as PersistedGraph;
    console.log(hr("─", 40));
    console.log(`Graph mode      : ${g.mode}`);
    if (g.descentReason) console.log(`Descent         : ${g.descentReason}`);
    if (g.descentCounts) {
      console.log("Node file counts:");
      for (const [id, count] of Object.entries(g.descentCounts).sort((a, b) => (b[1] as number) - (a[1] as number))) {
        console.log(`  ${id}: ${count}`);
      }
    }
    console.log(`Graph depth     : ${g.depth}`);
    console.log(`Nodes           : ${g.nodes.length}`);
    console.log(`Edges           : ${g.edgeCount}`);
    console.log(`Unresolved imps : ${g.unresolvedCount}`);

    if (g.edges.length > 0) {
      console.log("Top 5 edges (by weight):");
      const top5 = [...g.edges].sort((a, b) => b.weight - a.weight).slice(0, 5);
      for (const e of top5) {
        console.log(`  ${e.from}  →  ${e.to}  (weight ${e.weight})`);
      }
    }
  } else {
    console.log(hr("─", 40));
    console.log("Graph: null (light mode)");
  }

  // Stats
  if (index.stats) {
    const s = index.stats as IndexStats;
    if (s.largestFiles?.length) {
      console.log(hr("─", 40));
      console.log("Largest source files:");
      for (const f of s.largestFiles.slice(0, 5)) {
        console.log(`  ${f.path}  (${formatBytes(f.size)})`);
      }
    }
    if (s.mostImported?.length) {
      console.log("Most imported files:");
      for (const f of s.mostImported.slice(0, 5)) {
        console.log(`  ${f.path}  (in-degree ${f.inDegree})`);
      }
    }
    if (s.externalTop?.length) {
      console.log("Top external modules:");
      for (const m of s.externalTop.slice(0, 5)) {
        console.log(`  ${m.name}  (imported by ${m.importingFiles} files)`);
      }
    }
  }

  console.log(hr());
  console.log("Done.");
}

main().catch((err) => {
  console.error("Error:", (err as Error).message);
  process.exit(1);
});

