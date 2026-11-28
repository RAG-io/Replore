#!/usr/bin/env tsx
/**
 * Diagram evaluation across three repositories.
 *
 * Usage:
 *   pnpm tsx scripts/eval/eval-diagram.ts
 *   pnpm tsx scripts/eval/eval-diagram.ts --repos=facebook/react,colinhacks/zod,psf/requests
 *   pnpm tsx scripts/eval/eval-diagram.ts --system
 *
 * Dependency statistics always run: they rebuild the resolved import edges and
 * the directory graph twice to confirm determinism, then print node, edge,
 * unresolved, and top-module numbers. System design generation only runs with
 * --system because it calls the model and stores a shared result per commit.
 */

import fs from "node:fs";
import path from "node:path";
import type { RepoIndex } from "../../src/core/indexer/index-repo";
import type { PersistedGraph } from "../../src/core/analysis/graph-builder";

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

interface EvalOptions {
  repos: string[];
  system: boolean;
  out?: string;
}

function parseArgs(args: string[]): EvalOptions {
  const options: EvalOptions = { repos: DEFAULT_REPOS, system: false };

  for (const arg of args) {
    if (arg === "--system") options.system = true;
    else if (arg.startsWith("--repos=")) {
      options.repos = arg
        .slice("--repos=".length)
        .split(",")
        .map((item) => item.trim())
        .filter(Boolean);
    } else if (arg.startsWith("--out=")) {
      options.out = arg.slice("--out=".length);
    } else if (!arg.startsWith("-")) {
      options.repos = arg.split(",").map((item) => item.trim()).filter(Boolean);
    }
  }

  if (options.repos.length === 0) throw new Error("At least one repository is required");
  return options;
}

function pad(value: string, width: number): string {
  return value.length >= width ? value : value + " ".repeat(width - value.length);
}

function padLeft(value: string, width: number): string {
  return value.length >= width ? value : " ".repeat(width - value.length) + value;
}

interface DependencyRow {
  repo: string;
  mode: string;
  depth: number;
  nodes: number;
  edges: number;
  unresolved: number;
  resolvedEdges: number;
  deterministic: boolean;
  topModules: Array<{ id: string; weight: number }>;
}

interface SystemRow {
  repo: string;
  ok: boolean;
  components: number;
  edges: number;
  verified: number;
  inferred: number;
  ranks: number;
  backEdges: number;
  droppedComponents: number;
  droppedEdges: number;
  mermaidLines: number;
  svgBytes: number;
  maxRankSize: number;
  hiddenLabels: number;
  reason?: string;
}

export function extractImportStatements(
  content: string,
  language: string
): Array<{ line: string; specifiers: string[] }> {
  const results: Array<{ line: string; specifiers: string[] }> = [];
  const lines = content.split(/\r?\n/);

  if (language === "Python") {
    let inParen = false;
    let parenPrefix = "";
    let parenLine = "";

    for (let i = 0; i < lines.length; i++) {
      const trimmed = lines[i]!.trim();
      if (!trimmed || trimmed.startsWith("#")) continue;

      if (inParen) {
        parenLine += " " + trimmed;
        if (trimmed.includes(")")) {
          inParen = false;
          const inside = parenLine.slice(parenLine.indexOf("(") + 1, parenLine.lastIndexOf(")"));
          const names = inside
            .split(",")
            .map((s) => s.trim().split(/\s+as\s+/)[0]!.trim())
            .filter((s) => s && !s.startsWith("#"));

          const specifiers = new Set<string>();
          if (parenPrefix) {
            specifiers.add(parenPrefix);
            for (const name of names) {
              if (parenPrefix === "." || parenPrefix.startsWith(".")) {
                specifiers.add(parenPrefix === "." ? `.${name}` : `${parenPrefix}.${name}`);
              } else {
                specifiers.add(`${parenPrefix}.${name}`);
              }
            }
          } else {
            for (const name of names) specifiers.add(name);
          }
          results.push({ line: parenLine.trim(), specifiers: Array.from(specifiers) });
          parenLine = "";
          parenPrefix = "";
        }
        continue;
      }

      // Check for multi-line parenthesized from ... import (
      const parenFromMatch = trimmed.match(/^from\s+([a-zA-Z0-9_.]+)\s+import\s*\(/);
      if (parenFromMatch && parenFromMatch[1]) {
        inParen = true;
        parenPrefix = parenFromMatch[1];
        parenLine = trimmed;
        if (trimmed.includes(")")) {
          inParen = false;
          const inside = trimmed.slice(trimmed.indexOf("(") + 1, trimmed.lastIndexOf(")"));
          const names = inside
            .split(",")
            .map((s) => s.trim().split(/\s+as\s+/)[0]!.trim())
            .filter(Boolean);
          const specifiers = new Set<string>([parenPrefix]);
          for (const name of names) {
            if (parenPrefix === "." || parenPrefix.startsWith(".")) {
              specifiers.add(parenPrefix === "." ? `.${name}` : `${parenPrefix}.${name}`);
            } else {
              specifiers.add(`${parenPrefix}.${name}`);
            }
          }
          results.push({ line: trimmed, specifiers: Array.from(specifiers) });
          parenLine = "";
          parenPrefix = "";
        }
        continue;
      }

      // Standard from ... import ...
      const fromMatch = trimmed.match(/^from\s+([a-zA-Z0-9_.]+)\s+import\s+([^#]+)/);
      if (fromMatch && fromMatch[1] && fromMatch[2]) {
        const prefix = fromMatch[1];
        const rawNames = fromMatch[2]
          .split(",")
          .map((s) => s.trim().split(/\s+as\s+/)[0]!.trim())
          .filter(Boolean);
        const specifiers = new Set<string>([prefix]);
        for (const name of rawNames) {
          if (prefix === "." || prefix.startsWith(".")) {
            specifiers.add(prefix === "." ? `.${name}` : `${prefix}.${name}`);
          } else {
            specifiers.add(`${prefix}.${name}`);
          }
        }
        results.push({ line: trimmed, specifiers: Array.from(specifiers) });
        continue;
      }

      // import pkg.utils or import a, b
      const impMatch = trimmed.match(/^import\s+([^#]+)/);
      if (impMatch && impMatch[1]) {
        const rawNames = impMatch[1]
          .split(",")
          .map((s) => s.trim().split(/\s+as\s+/)[0]!.trim())
          .filter(Boolean);
        results.push({ line: trimmed, specifiers: rawNames });
        continue;
      }
    }
  } else {
    // JS/TS
    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith("//") || trimmed.startsWith("/*")) continue;
      const jsMatch =
        trimmed.match(/(?:import|export)\s+(?:.*?from\s+)?['"]([^'"]+)['"]/) ||
        trimmed.match(/require\(\s*['"]([^'"]+)['"]\s*\)/);
      if (jsMatch && jsMatch[1]) {
        results.push({ line: trimmed, specifiers: [jsMatch[1]] });
      }
    }
  }

  return results;
}

interface EdgeSampleVerification {
  from: string;
  to: string;
  candidateFromPaths: string[];
  targetPaths: string[];
}

async function verifySampledEdges(
  owner: string,
  repo: string,
  commitSha: string,
  index: RepoIndex,
  samples: EdgeSampleVerification[],
  labelType: "system-design" | "dependency"
): Promise<void> {
  if (samples.length === 0) return;
  console.log(`  Sampled verified ${labelType} edges (${owner}/${repo}):`);

  const { streamRepoTarball } = await import("../../src/core/github/archive");
  const { buildResolverContext, resolveImport } = await import(
    "../../src/core/analysis/import-resolver"
  );
  const { detectLanguageName } = await import("../../src/core/indexer/languages");

  const pathSet = new Set(index.tree.map((e) => e.path));
  const resolverCtx = buildResolverContext(
    pathSet,
    index.workspacePackages ?? {},
    index.metaFiles ?? {}
  );

  const plannedPaths = new Set<string>();
  const edgeFiles = new Map<EdgeSampleVerification, string[]>();

  for (const s of samples) {
    const fromFiles = s.candidateFromPaths.filter((p) => pathSet.has(p)).slice(0, 3);
    edgeFiles.set(s, fromFiles);
    for (const f of fromFiles) {
      plannedPaths.add(f);
    }
  }

  const fileContents = new Map<string, string>();
  if (plannedPaths.size > 0) {
    try {
      await streamRepoTarball(
        owner,
        repo,
        commitSha,
        undefined,
        (file) => {
          fileContents.set(file.path, file.content);
        },
        plannedPaths
      );
    } catch {
      // Fallback/network error handled gracefully
    }
  }

  for (const s of samples) {
    const fromFiles = edgeFiles.get(s) ?? [];
    let matchedLine: string | null = null;

    for (const fromFile of fromFiles) {
      const content = fileContents.get(fromFile);
      if (!content) continue;
      const language = detectLanguageName(fromFile) ?? (fromFile.endsWith(".py") ? "Python" : "TypeScript");
      const statements = extractImportStatements(content, language);

      for (const stmt of statements) {
        for (const specifier of stmt.specifiers) {
          const resolved = resolveImport(fromFile, specifier, language, resolverCtx);
          if (resolved.kind === "internal") {
            const isOther = s.to === "(other)";
            const pkgDirs = Object.values(index.workspacePackages ?? {}).filter(Boolean);
            const hit =
              s.targetPaths.some(
                (tp) => resolved.toPath === tp || resolved.toPath.startsWith(tp + "/")
              ) ||
              (isOther &&
                !pkgDirs.some((dir) => resolved.toPath === dir || resolved.toPath.startsWith(dir + "/")));
            if (hit) {
              matchedLine = stmt.line;
              break;
            }
          }
        }
        if (matchedLine) break;
      }
      if (matchedLine) break;
    }

    if (matchedLine) {
      console.log(`    [PASS] ${s.from} -> ${s.to}: ${matchedLine}`);
    } else {
      console.log(`    [FAIL] ${s.from} -> ${s.to}`);
    }
  }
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
  const { buildGraph } = await import("../../src/core/analysis/graph-builder");
  const { buildResolvedFileEdges } = await import("../../src/core/analysis/system-diagram-store");

  const dependencyRows: DependencyRow[] = [];
  const systemRows: SystemRow[] = [];

  for (const repoInput of options.repos) {
    const { owner, repo } = parseRepoInput(repoInput);
    const label = `${owner}/${repo}`;
    console.log(`\n=== ${label} ===`);

    let index: RepoIndex;
    let commitSha: string;
    try {
      const shaInfo = await getDefaultBranchSha(owner, repo);
      commitSha = shaInfo.sha;
      index = await getOrBuildRepoIndex(owner, repo, commitSha);
    } catch (error) {
      console.error(`  Skipped: ${error instanceof Error ? error.message : String(error)}`);
      continue;
    }

    const parsedFiles = index.parsedFiles ?? [];
    const firstEdges = buildResolvedFileEdges(index);
    const secondEdges = buildResolvedFileEdges(index);
    const firstGraph = buildGraph(
      index.tree,
      parsedFiles,
      firstEdges,
      index.graph ? (index.graph as PersistedGraph).unresolvedCount : 0,
      index.workspacePackages ?? {}
    );
    const secondGraph = buildGraph(
      index.tree,
      parsedFiles,
      secondEdges,
      index.graph ? (index.graph as PersistedGraph).unresolvedCount : 0,
      index.workspacePackages ?? {}
    );
    const deterministic =
      JSON.stringify(firstGraph) === JSON.stringify(secondGraph) &&
      JSON.stringify(firstEdges) === JSON.stringify(secondEdges);

    const persisted = (index.graph as PersistedGraph | null) ?? firstGraph;
    const topModules = [...persisted.edges]
      .sort((a, b) => b.weight - a.weight || (a.from < b.from ? -1 : 1) || (a.to < b.to ? -1 : 1))
      .slice(0, 5)
      .map((edge) => ({ id: `${edge.from} → ${edge.to}`, weight: edge.weight }));

    dependencyRows.push({
      repo: label,
      mode: persisted.mode,
      depth: persisted.depth,
      nodes: persisted.nodes.length,
      edges: persisted.edges.length,
      unresolved: persisted.unresolvedCount,
      resolvedEdges: persisted.totalResolvedEdges ?? firstEdges.length,
      deterministic,
      topModules,
    });

    console.log(
      `  ${persisted.mode} · ${persisted.nodes.length} modules · ${persisted.edges.length} edges · deterministic=${deterministic}`
    );

    const sample = persisted.edges.slice(0, 10);
    if (sample.length > 0) {
      const samples: EdgeSampleVerification[] = sample.map((edge) => {
        const isOtherFrom = edge.from === "(other)";
        const isOtherTo = edge.to === "(other)";
        const fromDir = isOtherFrom ? null : (index.workspacePackages?.[edge.from] ?? edge.from);
        const toDir = isOtherTo ? null : (index.workspacePackages?.[edge.to] ?? edge.to);
        const candidateFiles = [
          ...(edge.samples?.map((s) => s.from) ?? []),
          ...(fromDir
            ? index.tree
                .filter((e) => e.path === fromDir || e.path.startsWith(fromDir + "/"))
                .map((e) => e.path)
            : []),
        ];
        const targetPaths = [
          ...(edge.samples?.map((s) => s.to) ?? []),
          ...(toDir ? [toDir, edge.to] : []),
        ];
        return {
          from: edge.from,
          to: edge.to,
          candidateFromPaths: Array.from(new Set(candidateFiles)),
          targetPaths: Array.from(new Set(targetPaths)),
        };
      });

      await verifySampledEdges(owner, repo, commitSha, index, samples, "dependency");
    }

    const { readSystemDiagram } = await import(
      "../../src/core/analysis/system-diagram-store"
    );
    const { buildSystemDiagramSkeleton } = await import("../../src/core/analysis/system-diagram");
    const skeleton = buildSystemDiagramSkeleton(index);
    const deterministicPairs = new Set(skeleton.edges.map((edge) => `${edge.from}->${edge.to}`));
    const cachedDiagram = await readSystemDiagram(owner, repo, commitSha, index);
    if (!options.system && cachedDiagram) {
      const verifiedEdges = cachedDiagram.edges.filter((e) => e.support === "verified").slice(0, 10);
      const solidCovered = cachedDiagram.edges.filter((edge) => edge.support === "verified").filter((edge) => deterministicPairs.has(`${edge.from}->${edge.to}`)).length;
      const solidTotal = cachedDiagram.edges.filter((edge) => edge.support === "verified").length;
      const coverage = solidTotal > 0 ? ((solidCovered / solidTotal) * 100).toFixed(1) : "100.0";
      console.log(`    Solid-edge coverage: ${coverage}% (${solidCovered}/${solidTotal})`);
      const diagramPairs = new Set(cachedDiagram.edges.map((edge) => `${edge.from}->${edge.to}`));
      const present = [...deterministicPairs].filter((pair) => diagramPairs.has(pair)).length;
      const presentPct = deterministicPairs.size > 0 ? ((present / deterministicPairs.size) * 100).toFixed(1) : "100.0";
      console.log(`    Deterministic edges present in diagram: ${presentPct}% (${present}/${deterministicPairs.size})`);
      const samples: EdgeSampleVerification[] = verifiedEdges.map((edge) => {
        const fromComp = cachedDiagram.components.find((c) => c.id === edge.from);
        const toComp = cachedDiagram.components.find((c) => c.id === edge.to);
        const fromPaths = fromComp?.paths ?? [];
        const toPaths = toComp?.paths ?? [];
        const candidateFiles = [
          ...(edge.samples?.map((s) => s.from) ?? []),
          ...index.tree
            .filter((e) => fromPaths.some((p) => e.path === p || e.path.startsWith(p + "/")))
            .map((e) => e.path),
        ];
        return {
          from: edge.from,
          to: edge.to,
          candidateFromPaths: Array.from(new Set(candidateFiles)),
          targetPaths: toPaths,
        };
      });

      await verifySampledEdges(owner, repo, commitSha, index, samples, "system-design");
      const inferredShare = ((cachedDiagram.meta.inferredEdges / cachedDiagram.edges.length) * 100).toFixed(1);
      console.log(`    Inferred share: ${inferredShare}% (${cachedDiagram.meta.inferredEdges}/${cachedDiagram.edges.length})`);
    }

    if (options.system) {
      const { generateSystemDiagramUncached } = await import(
        "../../src/core/analysis/system-diagram-store"
      );
      const { computeLayeredLayout, buildLayeredSvg } = await import(
        "../../src/core/analysis/layered-layout"
      );
      const { buildSystemDiagramMermaid } = await import("../../src/core/analysis/system-diagram");

      const started = Date.now();
      try {
        const diagram = await generateSystemDiagramUncached({
          owner,
          repo,
          commitSha,
          index,
        });

        if (!diagram) {
          systemRows.push({
            repo: label,
            ok: false,
            components: 0,
            edges: 0,
            verified: 0,
            inferred: 0,
            ranks: 0,
            backEdges: 0,
            droppedComponents: 0,
            droppedEdges: 0,
            mermaidLines: 0,
            svgBytes: 0,
            maxRankSize: 0,
            hiddenLabels: 0,
            reason: "generation returned no usable diagram",
          });
          console.log(`  system design: unavailable (${Date.now() - started} ms)`);
        } else {
          const layout = computeLayeredLayout(diagram);
          const mermaid = buildSystemDiagramMermaid(diagram);
          const svg = buildLayeredSvg(diagram, layout);
          systemRows.push({
            repo: label,
            ok: true,
            components: diagram.components.length,
            edges: diagram.edges.length,
            verified: diagram.meta.verifiedEdges,
            inferred: diagram.meta.inferredEdges,
            ranks: layout.ranks.length,
            backEdges: layout.backEdgeCount,
            droppedComponents: diagram.meta.droppedComponents,
            droppedEdges: diagram.meta.droppedEdges,
            mermaidLines: mermaid.split("\n").length,
            svgBytes: Buffer.byteLength(svg, "utf8"),
            maxRankSize: Math.max(0, ...layout.ranks.map((rank) => rank.length)),
            hiddenLabels: layout.edges.filter((edge) => edge.label && !edge.labelVisible).length,
          });
          console.log(
            `  system design: ${diagram.components.length} components · ${diagram.edges.length} edges · ${layout.ranks.length} ranks · ${Date.now() - started} ms`
          );

          const verifiedEdges = diagram.edges.filter((e) => e.support === "verified").slice(0, 10);
          const samples: EdgeSampleVerification[] = verifiedEdges.map((edge) => {
            const fromComp = diagram.components.find((c) => c.id === edge.from);
            const toComp = diagram.components.find((c) => c.id === edge.to);
            const fromPaths = fromComp?.paths ?? [];
            const toPaths = toComp?.paths ?? [];
            const candidateFiles = [
              ...(edge.samples?.map((s) => s.from) ?? []),
              ...index.tree
                .filter((e) => fromPaths.some((p) => e.path === p || e.path.startsWith(p + "/")))
                .map((e) => e.path),
            ];
            return {
              from: edge.from,
              to: edge.to,
              candidateFromPaths: Array.from(new Set(candidateFiles)),
              targetPaths: toPaths,
            };
          });

          await verifySampledEdges(owner, repo, commitSha, index, samples, "system-design");
          const solidCovered = diagram.edges.filter((edge) => edge.support === "verified").filter((edge) => deterministicPairs.has(`${edge.from}->${edge.to}`)).length;
          const solidTotal = diagram.edges.filter((edge) => edge.support === "verified").length;
          const coverage = solidTotal > 0 ? ((solidCovered / solidTotal) * 100).toFixed(1) : "100.0";
          console.log(`    Solid-edge coverage: ${coverage}% (${solidCovered}/${solidTotal})`);
          const diagramPairs = new Set(diagram.edges.map((edge) => `${edge.from}->${edge.to}`));
          const present = [...deterministicPairs].filter((pair) => diagramPairs.has(pair)).length;
          const presentPct = deterministicPairs.size > 0 ? ((present / deterministicPairs.size) * 100).toFixed(1) : "100.0";
          console.log(`    Deterministic edges present in diagram: ${presentPct}% (${present}/${deterministicPairs.size})`);
          const inferredShare = ((diagram.meta.inferredEdges / diagram.edges.length) * 100).toFixed(1);
          console.log(`    Inferred share: ${inferredShare}% (${diagram.meta.inferredEdges}/${diagram.edges.length})`);
        }
      } catch (error) {
        systemRows.push({
          repo: label,
          ok: false,
          components: 0,
          edges: 0,
          verified: 0,
          inferred: 0,
          ranks: 0,
          backEdges: 0,
          droppedComponents: 0,
          droppedEdges: 0,
          mermaidLines: 0,
          svgBytes: 0,
          maxRankSize: 0,
          hiddenLabels: 0,
          reason: error instanceof Error ? error.message : String(error),
        });
        console.log(`  system design: failed (${Date.now() - started} ms)`);
      }
    }
  }

  console.log("\n=== Dependencies ===");
  const header = [
    pad("Repository", 22),
    pad("Mode", 10),
    padLeft("Depth", 5),
    padLeft("Mods", 5),
    padLeft("Edges", 6),
    padLeft("Resolved", 9),
    padLeft("Unres.", 7),
    pad("Deterministic", 14),
  ].join(" ");
  console.log(header);
  console.log("-".repeat(header.length));

  for (const row of dependencyRows) {
    console.log(
      [
        pad(row.repo, 22),
        pad(row.mode, 10),
        padLeft(String(row.depth), 5),
        padLeft(String(row.nodes), 5),
        padLeft(String(row.edges), 6),
        padLeft(String(row.resolvedEdges), 9),
        padLeft(String(row.unresolved), 7),
        pad(row.deterministic ? "yes" : "NO", 14),
      ].join(" ")
    );
    for (const topEdge of row.topModules) {
      console.log(`    ${padLeft(String(topEdge.weight), 4)}  ${topEdge.id}`);
    }
  }

  if (options.system) {
    console.log("\n=== System design ===");
    const systemHeader = [
      pad("Repository", 22),
      padLeft("Comp", 5),
      padLeft("Edges", 6),
      padLeft("Verif", 6),
      padLeft("Infer", 6),
      padLeft("Ranks", 6),
      padLeft("Back", 5),
      padLeft("Drop", 5),
      padLeft("Mermaid", 8),
      padLeft("SVG", 8),
      padLeft("ColMax", 6),
      padLeft("NoLbl", 6),
    ].join(" ");
    console.log(systemHeader);
    console.log("-".repeat(systemHeader.length));

    for (const row of systemRows) {
      if (!row.ok) {
        console.log(`${pad(row.repo, 22)} unavailable — ${row.reason ?? "unknown"}`);
        continue;
      }
      console.log(
        [
          pad(row.repo, 22),
          padLeft(String(row.components), 5),
          padLeft(String(row.edges), 6),
          padLeft(String(row.verified), 6),
          padLeft(String(row.inferred), 6),
          padLeft(String(row.ranks), 6),
          padLeft(String(row.backEdges), 5),
          padLeft(String(row.droppedComponents + row.droppedEdges), 5),
          padLeft(String(row.mermaidLines), 8),
          padLeft(`${(row.svgBytes / 1024).toFixed(1)}K`, 8),
          padLeft(String(row.maxRankSize), 6),
          padLeft(String(row.hiddenLabels), 6),
        ].join(" ")
      );
    }
  } else {
    console.log("\nSystem design generation skipped (pass --system to enable).");
  }

  const nonDeterministic = dependencyRows.filter((row) => !row.deterministic);
  const oversizedColumns = systemRows.filter((row) => row.ok && row.maxRankSize > 5);
  if (options.system && oversizedColumns.length > 0) {
    console.log(
      `\n${oversizedColumns.length} system diagram(s) have more than 5 cards in a column.`
    );
  }
  if (nonDeterministic.length > 0 || oversizedColumns.length > 0) process.exitCode = 1;

  if (options.out) {
    const outPath = path.resolve(process.cwd(), options.out);
    fs.writeFileSync(
      outPath,
      `${JSON.stringify(
        { generatedAt: new Date().toISOString(), dependencies: dependencyRows, system: systemRows },
        null,
        2
      )}\n`
    );
    console.log(`\nWrote ${outPath}`);
  }
}

main().catch((error: unknown) => {
  console.error("Error:", error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
