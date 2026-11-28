#!/usr/bin/env tsx
/**
 * Digest evaluation across three repositories and three token budgets.
 *
 * Usage:
 *   pnpm tsx scripts/eval/eval-digest.ts
 *   pnpm tsx scripts/eval/eval-digest.ts --repos=facebook/react,colinhacks/zod,psf/requests
 *   pnpm tsx scripts/eval/eval-digest.ts --budgets=8000,32000,128000
 *
 * For every (repository, budget) pair this records the rendered size, the
 * estimated token count, how much of the budget was used, whether required
 * files survived, and how many files were omitted. Any budget overrun makes
 * the run exit non-zero. Archives are downloaded once per repository.
 */

import fs from "node:fs";
import path from "node:path";
import type { RepoIndex } from "../../src/core/indexer/index-repo";
import type { DigestPlan } from "../../src/core/digest/select-files";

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

const DEFAULT_REPOS = ["facebook/react", "colinhacks/zod", "psf/requests"];
const DEFAULT_BUDGETS = [8000, 32000, 128000];

interface EvalOptions {
  repos: string[];
  budgets: number[];
  out?: string;
}

function parseArgs(args: string[]): EvalOptions {
  const options: EvalOptions = { repos: DEFAULT_REPOS, budgets: DEFAULT_BUDGETS };

  for (const arg of args) {
    if (arg.startsWith("--repos=")) {
      options.repos = arg
        .slice("--repos=".length)
        .split(",")
        .map((item) => item.trim())
        .filter(Boolean);
    } else if (arg.startsWith("--budgets=")) {
      options.budgets = arg
        .slice("--budgets=".length)
        .split(",")
        .map((item) => Number(item.trim()))
        .filter((value) => Number.isFinite(value) && value > 0)
        .sort((a, b) => a - b);
    } else if (arg.startsWith("--out=")) {
      options.out = arg.slice("--out=".length);
    } else if (!arg.startsWith("-")) {
      options.repos = arg.split(",").map((item) => item.trim()).filter(Boolean);
    }
  }

  if (options.repos.length === 0) throw new Error("At least one repository is required");
  if (options.budgets.length === 0) throw new Error("At least one budget is required");

  return options;
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(2)} MB`;
}

interface BudgetRow {
  repo: string;
  budget: number;
  chars: number;
  estimatedTokens: number;
  usedPercent: number;
  includedFiles: number;
  omittedFiles: number;
  treeTokens: number;
  readmeIncluded: boolean;
  manifestsIncluded: number;
  manifestsExpected: number;
  entryPointsIncluded: number;
  midFileTruncations: number;
  manifestSummaries: number;
  overBudget: boolean;
  elapsedMs: number;
}

/** Counts non-README sections whose body was cut with a truncation marker. */
function countMidFileTruncations(text: string): number {
  const chunks = text.split("=".repeat(48));
  let count = 0;
  for (let index = 0; index < chunks.length - 1; index++) {
    const header = chunks[index] ?? "";
    if (!header.startsWith("\nFILE: ")) continue;
    if (/\bREADME(\.|$)/i.test(header)) continue;
    if ((chunks[index + 1] ?? "").includes("\n... truncated")) count++;
  }
  return count;
}

function pad(value: string, width: number): string {
  return value.length >= width ? value : value + " ".repeat(width - value.length);
}

function padLeft(value: string, width: number): string {
  return value.length >= width ? value : " ".repeat(width - value.length) + value;
}

async function main(): Promise<void> {
  loadLocalEnv();

  if (!process.env.GITHUB_SERVER_PAT) {
    console.warn(
      "Notice: GITHUB_SERVER_PAT is not set; GitHub requests use the unauthenticated limit (60 req/hr)."
    );
  }

  const options = parseArgs(process.argv.slice(2));
  const { parseRepoInput } = await import("../../src/core/github/validate");
  const { getDefaultBranchSha } = await import("../../src/core/github/repo");
  const { getOrBuildRepoIndex } = await import("../../src/core/indexer/index-repo");
  const { planDigestFromIndex } = await import("../../src/core/digest/generate");
  const { renderDigest } = await import("../../src/core/digest/render");
  const { streamRepoTarball } = await import("../../src/core/github/archive");
  const { estimateTokens } = await import("../../src/core/digest/score");

  const rows: BudgetRow[] = [];

  for (const repoInput of options.repos) {
    const { owner, repo } = parseRepoInput(repoInput);
    const label = `${owner}/${repo}`;
    console.log(`\n=== ${label} ===`);

    let index: RepoIndex;
    let commitSha: string;
    let defaultBranch: string;
    try {
      const shaInfo = await getDefaultBranchSha(owner, repo);
      commitSha = shaInfo.sha;
      defaultBranch = shaInfo.defaultBranch;
      index = await getOrBuildRepoIndex(owner, repo, commitSha);
    } catch (error) {
      console.error(`  Skipped: ${error instanceof Error ? error.message : String(error)}`);
      continue;
    }

    console.log(
      `  indexed ${index.tree.length.toLocaleString()} files · ${index.mode} · ${index.parsedFiles.length.toLocaleString()} parsed`
    );

    const plans = new Map<number, DigestPlan>();
    const plannedPaths = new Set<string>();
    for (const budget of options.budgets) {
      const plan = planDigestFromIndex(index, {
        mode: "budget",
        budgetTokens: budget,
        includeTree: true,
        excludeTests: true,
        excludeGenerated: true,
        maxFileKB: 128,
      });
      plans.set(budget, plan);
      for (const file of plan.files) plannedPaths.add(file.path);
    }

    const contents = new Map<string, string>();
    for (const path of plannedPaths) {
      const meta = index.metaFiles?.[path];
      if (meta !== undefined) contents.set(path, meta);
    }
    if (plannedPaths.size > 0) {
      await streamRepoTarball(
        owner,
        repo,
        commitSha,
        undefined,
        (file) => {
          if (plannedPaths.has(file.path)) contents.set(file.path, file.content);
        },
        plannedPaths
      );
    }

    const treePaths = new Set(index.tree.map((entry) => entry.path));
    const expectedManifests = ["package.json", "pyproject.toml", "Cargo.toml", "go.mod", "pom.xml"].filter(
      (manifest) => treePaths.has(manifest)
    );
    const entryPointPaths = new Set(
      Array.isArray(index.entryPoints)
        ? index.entryPoints.map((item) => (item as { path: string }).path)
        : ((index.entryPoints as { startReading?: Array<{ path: string }> } | null)?.startReading ?? []).map(
            (item) => item.path
          )
    );

    for (const budget of options.budgets) {
      const plan = plans.get(budget)!;
      const started = Date.now();
      const rendered = renderDigest({
        owner,
        repo,
        commitSha,
        defaultBranch,
        plan,
        contents,
        totalFiles: index.tree.length,
      });
      const elapsedMs = Date.now() - started;

      const included = new Set(rendered.files.map((file) => file.path));
      const row: BudgetRow = {
        repo: label,
        budget,
        chars: rendered.text.length,
        estimatedTokens: rendered.estimatedTokens,
        usedPercent: (rendered.estimatedTokens / budget) * 100,
        includedFiles: rendered.includedCount,
        omittedFiles: rendered.omittedCount,
        treeTokens: estimateTokens(plan.treeText.length),
        readmeIncluded: ["README.md", "README.rst", "README"].some((name) => included.has(name)),
        manifestsIncluded: expectedManifests.filter((manifest) => included.has(manifest)).length,
        manifestsExpected: expectedManifests.length,
        entryPointsIncluded: [...entryPointPaths].filter((entry) => included.has(entry)).length,
        midFileTruncations: countMidFileTruncations(rendered.text),
        manifestSummaries: plan.files.filter((file) => file.summary).length,
        overBudget: rendered.text.length > budget * 4 || rendered.estimatedTokens > budget,
        elapsedMs,
      };
      rows.push(row);
    }
  }

  console.log("\n=== Digest evaluation ===");
  const header = [
    pad("Repository", 22),
    padLeft("Budget", 8),
    padLeft("Tokens", 8),
    padLeft("Used", 6),
    padLeft("Files", 6),
    padLeft("Omit", 6),
    padLeft("Tree tok", 9),
    pad("README", 7),
    pad("Manifests", 10),
    pad("Entry", 6),
    pad("Summ", 5),
    pad("Cut", 4),
    pad("Size", 9),
    pad("Status", 8),
  ].join(" ");
  console.log(header);
  console.log("-".repeat(header.length));

  for (const row of rows) {
    console.log(
      [
        pad(row.repo, 22),
        padLeft(row.budget.toLocaleString(), 8),
        padLeft(row.estimatedTokens.toLocaleString(), 8),
        padLeft(`${row.usedPercent.toFixed(0)}%`, 6),
        padLeft(String(row.includedFiles), 6),
        padLeft(String(row.omittedFiles), 6),
        padLeft(row.treeTokens.toLocaleString(), 9),
        pad(row.readmeIncluded ? "yes" : "no", 7),
        pad(`${row.manifestsIncluded}/${row.manifestsExpected}`, 10),
        pad(String(row.entryPointsIncluded), 6),
        pad(String(row.manifestSummaries), 5),
        pad(String(row.midFileTruncations), 4),
        pad(formatBytes(row.chars), 9),
        pad(row.overBudget ? "OVER" : "ok", 8),
      ].join(" ")
    );
  }

  const overBudget = rows.filter((row) => row.overBudget);
  const averageUsed =
    rows.length > 0 ? rows.reduce((sum, row) => sum + row.usedPercent, 0) / rows.length : 0;

  const midFileCuts = rows.filter((row) => row.midFileTruncations > 0);
  console.log(
    `\n${rows.length} runs · average budget use ${averageUsed.toFixed(1)}% · ${
      overBudget.length === 0 ? "no budget overruns" : `${overBudget.length} over budget`
    } · ${midFileCuts.length === 0 ? "no mid-file cuts" : `${midFileCuts.length} with mid-file cuts`}`
  );

  if (options.out) {
    const outPath = path.resolve(process.cwd(), options.out);
    fs.writeFileSync(outPath, `${JSON.stringify({ generatedAt: new Date().toISOString(), rows }, null, 2)}\n`);
    console.log(`Wrote ${outPath}`);
  }

  if (overBudget.length > 0 || midFileCuts.length > 0) process.exitCode = 1;
}

main().catch((error: unknown) => {
  console.error("Error:", error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
