#!/usr/bin/env tsx
import fs from "fs";
import path from "path";

interface EvalQuestion {
  id: string;
  repo: string;
  question: string;
  expectedFiles: string[];
  intent: string;
  isUnanswerable?: boolean;
}

async function main() {
  const questionsPath = path.resolve(process.cwd(), "eval/questions.json");
  if (!fs.existsSync(questionsPath)) {
    console.error(`Error: ${questionsPath} does not exist`);
    process.exit(1);
  }

  const rawData = fs.readFileSync(questionsPath, "utf-8");
  const parsed = JSON.parse(rawData) as
    | { setName?: string; questions: EvalQuestion[] }
    | EvalQuestion[];
  const questions: EvalQuestion[] = Array.isArray(parsed) ? parsed : parsed.questions;
  const setName = Array.isArray(parsed)
    ? "hand-written regression set"
    : parsed.setName || "hand-written regression set";

  console.log(`\n=== Eval Dataset Builder ===`);
  console.log(`Set: ${setName}`);
  console.log(`Loaded ${questions.length} questions from ${questionsPath}`);

  // Breakdown by repository
  const repoCounts: Record<string, number> = {};
  const intentCounts: Record<string, number> = {};
  let unanswerableCount = 0;

  for (const q of questions) {
    repoCounts[q.repo] = (repoCounts[q.repo] || 0) + 1;
    intentCounts[q.intent] = (intentCounts[q.intent] || 0) + 1;
    if (q.isUnanswerable) {
      unanswerableCount++;
    }
  }

  console.log(`\nRepository Breakdown:`);
  for (const [repo, count] of Object.entries(repoCounts)) {
    console.log(`  - ${repo}: ${count} questions`);
  }

  console.log(`\nIntent Breakdown:`);
  for (const [intent, count] of Object.entries(intentCounts)) {
    console.log(`  - ${intent}: ${count} questions`);
  }

  console.log(`\nUnanswerable / Evidence-Missing questions: ${unanswerableCount}`);

  if (questions.length < 30) {
    console.error(`Failure: expected at least 30 questions, found ${questions.length}`);
    process.exit(1);
  }

  if (unanswerableCount < 5) {
    console.error(`Failure: expected at least 5 unanswerable questions, found ${unanswerableCount}`);
    process.exit(1);
  }

  const outPath = path.resolve(process.cwd(), "eval/results/dataset-summary.json");
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  fs.writeFileSync(
    outPath,
    JSON.stringify(
      {
        setName,
        totalQuestions: questions.length,
        unanswerableCount,
        repoCounts,
        intentCounts,
        generatedAt: new Date().toISOString(),
      },
      null,
      2
    )
  );

  console.log(`\nSummary saved to ${outPath}`);
  console.log(`Dataset verification PASS.\n`);
}

main().catch((err) => {
  console.error("Fatal:", err);
  process.exit(1);
});

