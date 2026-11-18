#!/usr/bin/env tsx
/**
 * Build a small retrieval benchmark from real merged pull requests.
 *
 * Usage:
 *   pnpm tsx scripts/eval/build-benchmark.ts
 *
 * For a fixed list of public repositories this fetches recently merged PRs,
 * keeps source files that still exist at HEAD, and records the PR title as the
 * question plus PR provenance. The output is deterministic for a given GitHub
 * state and is never hand-edited to improve scores.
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

const REPOS = ["colinhacks/zod", "psf/requests", "sindresorhus/ky"] as const;
const TARGET_TOTAL = 10;
const PER_REPO = 4;

interface GitHubPull {
  number: number;
  title: string;
  merged_at: string | null;
  base: { ref: string };
}

interface GitHubPullFile {
  filename: string;
  status: string;
}

interface BenchmarkQuestion {
  id: string;
  repo: string;
  question: string;
  expectedFiles: string[];
  intent: string;
  provenance: { pullRequest: number; note: string };
}

function githubHeaders(): Record<string, string> {
  const token = process.env.GITHUB_SERVER_PAT || process.env.GITHUB_TOKEN;
  return {
    accept: "application/vnd.github+json",
    "user-agent": "replore-eval-benchmark",
    ...(token ? { authorization: `Bearer ${token}` } : {}),
  };
}

async function githubJson<T>(url: string): Promise<T> {
  const response = await fetch(url, { headers: githubHeaders() });
  if (!response.ok) {
    throw new Error(`GitHub request failed: ${response.status} ${response.statusText} (${url})`);
  }
  return (await response.json()) as T;
}

function isSourcePath(filePath: string): boolean {
  if (!/\.(ts|tsx|js|mjs|cjs|py)$/.test(filePath)) return false;
  if (/(^|\/)(test|tests|__tests__|spec|fixtures|examples|bench|benchmarks|docs?)\//i.test(filePath)) {
    return false;
  }
  if (/\.(test|spec)\.[a-z]+$/i.test(filePath)) return false;
  return true;
}

function isUsableTitle(title: string): boolean {
  const lower = title.toLowerCase();
  if (title.length < 24) return false;
  if (
    ["bump", "chore", "deps", "dependency", "release", "ci:", "typo", "docs:", "readme"].some(
      (word) => lower.includes(word)
    )
  ) {
    return false;
  }
  return true;
}

async function main() {
  loadLocalEnv();

  const questions: BenchmarkQuestion[] = [];

  for (const repo of REPOS) {
    if (questions.length >= TARGET_TOTAL) break;

    const [owner, name] = repo.split("/");
    const tree = await githubJson<{ tree: { path: string; type: string }[] }>(
      `https://api.github.com/repos/${owner}/${name}/git/trees/HEAD?recursive=1`
    );
    const headPaths = new Set(
      tree.tree.filter((entry) => entry.type === "blob").map((entry) => entry.path)
    );

    const pulls = await githubJson<GitHubPull[]>(
      `https://api.github.com/repos/${owner}/${name}/pulls?state=closed&sort=updated&direction=desc&per_page=60`
    );

    const candidates = pulls.filter(
      (pull) =>
        pull.merged_at !== null &&
        isUsableTitle(pull.title) &&
        !questions.some((q) => q.id === `${name}-pr-${pull.number}`)
    );

    let added = 0;
    for (const pull of candidates) {
      if (added >= PER_REPO || questions.length >= TARGET_TOTAL) break;

      const files = await githubJson<GitHubPullFile[]>(
        `https://api.github.com/repos/${owner}/${name}/pulls/${pull.number}/files?per_page=100`
      );
      const expectedFiles = files
        .filter((file) => file.status !== "removed" && isSourcePath(file.filename))
        .map((file) => file.filename)
        .filter((filePath) => headPaths.has(filePath))
        .slice(0, 3);

      if (expectedFiles.length === 0) continue;

      questions.push({
        id: `${name}-pr-${pull.number}`,
        repo,
        question: pull.title.replace(/\s+/g, " ").trim(),
        expectedFiles,
        intent: "code_logic",
        provenance: {
          pullRequest: pull.number,
          note: "Merged PR title used as the question; expected files are PR-changed files still present at HEAD.",
        },
      });
      added++;
      console.log(`[added] ${repo} PR #${pull.number}: ${pull.title.slice(0, 70)}`);
    }
  }

  if (questions.length < TARGET_TOTAL) {
    console.error(`Error: collected only ${questions.length}/${TARGET_TOTAL} benchmark questions`);
    process.exit(1);
  }

  const outPath = path.resolve(process.cwd(), "eval/benchmark.json");
  fs.writeFileSync(
    outPath,
    JSON.stringify(
      {
        setName: "merged-PR benchmark",
        questions,
      },
      null,
      2
    ) + "\n"
  );

  console.log(`\nWrote ${questions.length} questions to ${outPath}`);
}

main().catch((err) => {
  console.error("Fatal:", err);
  process.exit(1);
});
