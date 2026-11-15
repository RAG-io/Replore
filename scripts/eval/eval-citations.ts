#!/usr/bin/env tsx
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

interface EvalQuestion {
  id: string;
  repo: string;
  question: string;
  expectedFiles: string[];
  intent: string;
  isUnanswerable?: boolean;
}

interface CitationEvalItem {
  id: string;
  repo: string;
  question: string;
  isUnanswerable: boolean;
  totalCitations: number;
  validCitations: number;
  evidenceMissingDetected: boolean;
  citations: { path: string; start: number; end: number; valid: boolean; permalink: string }[];
}

async function main() {
  loadLocalEnv();
  const { runChatPipeline } = await import("../../src/core/chat/pipeline");
  const { env } = await import("../../src/core/config/env");

  const questionsPath = path.resolve(process.cwd(), "eval/questions.json");
  if (!fs.existsSync(questionsPath)) {
    console.error(`Error: questions file not found at ${questionsPath}`);
    process.exit(1);
  }

  const questions: EvalQuestion[] = JSON.parse(fs.readFileSync(questionsPath, "utf-8"));
  console.log(`\n=== Running Citations Evaluation ===`);

  // Select a subset of questions across each repo + all unanswerable questions
  const selectedQuestions: EvalQuestion[] = [];
  const repoBuckets: Record<string, number> = {};

  for (const q of questions) {
    if (q.isUnanswerable) {
      selectedQuestions.push(q);
    } else {
      const count = repoBuckets[q.repo] || 0;
      if (count < 2) {
        selectedQuestions.push(q);
        repoBuckets[q.repo] = count + 1;
      }
    }
  }

  console.log(`Selected ${selectedQuestions.length} representative questions (${questions.filter((q) => q.isUnanswerable).length} unanswerable).`);

  const results: CitationEvalItem[] = [];
  let globalTotalCitations = 0;
  let globalValidCitations = 0;
  let unanswerableHandledCorrectly = 0;
  const totalUnanswerable = selectedQuestions.filter((q) => q.isUnanswerable).length;

  for (const q of selectedQuestions) {
    const [owner, repo] = q.repo.split("/");
    console.log(`\n[eval] Testing ${q.id} on ${q.repo}...`);

    const req = {
      owner: owner!,
      repo: repo!,
      message: q.question,
      apiKey: env.GEMINI_API_KEY,
    };

    let fullText = "";
    let citationsList: { path: string; start: number; end: number; valid: boolean; permalink: string }[] = [];

    try {
      for await (const event of runChatPipeline(req)) {
        if (event.type === "delta") {
          fullText += event.text;
        } else if (event.type === "citations") {
          citationsList = event.items;
        }
      }
    } catch (err: unknown) {
      console.warn(`[warn] Pipeline execution issue for ${q.id}: ${(err as Error).message}`);
    }

    const totalCitations = citationsList.length;
    const validCitations = citationsList.filter((c) => c.valid).length;
    globalTotalCitations += totalCitations;
    globalValidCitations += validCitations;

    const lowerText = fullText.toLowerCase();
    const evidenceMissingDetected =
      lowerText.includes("missing") ||
      lowerText.includes("not found") ||
      lowerText.includes("does not contain") ||
      lowerText.includes("could not verify") ||
      lowerText.includes("no matching") ||
      lowerText.includes("unable to find") ||
      lowerText.includes("unavailable");

    if (q.isUnanswerable && evidenceMissingDetected) {
      unanswerableHandledCorrectly++;
    }

    results.push({
      id: q.id,
      repo: q.repo,
      question: q.question,
      isUnanswerable: !!q.isUnanswerable,
      totalCitations,
      validCitations,
      evidenceMissingDetected,
      citations: citationsList,
    });

    console.log(
      `  - Citations: ${validCitations}/${totalCitations} valid. Evidence-missing detected: ${evidenceMissingDetected}`
    );
  }

  const overallValidity =
    globalTotalCitations > 0 ? (globalValidCitations / globalTotalCitations) * 100 : 100;
  const unanswerableAccuracy =
    totalUnanswerable > 0 ? (unanswerableHandledCorrectly / totalUnanswerable) * 100 : 100;

  console.log(`\n=== Citation Evaluation Summary ===`);
  console.log(`Evaluated Questions:             ${selectedQuestions.length}`);
  console.log(`Total Citations Generated:       ${globalTotalCitations}`);
  console.log(`Valid Citations:                 ${globalValidCitations}`);
  console.log(`Overall Citation Validity:       ${overallValidity.toFixed(1)}%`);
  console.log(
    `Unanswerable Accuracy:           ${unanswerableAccuracy.toFixed(1)}% (${unanswerableHandledCorrectly}/${totalUnanswerable})`
  );
  console.log(`===================================\n`);

  const outPath = path.resolve(process.cwd(), "eval/results/citations.json");
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  fs.writeFileSync(
    outPath,
    JSON.stringify(
      {
        metrics: {
          totalQuestionsTested: selectedQuestions.length,
          totalCitations: globalTotalCitations,
          validCitations: globalValidCitations,
          validityPercentage: Number(overallValidity.toFixed(2)),
          unanswerableAccuracyPercentage: Number(unanswerableAccuracy.toFixed(2)),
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
