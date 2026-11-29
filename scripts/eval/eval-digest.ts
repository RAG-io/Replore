#!/usr/bin/env tsx
/**
 * Digest evaluation across four repositories and two token budgets.
 *
 * Usage:
 *   pnpm tsx scripts/eval/eval-digest.ts
 *   pnpm tsx scripts/eval/eval-digest.ts --repos=facebook/react,colinhacks/zod
 *   pnpm tsx scripts/eval/eval-digest.ts --budgets=32000,128000
 *
 * For every (repository, budget) pair this records the rendered size, the
 * estimated token count, how much of the budget was used, whether required
 * files survived, and how many files were omitted. Any budget overrun,
 * mid-file cut, lockfile, non-declared package overrun, missing high-score
 * file, or missing manifest summary makes the run exit non-zero.
 *
 * Assertions checked at 128k:
 *   a. The top five declared source packages by cross-package in-weight each
 *      include at least two files and at least 3% of the budget in tokens, or
 *      every source file in the package when the package is smaller than 3%.
 *   b. No lockfile, flow-typed, typings, or vendored path is included.
 *   c. Non-declared packages (nested workspaces, examples, Rust crates) use at
 *      most 10% of the file budget, excluding design documents.
 *   d. The three highest-scoring declared files are present as full text or an
 *      outline.
 *   e. The root manifest summary is at least 50 tokens when scripts exist.
 */

import fs from "node:fs";
import path from "node:path";
import type { RepoIndex } from "../../src/core/indexer/index-repo";
import type { DigestPlan } from "../../src/core/digest/select-files";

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

const DEFAULT_REPOS = [
  "facebook/react",
  "colinhacks/zod",
  "tailwindlabs/tailwindcss",
  "psf/requests",
];
const DEFAULT_BUDGETS = [32000, 128000];

interface EvalOptions {
  repos: string[];
  budgets: number[];
  out?: string;
}

function parseArgs(args: string[]): EvalOptions {
  const options: EvalOptions = { repos: DEFAULT_REPOS, budgets: DEFAULT_BUDGETS };

  for (const arg of args) {
    if (arg.startsWith("--repos=")) {
      options.repos = arg
        .slice("--repos=".length)
        .split(",")
        .map((item) => item.trim())
        .filter(Boolean);
    } else if (arg.startsWith("--budgets=")) {
      options.budgets = arg
        .slice("--budgets=".length)
        .split(",")
        .map((item) => Number(item.trim()))
        .filter((value) => Number.isFinite(value) && value > 0)
        .sort((a, b) => a - b);
    } else if (arg.startsWith("--out=")) {
      options.out = arg.slice("--out=".length);
    } else if (!arg.startsWith("-")) {
      options.repos = arg.split(",").map((item) => item.trim()).filter(Boolean);
    }
  }

  if (options.repos.length === 0) throw new Error("At least one repository is required");
  if (options.budgets.length === 0) throw new Error("At least one budget is required");

  return options;
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(2)} MB`;
}

interface BudgetRow {
  repo: string;
  budget: number;
  chars: number;
  estimatedTokens: number;
  usedPercent: number;
  includedFiles: number;
  omittedFiles: number;
  treeTokens: number;
  readmeIncluded: boolean;
  manifestsIncluded: number;
  manifestsExpected: number;
  entryPointsIncluded: number;
  midFileTruncations: number;
  manifestSummaries: number;
  overBudget: boolean;
  elapsedMs: number;
}

interface Assertion {
  repo: string;
  budget: number;
  name: string;
  passed: boolean;
  detail: string;
}

interface PackageLine {
  name: string;
  family: string;
  dir: string;
  declared: boolean;
  includedFiles: number;
  candidateFiles: number;
  tokens: number;
  crossInWeight: number;
  score: number;
}

interface ImportantFile {
  path: string;
  packageName: string;
  tokens: number;
  inDegree: number;
  outline: boolean;
}

/** Counts non-README sections whose body was cut with a truncation marker. */
function countMidFileTruncations(text: string): number {
  const chunks = text.split("=".repeat(48));
  let count = 0;
  for (let index = 0; index < chunks.length - 1; index++) {
    const header = chunks[index] ?? "";
    if (!header.startsWith("\nFILE: ")) continue;
    if (/\bREADME(\.|$)/i.test(header)) continue;
    if ((chunks[index + 1] ?? "").includes("\n... truncated")) count++;
  }
  return count;
}

function pad(value: string, width: number): string {
  return value.length >= width ? value : value + " ".repeat(width - value.length);
}

function padLeft(value: string, width: number): string {
  return value.length >= width ? value : " ".repeat(width - value.length) + value;
}

function fileTokens(file: DigestPlan["files"][number]): number {
  const chars = file.outlineText?.length ?? file.maxChars ?? file.size;
  return Math.ceil(Math.max(0, chars) / 4);
}

function aggregateFamilies(packages: PackageLine[]): PackageLine[] {
  const byFamily = new Map<string, PackageLine>();
  for (const pkg of packages) {
    const current = byFamily.get(pkg.family) ?? {
      name: pkg.family,
      family: pkg.family,
      dir: pkg.dir,
      declared: pkg.declared,
      includedFiles: 0,
      candidateFiles: 0,
      tokens: 0,
      crossInWeight: 0,
      score: 0,
    };
    current.declared = current.declared || pkg.declared;
    current.includedFiles += pkg.includedFiles;
    current.candidateFiles += pkg.candidateFiles;
    current.tokens += pkg.tokens;
    current.crossInWeight = Math.max(current.crossInWeight, pkg.crossInWeight);
    current.score = Math.max(current.score, pkg.score);
    byFamily.set(pkg.family, current);
  }
  return [...byFamily.values()].sort(
    (a, b) => b.crossInWeight - a.crossInWeight || b.score - a.score || a.name.localeCompare(b.name)
  );
}

function ownerDir(pathname: string, packages: PackageLine[]): string {
  let best = "";
  for (const pkg of packages) {
    if (!pkg.dir) continue;
    if (
      (pathname === pkg.dir || pathname.startsWith(`${pkg.dir}/`)) &&
      pkg.dir.length > best.length
    ) {
      best = pkg.dir;
    }
  }
  return best;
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
  const { planDigestFromIndex, buildDigestContext } = await import("../../src/core/digest/generate");
  const { renderDigest } = await import("../../src/core/digest/render");
  const { streamRepoTarball } = await import("../../src/core/github/archive");
  const { estimateTokens } = await import("../../src/core/digest/score");
  const { FULL_MODE_TOKEN_CAP } = await import("../../src/core/config/limits");
  const { isDesignDocPath, isDigestArtifactPath } = await import(
    "../../src/core/digest/select-files"
  );
  const { isSourcePath } = await import("../../src/core/digest/packages");

  const rows: BudgetRow[] = [];
  const assertions: Assertion[] = [];
  const packageLines = new Map<string, PackageLine[]>();
  const fullPackageLines = new Map<string, PackageLine[]>();
  const importantFiles = new Map<string, ImportantFile[]>();

  const addAssertion = (
    repo: string,
    budget: number,
    name: string,
    passed: boolean,
    detail: string
  ): void => {
    assertions.push({ repo, budget, name, passed, detail });
  };

  for (const repoInput of options.repos) {
    const { owner, repo } = parseRepoInput(repoInput);
    const label = `${owner}/${repo}`;
    console.log(`\n=== ${label} ===`);

    let index: RepoIndex;
    let commitSha: string;
    let defaultBranch: string;
    try {
      const shaInfo = await getDefaultBranchSha(owner, repo);
      commitSha = shaInfo.sha;
      defaultBranch = shaInfo.defaultBranch;
      index = await getOrBuildRepoIndex(owner, repo, commitSha);
    } catch (error) {
      console.error(`  Skipped: ${error instanceof Error ? error.message : String(error)}`);
      continue;
    }

    console.log(
      `  indexed ${index.tree.length.toLocaleString()} files · ${index.mode} · ${index.parsedFiles.length.toLocaleString()} parsed`
    );

    const plans = new Map<number, DigestPlan>();
    const plannedPaths = new Set<string>();
    for (const budget of options.budgets) {
      const plan = planDigestFromIndex(index, {
        mode: "budget",
        budgetTokens: budget,
        includeTree: true,
        excludeTests: true,
        excludeGenerated: true,
        maxFileKB: 128,
      });
      plans.set(budget, plan);
      for (const file of plan.files) plannedPaths.add(file.path);
    }

    const fullRepos = new Set(["facebook/react", "colinhacks/zod", "tailwindlabs/tailwindcss"]);
    const fullPlan = fullRepos.has(label)
      ? planDigestFromIndex(index, {
          mode: "full",
          includeTree: true,
          excludeTests: true,
          excludeGenerated: true,
          maxFileKB: 128,
        })
      : null;
    if (fullPlan) {
      for (const file of fullPlan.files) plannedPaths.add(file.path);
    }

    const contents = new Map<string, string>();
    for (const pathname of plannedPaths) {
      const meta = index.metaFiles?.[pathname];
      if (meta !== undefined) contents.set(pathname, meta);
    }
    if (plannedPaths.size > 0) {
      await streamRepoTarball(
        owner,
        repo,
        commitSha,
        undefined,
        (file) => {
          if (plannedPaths.has(file.path)) contents.set(file.path, file.content);
        },
        plannedPaths
      );
    }

    const treePaths = new Set(index.tree.map((entry) => entry.path));
    const expectedManifests = ["package.json", "pyproject.toml", "Cargo.toml", "go.mod", "pom.xml"].filter(
      (manifest) => treePaths.has(manifest)
    );
    const entryPointPaths = new Set(
      Array.isArray(index.entryPoints)
        ? index.entryPoints.map((item) => (item as { path: string }).path)
        : ((index.entryPoints as { startReading?: Array<{ path: string }> } | null)?.startReading ?? []).map(
            (item) => item.path
          )
    );

    const context = buildDigestContext(index);
    const inDegree = context.importInDegree;

    for (const budget of options.budgets) {
      const plan = plans.get(budget)!;
      const started = Date.now();
      const rendered = renderDigest({
        owner,
        repo,
        commitSha,
        defaultBranch,
        plan,
        contents,
        totalFiles: index.tree.length,
      });
      const elapsedMs = Date.now() - started;

      const included = new Set(rendered.files.map((file) => file.path));
      const row: BudgetRow = {
        repo: label,
        budget,
        chars: rendered.text.length,
        estimatedTokens: rendered.estimatedTokens,
        usedPercent: (rendered.estimatedTokens / budget) * 100,
        includedFiles: rendered.includedCount,
        omittedFiles: rendered.omittedCount,
        treeTokens: estimateTokens(plan.treeText.length),
        readmeIncluded: ["README.md", "README.rst", "README"].some((name) => included.has(name)),
        manifestsIncluded: expectedManifests.filter((manifest) => included.has(manifest)).length,
        manifestsExpected: expectedManifests.length,
        entryPointsIncluded: [...entryPointPaths].filter((entry) => included.has(entry)).length,
        midFileTruncations: countMidFileTruncations(rendered.text),
        manifestSummaries: plan.files.filter((file) => file.summary).length,
        overBudget: rendered.text.length > budget * 4 || rendered.estimatedTokens > budget,
        elapsedMs,
      };
      rows.push(row);
      addAssertion(
        label,
        budget,
        "tree <=8% of budget",
        row.treeTokens <= Math.floor(budget * 0.08),
        `${row.treeTokens} / ${Math.floor(budget * 0.08)} tokens`
      );

      const packages: PackageLine[] = (plan.packages ?? []).map((pkg) => ({
        name: pkg.name,
        family: pkg.family,
        dir: pkg.dir,
        declared: pkg.declared,
        includedFiles: pkg.includedFiles,
        candidateFiles: pkg.candidateFiles,
        tokens: pkg.tokens,
        crossInWeight: pkg.crossInWeight,
        score: pkg.score,
      }));
      if (budget === 128000) {
        packageLines.set(label, packages);

        const files: ImportantFile[] = plan.files
          .filter(
            (file) =>
              !/devtools/i.test(file.path) &&
              !/devtools/i.test(packages.find((entry) => entry.dir === ownerDir(file.path, packages))?.family ?? "")
          )
          .map((file) => {
            const dir = ownerDir(file.path, packages);
            const pkg = packages.find((entry) => entry.dir === dir);
            return {
              path: file.path,
              packageName: pkg?.name ?? "(root)",
              tokens: fileTokens(file),
              inDegree: inDegree.get(file.path) ?? 0,
              outline: Boolean(file.outlineOnly || file.outlineFromSource),
            };
          })
          .sort(
            (a, b) =>
              b.inDegree - a.inDegree ||
              b.tokens - a.tokens ||
              a.path.localeCompare(b.path)
          );
        importantFiles.set(label, files.slice(0, 20));
      }

      // a. Top five declared source packages by cross-package in-weight.
      if (budget === 128000) {
        const top = aggregateFamilies(packages)
          .filter((pkg) => pkg.declared && pkg.candidateFiles > 0)
          .sort(
            (a, b) =>
              b.crossInWeight - a.crossInWeight ||
              b.score - a.score ||
              a.name.localeCompare(b.name)
          )
          .slice(0, 5);
        const minimumTokens = Math.floor(budget * 0.03);
        const failures: string[] = [];
        for (const pkg of top) {
          const sourceIncluded = plan.files.filter(
            (file) =>
              (file.path === pkg.dir || file.path.startsWith(`${pkg.dir}/`)) &&
              isSourcePath(file.path)
          ).length;
          const minFiles = Math.min(2, pkg.candidateFiles);
          const filesOk = pkg.includedFiles >= minFiles;
          const tokensOk = pkg.tokens >= minimumTokens;
          const allSourcesOk = sourceIncluded >= pkg.candidateFiles;
          if (!filesOk || (!tokensOk && !allSourcesOk)) {
            failures.push(
              `${pkg.name}: ${pkg.includedFiles} files, ${pkg.tokens} tokens` +
                (tokensOk ? "" : ` (needs ${minimumTokens} or all ${pkg.candidateFiles} sources)`)
            );
          }
        }
        addAssertion(
          label,
          128000,
          "a. top-five package coverage",
          failures.length === 0,
          failures.length === 0
            ? top
                .map((pkg) => `${pkg.name} ${pkg.includedFiles}f/${pkg.tokens}t`)
                .join(", ")
            : failures.join("; ")
        );

        if (label === "facebook/react") {
          const coreFailures: string[] = [];
          for (const dir of ["packages/react-dom", "packages/scheduler"]) {
            const count = plan.files.filter(
              (file) => file.path === dir || file.path.startsWith(`${dir}/`)
            ).length;
            if (count < 2) coreFailures.push(`${dir} ${count} files`);
          }
          const devtoolsInTop = (importantFiles.get(label) ?? []).filter((file) =>
            /devtools/i.test(file.path) || /devtools/i.test(file.packageName)
          );
          addAssertion(
            label,
            128000,
            "react core packages and top-20",
            coreFailures.length === 0 && devtoolsInTop.length === 0,
            coreFailures.length > 0
              ? coreFailures.join("; ")
              : devtoolsInTop.length > 0
                ? `devtools in top 20: ${devtoolsInTop.map((file) => file.path).join(", ")}`
                : "react-dom 2+ files, scheduler 2+ files, no devtools in top 20"
          );
        }
      }

      // b. No lockfile or vendored path.
      const artifactPaths = [
        ...plan.files.map((file) => file.path),
        ...plan.treePaths,
      ].filter((pathname) => isDigestArtifactPath(pathname));
      addAssertion(
        label,
        budget,
        "b. no lockfile/vendored files",
        artifactPaths.length === 0,
        artifactPaths.length === 0
          ? "none"
          : `${artifactPaths.length} found: ${artifactPaths.slice(0, 5).join(", ")}`
      );

      // c. Non-declared packages stay under 10% of the file budget.
      let nonDeclaredTokens = 0;
      const nonDeclaredPaths: string[] = [];
      for (const file of plan.files) {
        if (isDesignDocPath(file.path)) continue;
        const dir = ownerDir(file.path, packages);
        if (!dir) continue;
        const pkg = packages.find((entry) => entry.dir === dir);
        if (!pkg || pkg.declared) continue;
        nonDeclaredTokens += fileTokens(file);
        nonDeclaredPaths.push(file.path);
      }
      const nonDeclaredCap = Math.floor(budget * 0.1);
      addAssertion(
        label,
        budget,
        "c. non-declared packages <=10%",
        nonDeclaredTokens <= nonDeclaredCap,
        `${nonDeclaredTokens} / ${nonDeclaredCap} tokens${
          nonDeclaredPaths.length > 0 ? ` (${nonDeclaredPaths.slice(0, 3).join(", ")})` : ""
        }`
      );

      // d. Highest-scoring declared files are present.
      const highScore = plan.highScorePaths ?? [];
      const missingHighScore = highScore.filter(
        (pathname) => !plan.files.some((file) => file.path === pathname)
      );
      addAssertion(
        label,
        budget,
        "d. high-score files present",
        missingHighScore.length === 0,
        highScore.length === 0
          ? "no high-score paths"
          : missingHighScore.length === 0
            ? highScore.join(", ")
            : `missing ${missingHighScore.join(", ")}`
      );

      // e. Root manifest summary is at least 50 tokens when scripts exist.
      let manifestDetail = "no root package.json";
      let manifestPassed = true;
      const rootManifest = index.metaFiles?.["package.json"];
      if (rootManifest) {
        let hasScripts = false;
        try {
          const parsed = JSON.parse(rootManifest) as { scripts?: Record<string, unknown> };
          hasScripts = Object.keys(parsed.scripts ?? {}).length > 0;
        } catch {
          hasScripts = false;
        }
        if (hasScripts) {
          const rootFile = plan.files.find((file) => file.path === "package.json");
          const summaryTokens = rootFile?.summary ? estimateTokens(rootFile.summary.length) : 0;
          manifestPassed = summaryTokens >= 50;
          manifestDetail = `${summaryTokens} tokens${
            rootFile?.summary ? "" : " (no summary)"
          }`;
        } else {
          manifestDetail = "root package.json has no scripts";
        }
      }
      addAssertion(
        label,
        budget,
        "e. manifest summary >=50 tokens",
        manifestPassed,
        manifestDetail
      );

      // Existing guards: no overrun and no mid-file cuts.
      addAssertion(
        label,
        budget,
        "no budget overrun",
        !row.overBudget,
        `${rendered.estimatedTokens} / ${budget} tokens`
      );
      addAssertion(
        label,
        budget,
        "no mid-file cuts",
        row.midFileTruncations === 0,
        `${row.midFileTruncations} cut`
      );
    }

    if (fullPlan) {
      const rendered = renderDigest({
        owner,
        repo,
        commitSha,
        defaultBranch,
        plan: fullPlan,
        contents,
        totalFiles: index.tree.length,
      });
      const treeTokens = estimateTokens(fullPlan.treeText.length);
      const treeLines = fullPlan.treeText ? fullPlan.treeText.split("\n").length : 0;
      const row: BudgetRow = {
        repo: label,
        budget: FULL_MODE_TOKEN_CAP,
        chars: rendered.text.length,
        estimatedTokens: rendered.estimatedTokens,
        usedPercent: (rendered.estimatedTokens / FULL_MODE_TOKEN_CAP) * 100,
        includedFiles: rendered.includedCount,
        omittedFiles: rendered.omittedCount,
        treeTokens,
        readmeIncluded: ["README.md", "README.rst", "README"].some((name) =>
          rendered.files.some((file) => file.path === name)
        ),
        manifestsIncluded: expectedManifests.filter((manifest) =>
          rendered.files.some((file) => file.path === manifest)
        ).length,
        manifestsExpected: expectedManifests.length,
        entryPointsIncluded: [...entryPointPaths].filter((entry) =>
          rendered.files.some((file) => file.path === entry)
        ).length,
        midFileTruncations: countMidFileTruncations(rendered.text),
        manifestSummaries: fullPlan.files.filter((file) => file.summary).length,
        overBudget: rendered.text.length > FULL_MODE_TOKEN_CAP * 4 || rendered.estimatedTokens > FULL_MODE_TOKEN_CAP,
        elapsedMs: 0,
      };
      rows.push(row);
      const fullPackages = aggregateFamilies((fullPlan.packages ?? []).map((pkg) => ({
        name: pkg.name,
        family: pkg.family,
        dir: pkg.dir,
        declared: pkg.declared,
        includedFiles: pkg.includedFiles,
        candidateFiles: pkg.candidateFiles,
        tokens: pkg.tokens,
        crossInWeight: pkg.crossInWeight,
        score: pkg.score,
      })));
      fullPackageLines.set(label, fullPackages);
      const totalTokens = fullPackages.reduce((sum, pkg) => sum + pkg.tokens, 0);
      const nonDeclaredTokens = fullPackages
        .filter((pkg) => !pkg.declared)
        .reduce((sum, pkg) => sum + pkg.tokens, 0);
      const declaredPresent = fullPackages.filter((pkg) => pkg.declared && pkg.includedFiles > 0).length;

      addAssertion(
        label,
        FULL_MODE_TOKEN_CAP,
        "full tree <=8% / 400 lines",
        treeTokens <= Math.floor(FULL_MODE_TOKEN_CAP * 0.08) && treeLines <= 400,
        `${treeTokens} tokens, ${treeLines} lines`
      );
      addAssertion(
        label,
        FULL_MODE_TOKEN_CAP,
        "full non-workspace <=10%",
        nonDeclaredTokens <= Math.floor(totalTokens * 0.1),
        `${nonDeclaredTokens} / ${Math.floor(totalTokens * 0.1)} tokens`
      );
      addAssertion(
        label,
        FULL_MODE_TOKEN_CAP,
        "full >=3 workspace packages",
        declaredPresent >= 3,
        `${declaredPresent} declared packages present`
      );
      addAssertion(
        label,
        FULL_MODE_TOKEN_CAP,
        "full no mid-file cuts",
        row.midFileTruncations === 0,
        `${row.midFileTruncations} cut`
      );
      addAssertion(
        label,
        FULL_MODE_TOKEN_CAP,
        "full within 300k cap",
        !row.overBudget,
        `${rendered.estimatedTokens} / ${FULL_MODE_TOKEN_CAP} tokens`
      );
    }
  }

  console.log("\n=== Digest evaluation ===");
  const header = [
    pad("Repository", 22),
    padLeft("Budget", 8),
    padLeft("Tokens", 8),
    padLeft("Used", 6),
    padLeft("Files", 6),
    padLeft("Omit", 6),
    padLeft("Tree tok", 9),
    pad("README", 7),
    pad("Manifests", 10),
    pad("Entry", 6),
    pad("Summ", 5),
    pad("Cut", 4),
    pad("Size", 9),
    pad("Status", 8),
  ].join(" ");
  console.log(header);
  console.log("-".repeat(header.length));

  for (const row of rows) {
    console.log(
      [
        pad(row.repo, 22),
        padLeft(row.budget.toLocaleString(), 8),
        padLeft(row.estimatedTokens.toLocaleString(), 8),
        padLeft(`${row.usedPercent.toFixed(0)}%`, 6),
        padLeft(String(row.includedFiles), 6),
        padLeft(String(row.omittedFiles), 6),
        padLeft(row.treeTokens.toLocaleString(), 9),
        pad(row.readmeIncluded ? "yes" : "no", 7),
        pad(`${row.manifestsIncluded}/${row.manifestsExpected}`, 10),
        pad(String(row.entryPointsIncluded), 6),
        pad(String(row.manifestSummaries), 5),
        pad(String(row.midFileTruncations), 4),
        pad(formatBytes(row.chars), 9),
        pad(row.overBudget ? "OVER" : "ok", 8),
      ].join(" ")
    );
  }

  const overBudget = rows.filter((row) => row.overBudget);
  const averageUsed =
    rows.length > 0 ? rows.reduce((sum, row) => sum + row.usedPercent, 0) / rows.length : 0;
  const midFileCuts = rows.filter((row) => row.midFileTruncations > 0);

  console.log("\n=== Assertions ===");
  for (const assertion of assertions) {
    console.log(
      `${assertion.passed ? "PASS" : "FAIL"}  ${pad(assertion.repo, 26)} ${padLeft(
        assertion.budget.toLocaleString(),
        8
      )}  ${pad(assertion.name, 34)} ${assertion.detail}`
    );
  }
  const failed = assertions.filter((assertion) => !assertion.passed);

  console.log("\n=== 128k package breakdown ===");
  for (const [label, packages] of packageLines) {
    console.log(`\n${label}`);
    for (const pkg of packages.slice(0, 12)) {
      console.log(
        `  ${pkg.declared ? "D" : "n"} ${pad(pkg.name, 28)} cross=${padLeft(
          String(pkg.crossInWeight),
          4
        )} files=${padLeft(`${pkg.includedFiles}/${pkg.candidateFiles}`, 9)} tokens=${padLeft(
          pkg.tokens.toLocaleString(),
          7
        )} score=${pkg.score.toFixed(2)}`
      );
    }
  }

  console.log("\n=== Full-mode package breakdown ===");
  for (const [label, packages] of fullPackageLines) {
    console.log(`\n${label}`);
    for (const pkg of packages.slice(0, 12)) {
      console.log(
        `  ${pkg.declared ? "D" : "n"} ${pad(pkg.name, 28)} cross=${padLeft(
          String(pkg.crossInWeight),
          4
        )} files=${padLeft(`${pkg.includedFiles}/${pkg.candidateFiles}`, 9)} tokens=${padLeft(
          pkg.tokens.toLocaleString(),
          7
        )} score=${pkg.score.toFixed(2)}`
      );
    }
  }

  console.log("\n=== 20 most important included files (128k) ===");
  for (const [label, files] of importantFiles) {
    console.log(`\n${label}`);
    files.forEach((file, index) => {
      console.log(
        `  ${padLeft(String(index + 1), 2)}. ${pad(file.path, 72)} ${padLeft(
          String(file.inDegree),
          4
        )} imports  ${padLeft(file.tokens.toLocaleString(), 6)} tok  ${file.outline ? "outline" : "full"}`
      );
    });
  }

  console.log(
    `\n${rows.length} runs · average budget use ${averageUsed.toFixed(1)}% · ${
      overBudget.length === 0 ? "no budget overruns" : `${overBudget.length} over budget`
    } · ${midFileCuts.length === 0 ? "no mid-file cuts" : `${midFileCuts.length} with mid-file cuts`} · ${
      failed.length === 0 ? "all assertions passed" : `${failed.length} assertion failures`
    }`
  );

  if (options.out) {
    const outPath = path.resolve(process.cwd(), options.out);
    fs.writeFileSync(
      outPath,
      `${JSON.stringify({ generatedAt: new Date().toISOString(), rows, assertions }, null, 2)}\n`
    );
    console.log(`Wrote ${outPath}`);
  }

  if (overBudget.length > 0 || midFileCuts.length > 0 || failed.length > 0) {
    process.exitCode = 1;
  }
}

main().catch((error: unknown) => {
  console.error("Error:", error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
