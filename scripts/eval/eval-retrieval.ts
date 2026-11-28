#!/usr/bin/env tsx
/**
 * Retrieval evaluation (deterministic candidate generation + selection).
 *
 * Usage:
 *   pnpm tsx scripts/eval/eval-retrieval.ts [--benchmark] [--questions=path]
 *
 * Defaults to the hand-written regression set in eval/questions.json.
 * --benchmark evaluates eval/benchmark.json (merged-PR derived questions).
 */
import fs from "node:fs";
import path from "node:path";
import type { RepoIndex } from "../../src/core/indexer/index-repo";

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

interface EvalQuestion {
  id: string;
  repo: string;
  question: string;
  expectedFiles: string[];
  intent: string;
  isUnanswerable?: boolean;
  provenance?: { issue?: number; pullRequest?: number; note?: string };
}

interface QuestionRetrievalResult {
  id: string;
  repo: string;
  question: string;
  expectedFiles: string[];
  selectedFiles: string[];
  recalled: boolean;
  reciprocalRank: number;
  latencyMs: number;
  provenance?: { issue?: number; pullRequest?: number; note?: string };
}

function parseArgs(args: string[]) {
  const options = {
    benchmark: false,
    questionsPath: undefined as string | undefined,
  };
  for (const arg of args) {
    if (arg === "--benchmark") options.benchmark = true;
    else if (arg.startsWith("--questions=")) options.questionsPath = arg.slice("--questions=".length);
  }
  return options;
}

async function main() {
  loadLocalEnv();
  const options = parseArgs(process.argv.slice(2));
  const { getOrBuildRepoIndex } = await import("../../src/core/indexer/index-repo");
  const { generateCandidates } = await import("../../src/core/chat/candidates");
  const { selectFilesForQuery } = await import("../../src/core/chat/select-files");

  const questionsPath = path.resolve(
    process.cwd(),
    options.questionsPath || (options.benchmark ? "eval/benchmark.json" : "eval/questions.json")
  );
  if (!fs.existsSync(questionsPath)) {
    console.error(`Error: questions file not found at ${questionsPath}`);
    process.exit(1);
  }

  const raw = JSON.parse(fs.readFileSync(questionsPath, "utf-8")) as
    | { setName?: string; questions: EvalQuestion[] }
    | EvalQuestion[];
  const questions = Array.isArray(raw) ? raw : raw.questions;
  const setName = Array.isArray(raw)
    ? "hand-written regression set"
    : raw.setName || "hand-written regression set";

  console.log(`\n=== Running Retrieval Evaluation · ${setName} (${questions.length} questions) ===`);

  const indexCache = new Map<string, RepoIndex>();

  async function getIndex(repoName: string): Promise<RepoIndex> {
    if (indexCache.has(repoName)) return indexCache.get(repoName)!;
    const [owner, repo] = repoName.split("/");
    console.log(`[indexing] Loading index for ${repoName}...`);
    const { getDefaultBranchSha } = await import("../../src/core/github/repo");
    const { sha } = await getDefaultBranchSha(owner!, repo!);
    const index = await getOrBuildRepoIndex(owner!, repo!, sha);
    indexCache.set(repoName, index);
    return index;
  }

  const results: QuestionRetrievalResult[] = [];
  let totalRecalled = 0;
  let totalMRR = 0;
  let answerableCount = 0;

  for (const q of questions) {
    if (q.isUnanswerable) continue;

    answerableCount++;
    const index = await getIndex(q.repo);

    const start = Date.now();
    const candidates = generateCandidates(q.question, index);
    const selection = await selectFilesForQuery(q.question, candidates, index, 25);
    const latencyMs = Date.now() - start;

    let firstRank = -1;
    for (let r = 0; r < selection.files.length; r++) {
      const file = selection.files[r]!;
      if (q.expectedFiles.some((exp) => file === exp || file.endsWith(exp) || exp.endsWith(file))) {
        firstRank = r + 1;
        break;
      }
    }

    const recalled = firstRank !== -1;
    const reciprocalRank = recalled ? 1 / firstRank : 0;

    if (recalled) totalRecalled++;
    totalMRR += reciprocalRank;

    results.push({
      id: q.id,
      repo: q.repo,
      question: q.question,
      expectedFiles: q.expectedFiles,
      selectedFiles: selection.files.slice(0, 25),
      recalled,
      reciprocalRank,
      latencyMs,
      provenance: q.provenance,
    });

    const mark = recalled ? "✓ PASS" : "✗ MISS";
    console.log(
      `[${mark}] ${q.id} (rank: ${firstRank > 0 ? firstRank : "none"}, ${latencyMs}ms): ${q.question.slice(0, 60)}...`
    );
  }

  const recallAt25 = answerableCount > 0 ? (totalRecalled / answerableCount) * 100 : 0;
  const meanMRR = answerableCount > 0 ? totalMRR / answerableCount : 0;
  const meanLatency =
    results.length > 0 ? results.reduce((acc, r) => acc + r.latencyMs, 0) / results.length : 0;

  console.log(`\n=== Retrieval Evaluation Summary · ${setName} ===`);
  console.log(`Answerable Questions: ${answerableCount}`);
  console.log(`Recall@25:            ${recallAt25.toFixed(1)}% (${totalRecalled}/${answerableCount})`);
  console.log(`Mean Reciprocal Rank: ${meanMRR.toFixed(3)}`);
  console.log(`Average Latency:      ${meanLatency.toFixed(1)} ms`);
  console.log(`====================================\n`);

  const outPath = path.resolve(
    process.cwd(),
    options.benchmark ? "eval/results/retrieval-benchmark.json" : "eval/results/retrieval.json"
  );
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  fs.writeFileSync(
    outPath,
    JSON.stringify(
      {
        setName,
        metrics: {
          totalQuestions: answerableCount,
          recalledCount: totalRecalled,
          recallAt25Percent: Number(recallAt25.toFixed(2)),
          mrr: Number(meanMRR.toFixed(3)),
          meanLatencyMs: Number(meanLatency.toFixed(1)),
        },
        results,
        evaluatedAt: new Date().toISOString(),
      },
      null,
      2
    )
  );

  console.log(`Results saved to ${outPath}\n`);
}

main().catch((err) => {
  console.error("Fatal:", err);
  process.exit(1);
});
