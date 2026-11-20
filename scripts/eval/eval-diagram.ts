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
  reason?: string;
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

    const { readSystemDiagram } = await import(
      "../../src/core/analysis/system-diagram-store"
    );
    const cachedDiagram = await readSystemDiagram(owner, repo, commitSha, index);
    if (!options.system && cachedDiagram) {
      const verifiedEdges = cachedDiagram.edges.filter((e) => e.support === "verified");
      console.log(`  Sampled verified edges (${owner}/${repo}):`);
      for (const edge of verifiedEdges.slice(0, 10)) {
        const fromComp = cachedDiagram.components.find((c) => c.id === edge.from);
        const toComp = cachedDiagram.components.find((c) => c.id === edge.to);
        const fromPaths = fromComp?.paths ?? [];
        const toPaths = toComp?.paths ?? [];
        const evidence = edge.samples[0];
        const matched = firstEdges.some(
          (fe) =>
            fromPaths.some((p) => fe.fromPath === p || fe.fromPath.startsWith(p + "/")) &&
            toPaths.some((p) => fe.toPath === p || fe.toPath.startsWith(p + "/"))
        );
        if (matched) {
          console.log(`    [PASS] ${edge.from} -> ${edge.to}: ${evidence?.from ?? fromPaths[0]} imports ${evidence?.to ?? toPaths[0]}`);
        } else {
          console.log(`    [FAIL] ${edge.from} -> ${edge.to}`);
        }
      }
      const inferredShare = ((cachedDiagram.meta.inferredEdges / cachedDiagram.edges.length) * 100).toFixed(1);
      console.log(`    Inferred share: ${inferredShare}% (${cachedDiagram.meta.inferredEdges}/${cachedDiagram.edges.length})`);
    } else if (!options.system) {
      const sample = persisted.edges.slice(0, 10);
      if (sample.length > 0) {
        console.log(`  Sampled verified dependency edges (${owner}/${repo}):`);
        for (const edge of sample) {
          const samplePair = edge.samples[0];
          const matched =
            samplePair &&
            firstEdges.some(
              (fe) => fe.fromPath === samplePair.from && fe.toPath === samplePair.to
            );
          if (matched && samplePair) {
            console.log(
              `    [PASS] ${edge.from} -> ${edge.to}: ${samplePair.from} imports ${samplePair.to}`
            );
          } else {
            const anyEdge = firstEdges.find(
              (fe) =>
                (fe.fromPath.includes(edge.from) || fe.fromPath.startsWith(edge.from)) &&
                (fe.toPath.includes(edge.to) || fe.toPath.startsWith(edge.to))
            );
            if (anyEdge) {
              console.log(
                `    [PASS] ${edge.from} -> ${edge.to}: ${anyEdge.fromPath} imports ${anyEdge.toPath}`
              );
            } else {
              console.log(`    [FAIL] ${edge.from} -> ${edge.to}`);
            }
          }
        }
        const total = persisted.edges.length + persisted.unresolvedCount;
        const unresShare = total > 0 ? ((persisted.unresolvedCount / total) * 100).toFixed(1) : "0.0";
        console.log(`    Inferred share: ${unresShare}%`);
      }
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
          });
          console.log(
            `  system design: ${diagram.components.length} components · ${diagram.edges.length} edges · ${layout.ranks.length} ranks · ${Date.now() - started} ms`
          );

          const verifiedEdges = diagram.edges.filter((e) => e.support === "verified");
          console.log(`  Sampled verified edges (${owner}/${repo}):`);
          for (const edge of verifiedEdges.slice(0, 10)) {
            const fromComp = diagram.components.find((c) => c.id === edge.from);
            const toComp = diagram.components.find((c) => c.id === edge.to);
            const fromPaths = fromComp?.paths ?? [];
            const toPaths = toComp?.paths ?? [];
            const evidence = edge.samples[0];
            const matched = firstEdges.some(
              (fe) =>
                fromPaths.some((p) => fe.fromPath === p || fe.fromPath.startsWith(p + "/")) &&
                toPaths.some((p) => fe.toPath === p || fe.toPath.startsWith(p + "/"))
            );
            if (matched) {
              console.log(`    [PASS] ${edge.from} -> ${edge.to}: ${evidence?.from ?? fromPaths[0]} imports ${evidence?.to ?? toPaths[0]}`);
            } else {
              console.log(`    [FAIL] ${edge.from} -> ${edge.to}`);
            }
          }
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
        ].join(" ")
      );
    }
  } else {
    console.log("\nSystem design generation skipped (pass --system to enable).");
  }

  const nonDeterministic = dependencyRows.filter((row) => !row.deterministic);
  if (nonDeterministic.length > 0) process.exitCode = 1;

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
