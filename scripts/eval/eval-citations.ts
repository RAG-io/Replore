#!/usr/bin/env tsx
/**
 * Citation evaluation over the hand-written regression set.
 *
 * Usage:
 *   pnpm tsx scripts/eval/eval-citations.ts [--limit=N] [--offset=N] [--pace-ms=N] [--byok]
 *
 * Defaults to every question in eval/questions.json. Shared provider limits are
 * respected unless --byok is passed, in which case the visitor key is used and
 * the run is labelled accordingly. The run stops cleanly when the global LLM
 * cap is reached.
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
  displayedLinks: number;
  evidenceMissingDetected: boolean;
  errorCode?: string;
  answerText: string;
  citations: { path: string; start: number; end: number; valid: boolean; permalink: string }[];
}

function parseArgs(args: string[]) {
  const options = {
    limit: Number.POSITIVE_INFINITY,
    offset: 0,
    paceMs: 1500,
    byok: false,
  };

  for (const arg of args) {
    if (arg.startsWith("--limit=")) {
      const value = Number.parseInt(arg.slice("--limit=".length), 10);
      if (Number.isFinite(value) && value > 0) options.limit = value;
    } else if (arg.startsWith("--offset=")) {
      const value = Number.parseInt(arg.slice("--offset=".length), 10);
      if (Number.isFinite(value) && value >= 0) options.offset = value;
    } else if (arg.startsWith("--pace-ms=")) {
      const value = Number.parseInt(arg.slice("--pace-ms=".length), 10);
      if (Number.isFinite(value) && value >= 0) options.paceMs = value;
    } else if (arg === "--byok") {
      options.byok = true;
    }
  }

  return options;
}

async function main() {
  loadLocalEnv();
  const options = parseArgs(process.argv.slice(2));
  const { runChatPipeline, reportsMissingEvidence } = await import("../../src/core/chat/pipeline");
  const { env } = await import("../../src/core/config/env");

  const questionsPath = path.resolve(process.cwd(), "eval/questions.json");
  if (!fs.existsSync(questionsPath)) {
    console.error(`Error: questions file not found at ${questionsPath}`);
    process.exit(1);
  }

  const raw = JSON.parse(fs.readFileSync(questionsPath, "utf-8")) as
    | { setName?: string; questions: EvalQuestion[] }
    | EvalQuestion[];
  const allQuestions = Array.isArray(raw) ? raw : raw.questions;
  const setName = Array.isArray(raw) ? "hand-written regression set" : raw.setName || "hand-written regression set";
  const selectedQuestions = allQuestions
    .slice(options.offset)
    .slice(0, Number.isFinite(options.limit) ? options.limit : undefined);

  console.log(`\n=== Citation Evaluation · ${setName} ===`);
  console.log(`Questions: ${selectedQuestions.length} of ${allQuestions.length} (offset ${options.offset})`);
  console.log(`Quota mode: ${options.byok ? "visitor key (BYOK)" : "shared provider limits"}`);
  if (options.paceMs > 0) console.log(`Pacing: ${options.paceMs} ms between questions`);

  const results: CitationEvalItem[] = [];
  let globalTotalCitations = 0;
  let globalValidCitations = 0;
  let globalDisplayedLinks = 0;
  let unanswerableHandledCorrectly = 0;
  const totalUnanswerable = selectedQuestions.filter((q) => q.isUnanswerable).length;
  let stoppedAtCap = false;
  let completed = 0;

  for (const q of selectedQuestions) {
    const [owner, repo] = q.repo.split("/");
    console.log(`\n[eval] Testing ${q.id} on ${q.repo}...`);

    const req = {
      owner: owner!,
      repo: repo!,
      message: q.question,
      apiKey: options.byok ? env.GEMINI_API_KEY : undefined,
    };

    let fullText = "";
    let citationsList: { path: string; start: number; end: number; valid: boolean; permalink: string }[] = [];
    let errorCode: string | undefined;

    try {
      for await (const event of runChatPipeline(req)) {
        if (event.type === "delta") {
          fullText += event.text;
        } else if (event.type === "citations") {
          citationsList = event.items;
        } else if (event.type === "error") {
          errorCode = event.code;
        }
      }
    } catch (err: unknown) {
      const message = (err as Error).message || "";
      console.warn(`[warn] Pipeline execution issue for ${q.id}: ${message}`);
      if (message.includes("GLOBAL_LLM_BUSY")) {
        errorCode = "GLOBAL_LLM_BUSY";
      }
    }

    if (errorCode === "GLOBAL_LLM_BUSY") {
      stoppedAtCap = true;
      console.log("[stop] Global LLM cap reached; stopping cleanly.");
      break;
    }

    completed++;
    const totalCitations = citationsList.length;
    const validCitations = citationsList.filter((c) => c.valid).length;
    const displayedLinks = citationsList.filter(
      (c) => c.valid && c.permalink.startsWith("https://github.com/")
    ).length;
    globalTotalCitations += totalCitations;
    globalValidCitations += validCitations;
    globalDisplayedLinks += displayedLinks;

    const evidenceMissingDetected = reportsMissingEvidence(fullText);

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
      displayedLinks,
      evidenceMissingDetected,
      errorCode,
      answerText: fullText.slice(0, 8000),
      citations: citationsList,
    });

    console.log(
      `  - Citations: ${validCitations}/${totalCitations} valid. Displayed links: ${displayedLinks}. Evidence-missing detected: ${evidenceMissingDetected}`
    );

    if (options.paceMs > 0) {
      await new Promise((resolve) => setTimeout(resolve, options.paceMs));
    }
  }

  const modelCitationAccuracy =
    globalTotalCitations > 0 ? (globalValidCitations / globalTotalCitations) * 100 : 100;
  const displayedLinkValidity =
    globalValidCitations > 0 ? (globalDisplayedLinks / globalValidCitations) * 100 : 100;
  const unanswerableAccuracy =
    totalUnanswerable > 0 ? (unanswerableHandledCorrectly / totalUnanswerable) * 100 : 100;

  const failedUnanswerable = results.filter(
    (r) => r.isUnanswerable && !r.evidenceMissingDetected
  );
  const unansweredUnanswerable = selectedQuestions
    .filter((q) => q.isUnanswerable && !results.some((r) => r.id === q.id))
    .map((q) => ({ id: q.id, question: q.question, reason: "not run" }));

  console.log(`\n=== Citation Evaluation Summary · ${setName} ===`);
  console.log(`Evaluated Questions:              ${completed}`);
  console.log(`Total Citations Cited:            ${globalTotalCitations}`);
  console.log(`Model Citation Accuracy:          ${modelCitationAccuracy.toFixed(1)}% (${globalValidCitations}/${globalTotalCitations} cited and valid)`);
  console.log(`Displayed-Link Validity:          ${displayedLinkValidity.toFixed(1)}% (${globalDisplayedLinks}/${globalValidCitations} valid citations have GitHub permalinks)`);
  console.log(
    `Unanswerable Accuracy:            ${unanswerableAccuracy.toFixed(1)}% (${unanswerableHandledCorrectly}/${totalUnanswerable})`
  );
  if (stoppedAtCap) console.log("Stopped early:                   global LLM cap reached");

  const notEvidenceMissing: Array<{
    id: string;
    question: string;
    reason: string;
    answerText?: string;
    citations?: CitationEvalItem["citations"];
  }> = [
    ...failedUnanswerable.map((r) => ({
      id: r.id,
      question: r.question,
      answerText: r.answerText,
      citations: r.citations,
      reason:
        r.citations.length > 0
          ? "Answered with citations instead of reporting missing evidence"
          : "Answer did not state which evidence was missing",
    })),
    ...unansweredUnanswerable,
  ];

  if (notEvidenceMissing.length > 0) {
    console.log(`\nUnanswerable questions NOT answered as evidence-missing:`);
    for (const item of notEvidenceMissing) {
      console.log(`\n--- ${item.id}: ${item.question}`);
      console.log(`Reason: ${item.reason}`);
      if (item.citations && item.citations.length > 0) {
        console.log(
          `Citations: ${item.citations.map((c) => `${c.path}:${c.start}-${c.end} (${c.valid ? "valid" : "invalid"})`).join(", ")}`
        );
      }
      if (item.answerText !== undefined) {
        console.log(`Answer:\n${item.answerText || "(empty)"}`);
      }
    }
  } else {
    console.log(`\nUnanswerable questions NOT answered as evidence-missing: none`);
  }

  const outPath = path.resolve(process.cwd(), "eval/results/citations.json");
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  fs.writeFileSync(
    outPath,
    JSON.stringify(
      {
        setName,
        quotaMode: options.byok ? "byok" : "shared",
        metrics: {
          totalQuestionsTested: completed,
          totalQuestionsInSet: allQuestions.length,
          totalCitations: globalTotalCitations,
          validCitations: globalValidCitations,
          modelCitationAccuracyPercentage: Number(modelCitationAccuracy.toFixed(2)),
          displayedLinkValidityPercentage: Number(displayedLinkValidity.toFixed(2)),
          unanswerableAccuracyPercentage: Number(unanswerableAccuracy.toFixed(2)),
          stoppedAtGlobalCap: stoppedAtCap,
        },
        unanswerableNotEvidenceMissing: notEvidenceMissing,
        results,
        evaluatedAt: new Date().toISOString(),
      },
      null,
      2
    )
  );

  console.log(`\nResults saved to ${outPath}\n`);
}

main().catch((err) => {
  console.error("Fatal:", err);
  process.exit(1);
});
