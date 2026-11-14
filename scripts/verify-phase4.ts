#!/usr/bin/env tsx
/**
 * scripts/verify-phase4.ts — Repository indexer verification script.
 * Usage: pnpm tsx scripts/verify-phase4.ts <owner/repo> [--json]
 *
 * Runs indexer on <owner/repo> (or reads fresh index) and verifies generic
 * and repo-specific invariants. Exits with code 0 on all PASS, 1 on FAIL.
 *
 * If GitHub token is not set, safely reports NOT RUN with exact instructions.
 */

import fs from "node:fs";
import path from "node:path";

interface CheckResult {
  name: string;
  passed: boolean;
  detail: string;
}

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

async function main() {
  loadLocalEnv();

  const args = process.argv.slice(2);
  const isJson = args.includes("--json");
  const repoArg = args.find((a) => !a.startsWith("--"));

  if (!repoArg) {
    console.error("Usage: pnpm tsx scripts/verify-phase4.ts <owner/repo> [--json]");
    process.exit(1);
  }

  const { parseRepoInput } = await import("../src/core/github/validate");
  let owner: string;
  let repo: string;
  try {
    const parsed = parseRepoInput(repoArg);
    owner = parsed.owner;
    repo = parsed.repo;
  } catch (err) {
    console.error(`Invalid repo format: ${(err as Error).message}`);
    process.exit(1);
  }

  const token = process.env.GITHUB_SERVER_PAT;
  if (!token) {
    if (isJson) {
      console.log(
        JSON.stringify({
          status: "NOT RUN",
          reason: "GITHUB_SERVER_PAT is not set in environment or .env.local",
          owner,
          repo,
        })
      );
    } else {
      console.log("==================================================================");
      console.log(`Repository Indexer Verification  ·  ${owner}/${repo}`);
      console.log("==================================================================");
      console.log("STATUS: NOT RUN");
      console.log("Reason: GITHUB_SERVER_PAT is not set in environment or .env.local.");
      console.log("\nTo run against live GitHub, export your GitHub token and run:");
      console.log(`  GITHUB_SERVER_PAT=<pat> pnpm tsx scripts/verify-phase4.ts ${owner}/${repo}`);
      console.log("==================================================================");
    }
    process.exit(0);
  }

  const { getDefaultBranchSha } = await import("../src/core/github/repo");
  const { getOrBuildRepoIndex, INDEX_VERSION } = await import("../src/core/indexer/index-repo");
  const { isTestPath } = await import("../src/core/indexer/filters");
  const { env } = await import("../src/core/config/env");

  if (!isJson) {
    console.log("==================================================================");
    console.log(`Repository Indexer Verification  ·  ${owner}/${repo}`);
    console.log("==================================================================");
  }

  let commitSha: string;
  try {
    const resolved = await getDefaultBranchSha(owner, repo, token);
    commitSha = resolved.sha;
    if (!isJson) {
      console.log(`Branch: ${resolved.defaultBranch}  SHA: ${commitSha.slice(0, 12)}…`);
    }
  } catch (err) {
    console.error(`Failed to resolve repository SHA: ${(err as Error).message}`);
    process.exit(1);
  }

  // Execute indexer
  const index = await getOrBuildRepoIndex(owner, repo, commitSha, token, (stage, detail) => {
    if (!isJson) {
      process.stdout.write(`  [${stage}] ${detail ?? ""}\n`);
    }
  });

  const checks: CheckResult[] = [];
  function record(name: string, passed: boolean, detail: string) {
    checks.push({ name, passed, detail });
  }

  // 1. Mode check
  record(
    "Mode is full",
    index.mode === "full",
    `mode = "${index.mode}"`
  );

  // 2. Parsed files cap
  const maxFiles = env.MAX_FILES_INDEXED;
  record(
    "Parsed files within cap",
    index.parsedFiles.length <= maxFiles,
    `parsedFiles = ${index.parsedFiles.length} (cap: ${maxFiles})`
  );

  // 3. LOC sum match
  let locSumMatch = false;
  let locDetail = "";
  if (index.loc) {
    const sumLoc = Object.values(index.loc).reduce((acc, n) => acc + n, 0);
    locSumMatch = sumLoc === index.totalLines;
    locDetail = `sum(loc) = ${sumLoc}, totalLines = ${index.totalLines}`;
  } else {
    locDetail = "loc is null (light mode)";
    locSumMatch = index.mode === "light";
  }
  record("LOC sum match", locSumMatch, locDetail);

  // 4. Start reading paths exist in tree
  const treePathSet = new Set(index.tree.map((e) => e.path));
  const entryPointsObj = (index.entryPoints as { startReading?: Array<{ path: string; kind: string; reason: string }>; howToRun?: { sections?: Array<{ items?: Array<{ kind: string; command: string; source?: { path: string } }> }> } }) || {};
  const startReading = entryPointsObj.startReading || [];
  const startReadingMissing = startReading.filter((item) => !treePathSet.has(item.path));
  record(
    "Start reading paths exist in tree",
    startReadingMissing.length === 0,
    startReadingMissing.length === 0
      ? `all ${startReading.length} items exist in tree`
      : `missing: ${startReadingMissing.map((m) => m.path).join(", ")}`
  );

  // 5. How-to-run verbatim check
  const howToRun = entryPointsObj.howToRun;
  let allVerbatimValid = true;
  let verbatimCount = 0;
  if (howToRun?.sections) {
    for (const sec of howToRun.sections) {
      for (const itm of sec.items || []) {
        if (itm.kind === "verbatim" && itm.source?.path) {
          verbatimCount++;
          const sourceText = index.metaFiles[itm.source.path] || "";
          const normSource = sourceText.replace(/\s+/g, " ");
          const normCmd = itm.command.replace(/\s+/g, " ");
          if (!normSource.includes(normCmd)) {
            allVerbatimValid = false;
          }
        }
      }
    }
  }
  record(
    "How-to-run verbatim substrings match source",
    allVerbatimValid,
    `${verbatimCount} verbatim commands checked`
  );

  // 6. Nodes within cap
  const graphObj = (index.graph as {
    mode?: string;
    nodes?: Array<{ id: string; fileCount: number; dominantLanguage: string | null }>;
    edges?: Array<{ from: string; to: string; weight: number; samples: Array<{ from: string; to: string }> }>;
    edgeCount?: number;
  }) || {};
  const nodes = graphObj.nodes || [];
  const edges = graphObj.edges || [];
  record(
    "Graph nodes within MAX_GRAPH_NODES",
    nodes.length <= env.MAX_GRAPH_NODES,
    `nodes = ${nodes.length} (cap: ${env.MAX_GRAPH_NODES})`
  );

  // 7. Test files absent from mostImported
  const statsObj = (index.stats as {
    mostImported?: Array<{ path: string; inDegree: number }>;
    parsedFiles?: number;
    eligibleFiles?: number;
    parseTruncated?: boolean;
    filesWithParseErrors?: number;
    skipReasons?: Record<string, number>;
    externalTop?: Array<{ name: string; importingFiles: number }>;
  }) || {};
  const mostImported = statsObj.mostImported || [];
  const testInMostImported = mostImported.filter((m) => isTestPath(m.path));
  record(
    "Test files absent from mostImported",
    testInMostImported.length === 0,
    testInMostImported.length === 0
      ? `0 test files in top ${mostImported.length}`
      : `found test files: ${testInMostImported.map((t) => t.path).join(", ")}`
  );

  // 8. Test files absent from startReading
  const testInStartReading = startReading.filter((m) => isTestPath(m.path));
  record(
    "Test files absent from startReading",
    testInStartReading.length === 0,
    testInStartReading.length === 0
      ? `0 test files in startReading`
      : `found test files: ${testInStartReading.map((t) => t.path).join(", ")}`
  );

  // 9. Parse coverage checks
  const eligibleFiles = statsObj.eligibleFiles ?? index.parsedFiles.length;
  const parsedFilesCount = statsObj.parsedFiles ?? index.parsedFiles.length;
  const parseTruncated = statsObj.parseTruncated ?? false;
  const coverageRatio = eligibleFiles > 0 ? parsedFilesCount / eligibleFiles : 1;
  const coveragePassed = parseTruncated ? true : coverageRatio >= 0.95;
  record(
    "Parse coverage ratio (parsedFiles/eligibleFiles >= 0.95 unless truncated)",
    coveragePassed,
    parseTruncated
      ? `truncated at cap: parsed ${parsedFilesCount}/${eligibleFiles} (${(coverageRatio * 100).toFixed(1)}%)`
      : `parsed ${parsedFilesCount}/${eligibleFiles} (${(coverageRatio * 100).toFixed(1)}%)`
  );

  // 10. External modules >= 5
  const externalTop = statsObj.externalTop || [];
  record(
    ">= 5 distinct top external modules",
    externalTop.length >= 5,
    `${externalTop.length} external modules recorded (${externalTop.slice(0, 5).map((m) => m.name).join(", ")})`
  );

  // 11. Graph edges valid
  const nodeIds = new Set(nodes.map((n) => n.id));
  let invalidEdgesCount = 0;
  for (const edge of edges) {
    if (!nodeIds.has(edge.from) || !nodeIds.has(edge.to) || edge.from === edge.to || edge.weight < 1) {
      invalidEdgesCount++;
    }
  }
  record(
    "Graph edges valid cross-node connections",
    invalidEdgesCount === 0,
    `${edges.length} edges checked, ${invalidEdgesCount} invalid`
  );

  // 12. Deterministic cache hit on same SHA
  const cachedRun = await getOrBuildRepoIndex(owner, repo, commitSha, token);
  const cacheHit =
    cachedRun.indexVersion === INDEX_VERSION &&
    cachedRun.parsedFiles.length === index.parsedFiles.length &&
    cachedRun.sourceBytes === index.sourceBytes;
  record(
    "Deterministic run-to-run (identical SHA cache hit)",
    cacheHit,
    `cached indexVersion=${cachedRun.indexVersion}, parsedFiles=${cachedRun.parsedFiles.length}`
  );

  // 13. facebook/react-specific checks
  const isReact = owner.toLowerCase() === "facebook" && repo.toLowerCase() === "react";
  if (isReact) {
    record(
      "React: graph mode is workspace",
      graphObj.mode === "workspace",
      `mode = "${graphObj.mode}"`
    );

    record(
      "React: parsedFiles >= 1,000",
      parsedFilesCount >= 1000,
      `parsedFiles = ${parsedFilesCount} (eligible = ${eligibleFiles})`
    );

    const REQUIRED_REACT_PACKAGES = ["react", "react-dom", "react-reconciler", "scheduler", "shared"];
    const missingReactPkgs = REQUIRED_REACT_PACKAGES.filter((p) => !nodeIds.has(p));
    record(
      "React: includes core packages",
      missingReactPkgs.length === 0,
      missingReactPkgs.length === 0
        ? `found: ${REQUIRED_REACT_PACKAGES.join(", ")}`
        : `missing: ${missingReactPkgs.join(", ")}`
    );

    const badNodes = nodes.filter(
      (n) => n.id.startsWith("compiler/") || n.id.startsWith("fixtures/")
    );
    record(
      "React: no compiler/ or fixtures/ nodes",
      badNodes.length === 0,
      badNodes.length === 0
        ? "0 compiler/fixtures nodes"
        : `bad nodes: ${badNodes.map((n) => n.id).join(", ")}`
    );

    const edgeCount = graphObj.edgeCount ?? edges.length;
    record(
      "React: edgeCount >= 20",
      edgeCount >= 20,
      `edgeCount = ${edgeCount}`
    );
  }

  const allPassed = checks.every((c) => c.passed);

  if (isJson) {
    console.log(
      JSON.stringify(
        {
          owner,
          repo,
          commitSha,
          status: allPassed ? "PASS" : "FAIL",
          checks,
          skipReasons: statsObj.skipReasons,
          graphSummary: {
            mode: graphObj.mode,
            nodeCount: nodes.length,
            edgeCount: edges.length,
            nodes: nodes.map((n) => n.id),
            top5Edges: edges.slice(0, 5),
          },
        },
        null,
        2
      )
    );
  } else {
    console.log("\nVERIFICATION RESULTS:");
    console.log("------------------------------------------------------------------");
    for (const chk of checks) {
      const badge = chk.passed ? "PASS" : "FAIL";
      console.log(`[${badge}] ${chk.name}: ${chk.detail}`);
    }

    if (statsObj.skipReasons) {
      console.log("\nSkip-Reason Summary:");
      console.log("------------------------------------------------------------------");
      for (const [reason, count] of Object.entries(statsObj.skipReasons)) {
        console.log(`  ${reason.padEnd(25)}: ${count}`);
      }
    }

    if (isReact) {
      console.log("\nReact Graph Inspection:");
      console.log(`  Nodes (${nodes.length}): ${nodes.map((n) => n.id).join(", ")}`);
      console.log(`  Top 5 cross-package edges:`);
      for (const e of edges.slice(0, 5)) {
        console.log(`    ${e.from} ──(${e.weight})──> ${e.to}`);
      }
    }

    console.log("==================================================================");
    console.log(allPassed ? "OVERALL: PASS" : "OVERALL: FAIL");
    console.log("==================================================================");
  }

  process.exit(allPassed ? 0 : 1);
}

main().catch((err) => {
  console.error("verify-phase4 crashed:", err);
  process.exit(1);
});
