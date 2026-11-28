#!/usr/bin/env tsx
/**
 * scripts/cli-digest.ts — Deterministic repository digest.
 *
 * Usage:
 *   pnpm tsx scripts/cli-digest.ts owner/repo
 *   pnpm tsx scripts/cli-digest.ts owner/repo --mode budget --tokens 32000
 *   pnpm tsx scripts/cli-digest.ts owner/repo --mode budget --tokens 8000 --print-head 40
 *
 * Options:
 *   --mode full|budget     Digest mode (default full)
 *   --tokens N             Token budget for budget mode (2000-200000)
 *   --path-prefix PATH     Restrict candidates to a directory
 *   --include GLOB[,..]    Include globs
 *   --exclude GLOB[,..]    Exclude globs
 *   --max-kb N             Per-file size cap in KB (default 128, max 256)
 *   --keep-tests           Do not drop test files
 *   --keep-generated       Do not drop generated files
 *   --no-tree              Omit the directory tree
 *   --out FILE             Output path (default owner-repo-digest.txt)
 *   --print-head N         Print the first N digest lines
 */

import fs from "node:fs";
import path from "node:path";

process.stdout.on("error", (err: NodeJS.ErrnoException) => {
  if (err.code === "EPIPE") process.exit(0);
});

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

function hr(char = "─", width = 72): string {
  return char.repeat(width);
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(2)} MB`;
}

interface CliOptions {
  mode: "full" | "budget";
  tokens?: number;
  pathPrefix?: string;
  include?: string[];
  exclude?: string[];
  maxFileKB: number;
  excludeTests: boolean;
  excludeGenerated: boolean;
  includeTree: boolean;
  out?: string;
  printHead: number;
}

function parseOptions(args: string[]): CliOptions {
  const options: CliOptions = {
    mode: "full",
    maxFileKB: 128,
    excludeTests: true,
    excludeGenerated: true,
    includeTree: true,
    printHead: 0,
  };

  for (let index = 0; index < args.length; index++) {
    const arg = args[index]!;
    const next = (): string => {
      const value = args[index + 1];
      if (value === undefined) throw new Error(`Missing value for ${arg}`);
      index++;
      return value;
    };
    switch (arg) {
      case "--mode": {
        const value = next();
        if (value !== "full" && value !== "budget") {
          throw new Error("--mode must be full or budget");
        }
        options.mode = value;
        break;
      }
      case "--tokens":
        options.tokens = Number(next());
        break;
      case "--path-prefix":
        options.pathPrefix = next();
        break;
      case "--include":
        options.include = next().split(",").map((item) => item.trim()).filter(Boolean);
        break;
      case "--exclude":
        options.exclude = next().split(",").map((item) => item.trim()).filter(Boolean);
        break;
      case "--max-kb":
        options.maxFileKB = Number(next());
        break;
      case "--keep-tests":
        options.excludeTests = false;
        break;
      case "--keep-generated":
        options.excludeGenerated = false;
        break;
      case "--no-tree":
        options.includeTree = false;
        break;
      case "--out":
        options.out = next();
        break;
      case "--print-head":
        options.printHead = Number(next());
        break;
      default:
        throw new Error(`Unknown option: ${arg}`);
    }
  }

  if (options.mode === "budget") {
    if (!options.tokens || !Number.isFinite(options.tokens)) {
      throw new Error("--tokens is required in budget mode");
    }
    if (options.tokens < 2000 || options.tokens > 200000) {
      throw new Error("--tokens must be between 2,000 and 200,000");
    }
  }
  if (options.maxFileKB < 1 || options.maxFileKB > 256) {
    throw new Error("--max-kb must be between 1 and 256");
  }

  return options;
}

async function main(): Promise<void> {
  loadLocalEnv();

  if (!process.env.GITHUB_SERVER_PAT) {
    console.warn(
      "Notice: GITHUB_SERVER_PAT is not set; GitHub requests use the unauthenticated limit (60 req/hr)."
    );
  }

  const { parseRepoInput } = await import("../src/core/github/validate");
  const { getDefaultBranchSha } = await import("../src/core/github/repo");
  const { getOrBuildRepoIndex } = await import("../src/core/indexer/index-repo");
  const { planDigestFromIndex } = await import("../src/core/digest/generate");
  const { renderDigest } = await import("../src/core/digest/render");
  const { streamRepoTarball } = await import("../src/core/github/archive");
  const { DIGEST_LIMITS } = await import("../src/core/config/limits");

  const input = process.argv[2];
  if (!input) {
    throw new Error(
      "Usage: pnpm tsx scripts/cli-digest.ts owner/repo [--mode budget --tokens 32000]"
    );
  }

  const options = parseOptions(process.argv.slice(3));
  const { owner, repo } = parseRepoInput(input);

  console.log(hr());
  console.log(`Replore cli-digest  ·  ${owner}/${repo}`);
  console.log(hr());

  const { sha, defaultBranch } = await getDefaultBranchSha(owner, repo);
  console.log(`Branch: ${defaultBranch}  SHA: ${sha.slice(0, 12)}…`);

  const index = await getOrBuildRepoIndex(owner, repo, sha, undefined, (stage, detail) => {
    process.stdout.write(`  [${stage}] ${detail ?? ""}\n`);
  });

  const plan = planDigestFromIndex(index, {
    mode: options.mode,
    budgetTokens: options.tokens,
    pathPrefix: options.pathPrefix,
    include: options.include,
    exclude: options.exclude,
    maxFileKB: options.maxFileKB,
    excludeTests: options.excludeTests,
    excludeGenerated: options.excludeGenerated,
    includeTree: options.includeTree,
  });

  const plannedBytes = plan.files.reduce((sum, file) => sum + file.size, 0);
  if (plannedBytes > DIGEST_LIMITS.maxDigestBytes) {
    throw new Error(
      `Selected files are ${formatBytes(plannedBytes)}, above the ${formatBytes(
        DIGEST_LIMITS.maxDigestBytes
      )} limit. Use budget mode or exclude more files.`
    );
  }

  const plannedPaths = new Set(plan.files.map((file) => file.path));
  const contents = new Map<string, string>();
  for (const path of plannedPaths) {
    const meta = index.metaFiles[path];
    if (meta !== undefined) contents.set(path, meta);
  }
  if (plannedPaths.size > 0) {
    await streamRepoTarball(
      owner,
      repo,
      sha,
      undefined,
      (file) => {
        if (plannedPaths.has(file.path)) contents.set(file.path, file.content);
      },
      plannedPaths,
      { maxFileBytes: Math.max(options.maxFileKB * 1024, 256 * 1024) }
    );
  }

  const rendered = renderDigest({
    owner,
    repo,
    commitSha: sha,
    defaultBranch,
    plan,
    contents,
    totalFiles: index.tree.length,
  });

  console.log(hr("─", 40));
  console.log(`Mode           : ${options.mode}${options.tokens ? ` (≈ ${options.tokens.toLocaleString()} tokens)` : ""}`);
  console.log(`Candidates     : ${plan.totalCandidates.toLocaleString()}`);
  console.log(`Included files : ${rendered.includedCount.toLocaleString()}`);
  console.log(`Omitted files  : ${rendered.omittedCount.toLocaleString()}`);
  console.log(`Estimated tok. : ≈ ${rendered.estimatedTokens.toLocaleString()} (chars/4, approximate)`);
  console.log(`Size           : ${formatBytes(rendered.sizeBytes)}`);
  if (plan.budgetTokens) {
    const usedPercent = ((rendered.estimatedTokens / plan.budgetTokens) * 100).toFixed(1);
    console.log(`Budget used    : ${usedPercent}% of ${plan.budgetTokens.toLocaleString()} tokens`);
  }
  if (plan.treeNotice) console.log(`Tree note      : ${plan.treeNotice}`);
  for (const warning of rendered.warnings) {
    if (warning !== plan.treeNotice) console.log(`Warning        : ${warning}`);
  }

  if (rendered.files.length > 0) {
    console.log(hr("─", 40));
    console.log("Included files:");
    for (const file of rendered.files.slice(0, 25)) {
      const why = file.why.length > 0 ? `  [${file.why.join(", ")}]` : "";
      console.log(`  ${file.path}  (≈ ${file.tokens.toLocaleString()} tokens)${why}`);
    }
    if (rendered.files.length > 25) {
      console.log(`  … ${rendered.files.length - 25} more files`);
    }
  }

  if (rendered.omitted.length > 0) {
    console.log(hr("─", 40));
    console.log("Omitted (first 10):");
    for (const file of rendered.omitted.slice(0, 10)) {
      console.log(`  ${file.path}  — ${file.reason}`);
    }
  }

  if (plan.omittedRanked && plan.omittedRanked.length > 0) {
    console.log(hr("─", 40));
    console.log("Best omitted candidates:");
    for (const file of plan.omittedRanked) {
      console.log(`  ${file.path}  — ${file.reason}`);
    }
  }
  if (plan.budgetTokens && rendered.estimatedTokens < plan.budgetTokens * 0.8) {
    console.log(
      `Spare budget: ${plan.omittedRanked?.length ?? 0} eligible candidates remain; ` +
        `${rendered.omittedCount.toLocaleString()} files were filtered out by default exclusions.`
    );
  }

  const outPath = options.out ?? `${owner}-${repo}-digest.txt`;
  fs.writeFileSync(outPath, rendered.text, "utf8");
  console.log(hr("─", 40));
  console.log(`Wrote ${formatBytes(rendered.sizeBytes)} to ${outPath}`);

  if (options.printHead > 0) {
    console.log(hr("─", 40));
    console.log(`First ${options.printHead} lines:`);
    console.log(rendered.text.split("\n").slice(0, options.printHead).join("\n"));
  }

  console.log(hr());
  console.log("Done.");
}

main().catch((error: unknown) => {
  console.error("Error:", error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
