#!/usr/bin/env tsx
/**
 * scripts/verify-indexer.ts — Repository indexer verification script.
 * Usage: pnpm tsx scripts/verify-indexer.ts <owner/repo> [--json]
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
    console.error("Usage: pnpm tsx scripts/verify-indexer.ts <owner/repo> [--json]");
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
      console.log(`  GITHUB_SERVER_PAT=<pat> pnpm tsx scripts/verify-indexer.ts ${owner}/${repo}`);
      console.log("==================================================================");
    }
    process.exit(0);
  }

  const { getDefaultBranchSha } = await import("../src/core/github/repo");
  const { getOrBuildRepoIndex, INDEX_VERSION } = await import("../src/core/indexer/index-repo");
  const { isTestPath } = await import("../src/core/indexer/filters");
  const { isTestPackageName } = await import("../src/core/analysis/graph-builder");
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

    const reconcilerToShared = edges.find((e) => e.from === "react-reconciler" && e.to === "shared");
    const reconcilerWeight = reconcilerToShared?.weight ?? 0;
    record(
      "React: react-reconciler -> shared weight >= 40",
      reconcilerWeight >= 40,
      `weight = ${reconcilerWeight} (minimum: 40)`
    );

    const domSrcFiles = index.parsedFiles.filter((f) => f.path.startsWith("packages/react-dom/src/"));
    const domSrcImportingShared = domSrcFiles.filter((f) =>
      f.imports.some((imp) => imp.startsWith("shared/") || imp === "shared")
    );
    const measuredDomCount = domSrcImportingShared.length;
    const requiredDomThreshold = Math.floor(measuredDomCount * 0.8);
    const domToShared = edges.find((e) => e.from === "react-dom" && e.to === "shared");
    const domWeight = domToShared?.weight ?? 0;
    record(
      `React: react-dom -> shared weight >= 80% of measured files (>= ${requiredDomThreshold})`,
      domWeight >= requiredDomThreshold,
      `weight = ${domWeight} (measured ${measuredDomCount} files in packages/react-dom/src importing shared/*, threshold = ${requiredDomThreshold})`
    );

    const testPkgNodes = nodes.filter((n) => isTestPackageName(n.id));
    record(
      "React: test-only packages excluded from graph nodes",
      testPkgNodes.length === 0,
      testPkgNodes.length === 0
        ? "0 test-only packages in graph nodes"
        : `found test package nodes: ${testPkgNodes.map((n) => n.id).join(", ")}`
    );

    // Edge weights count distinct (fromPath, toPath) file pairs. For an edge
    // aggregated across packages that is the same as distinct importing files.
    const { buildResolverContext, resolveImport } = await import("../src/core/analysis/import-resolver");
    const workspaceDirs = Object.entries(index.workspacePackages || {}).sort(
      (a, b) => b[1].length - a[1].length
    );
    const nodeForPath = (filePath: string): string => {
      for (const [name, dir] of workspaceDirs) {
        if (filePath === dir || filePath.startsWith(dir + "/")) return name;
      }
      return "(other)";
    };
    const resolverPathSet = new Set(index.tree.map((e) => e.path));
    const resolverCtx = buildResolverContext(
      resolverPathSet,
      index.workspacePackages || {},
      index.metaFiles || {}
    );
    const devtoolsImporters = new Set<string>();
    for (const file of index.parsedFiles) {
      if (isTestPath(file.path) || nodeForPath(file.path) !== "react-devtools-shared") continue;
      for (const rawImport of file.imports) {
        const resolved = resolveImport(file.path, rawImport, file.language, resolverCtx);
        if (
          resolved.kind === "internal" &&
          resolved.toPath &&
          nodeForPath(resolved.toPath) === "react"
        ) {
          devtoolsImporters.add(file.path);
          break;
        }
      }
    }
    const devtoolsToReact = edges.find(
      (e) => e.from === "react-devtools-shared" && e.to === "react"
    );
    const devtoolsWeight = devtoolsToReact?.weight ?? 0;
    record(
      "React: react-devtools-shared -> react weight equals distinct importing files",
      devtoolsWeight === devtoolsImporters.size,
      `weight = ${devtoolsWeight}, distinct importing files = ${devtoolsImporters.size}`
    );
  }

  // Build-output imports are intentionally unresolved: ./cjs/*.production.js
  // does not exist in the source tree.
  const productionBundleUnresolved = index.parsedFiles.reduce((count, file) => {
    return (
      count +
      file.imports.filter((spec) => {
        return /^\.\/cjs\/.*\.production\.js$/.test(spec);
      }).length
    );
  }, 0);

  const allPassed = checks.every((c) => c.passed);

  const sortedEdges = [...edges].sort((a, b) => b.weight - a.weight);
  const totalResolvedEdges = (graphObj as { totalResolvedEdges?: number }).totalResolvedEdges ?? 0;
  const unresolvedCount = (graphObj as { unresolvedCount?: number }).unresolvedCount ?? 0;
  const unresolvedPrefixes = (graphObj as { unresolvedPrefixes?: Record<string, number> }).unresolvedPrefixes ?? {};
  const pythonRelativeStats = (graphObj as { pythonRelativeStats?: { resolved: number; unresolved: number } }).pythonRelativeStats;
  const treeSizeMap = new Map(index.tree.map((e) => [e.path, e.size || 0]));
  const parsedSourceBytes = index.parsedFiles.reduce((acc, f) => acc + (treeSizeMap.get(f.path) || 0), 0);
  const sourceMB = (parsedSourceBytes / (1024 * 1024)).toFixed(2);
  const top15Prefixes = Object.entries(unresolvedPrefixes).slice(0, 15);

  if (isJson) {
    console.log(
      JSON.stringify(
        {
          owner,
          repo,
          commitSha,
          status: allPassed ? "PASS" : "FAIL",
          checks,
          ingestionMetrics: {
            parseTruncated,
            eligibleFiles,
            parsedFiles: parsedFilesCount,
            sourceMB: Number(sourceMB),
          },
          skipReasons: statsObj.skipReasons,
          graphSummary: {
            mode: graphObj.mode,
            nodeCount: nodes.length,
            edgeCount: edges.length,
            totalResolvedEdges,
            unresolvedCount,
            productionBundleUnresolved,
            pythonRelativeStats,
            top15UnresolvedPrefixes: top15Prefixes,
            nodes: nodes.map((n) => n.id),
            top15Edges: sortedEdges.slice(0, 15),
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

    console.log("\nParse & Ingestion Metrics:");
    console.log("------------------------------------------------------------------");
    console.log(`  parseTruncated : ${parseTruncated}`);
    console.log(`  eligibleFiles  : ${eligibleFiles}`);
    console.log(`  parsedFiles    : ${parsedFilesCount}`);
    console.log(`  source MB read : ${sourceMB} MB`);

    console.log("\nArchitecture Graph & Resolution:");
    console.log("------------------------------------------------------------------");
    console.log(`  Graph mode                : ${graphObj.mode ?? "directory"}`);
    console.log(`  Nodes count               : ${nodes.length}`);
    console.log(`  Cross-node edges          : ${edges.length}`);
    console.log(`  Total resolved file edges : ${totalResolvedEdges}`);
    console.log(`  Unresolved imports count  : ${unresolvedCount}`);
    if (productionBundleUnresolved > 0) {
      console.log(
        `  Build-output imports      : ${productionBundleUnresolved} (./cjs/*.production.js left unresolved by design)`
      );
    }

    if (pythonRelativeStats || index.parsedFiles.some((f) => f.language === "Python")) {
      const relResolved = pythonRelativeStats?.resolved ?? 0;
      const relUnresolved = pythonRelativeStats?.unresolved ?? 0;
      console.log(`  Python relative imports   : ${relResolved} resolved, ${relUnresolved} unresolved`);
    }

    if (top15Prefixes.length > 0) {
      console.log(`\nTop 15 Unresolved Specifier Prefixes:`);
      console.log("------------------------------------------------------------------");
      for (const [prefix, count] of top15Prefixes) {
        console.log(`  ${prefix.padEnd(30)}: ${count}`);
      }
    }

    // Top unresolved relative specifiers
    const { buildResolverContext, resolveImport } = await import("../src/core/analysis/import-resolver");
    const pathSet = new Set(index.tree.map((e) => e.path));
    const resolverCtx = buildResolverContext(pathSet, index.workspacePackages, index.metaFiles);
    const relMap = new Map<string, { spec: string; fromFile: string; count: number }>();
    for (const file of index.parsedFiles) {
      if (isTestPath(file.path)) continue;
      for (const rawImp of file.imports) {
        const spec = typeof rawImp === "string" ? rawImp.trim() : (rawImp as { spec: string }).spec.trim();
        if (!spec.startsWith(".")) continue;
        const res = resolveImport(file.path, { spec }, file.language, resolverCtx);
        if (res.kind === "unresolved") {
          const existing = relMap.get(spec) ?? { spec, fromFile: file.path, count: 0 };
          existing.count++;
          relMap.set(spec, existing);
        }
      }
    }
    const top20UnresolvedRel = [...relMap.values()].sort((a, b) => b.count - a.count).slice(0, 20);
    if (top20UnresolvedRel.length > 0) {
      console.log("\nTop 20 Unresolved Relative Specifiers:");
      console.log("------------------------------------------------------------------");
      for (const item of top20UnresolvedRel) {
        console.log(`  ${item.count.toString().padStart(3)}x  ${item.spec.padEnd(35)} (sample: ${item.fromFile})`);
      }
    }

    console.log(`\nTop 15 Cross-Node Edges (sorted by weight DESC):`);
    console.log("------------------------------------------------------------------");
    if (sortedEdges.length > 0) {
      for (const e of sortedEdges.slice(0, 15)) {
        console.log(`  ${e.from} ──(${e.weight})──> ${e.to}`);
        for (const s of (e.samples || []).slice(0, 2)) {
          console.log(`    • ${s.from} -> ${s.to}`);
        }
      }
    } else {
      console.log("  0 cross-node edges (empty-state graph)");
    }

    if (isReact) {
      const reconcilerFiles = index.parsedFiles.filter((f) => f.path.startsWith("packages/react-reconciler/src/"));
      const reconcilerImportingShared = reconcilerFiles.filter((f) =>
        f.imports.some((imp) => imp.startsWith("shared/") || imp === "shared")
      );
      const domFiles = index.parsedFiles.filter((f) => f.path.startsWith("packages/react-dom/src/"));
      const domSrcImporting = domFiles.filter((f) =>
        f.imports.some((imp) => imp.startsWith("shared/") || imp === "shared")
      );

      console.log("\nReact Evidence Grep:");
      console.log("------------------------------------------------------------------");
      console.log(`  Grep count: packages/react-reconciler/src importing shared/* -> ${reconcilerImportingShared.length} / ${reconcilerFiles.length} files`);
      console.log(`  Grep count: packages/react-dom/src importing shared/*        -> ${domSrcImporting.length} / ${domFiles.length} files`);
    }

    console.log("==================================================================");
    console.log(allPassed ? "OVERALL: PASS" : "OVERALL: FAIL");
    console.log("==================================================================");
  }

  process.exit(allPassed ? 0 : 1);
}

main().catch((err) => {
  console.error("verify-indexer crashed:", err);
  process.exit(1);
});
