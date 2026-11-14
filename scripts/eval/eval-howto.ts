#!/usr/bin/env tsx
/**
 * scripts/eval/eval-howto.ts — How-to-run command extraction evaluation script.
 * Verifies that 100% of "verbatim" commands extracted by buildHowToRun()
 * are whitespace-normalized substrings of their source files.
 *
 * Runs across 5 synthetic / cached / fixture repositories without burning GitHub rate limits.
 */

import { buildHowToRun, type HowToRunResult } from "../../src/core/analysis/how-to-run";
import { TreeFileEntry } from "../../src/core/github/tree";
import {
  SYNTHETIC_TS_MONOREPO_META,
  SYNTHETIC_TS_MONOREPO_TREE,
  SYNTHETIC_PYTHON_META,
  SYNTHETIC_PYTHON_TREE,
} from "../../tests/fixtures/synthetic-repos";

interface RepoTestCase {
  name: string;
  metaFiles: Record<string, string>;
  tree: TreeFileEntry[];
}

const TEST_REPOS: RepoTestCase[] = [
  {
    name: "synthetic-ts-monorepo",
    metaFiles: SYNTHETIC_TS_MONOREPO_META,
    tree: SYNTHETIC_TS_MONOREPO_TREE,
  },
  {
    name: "synthetic-python",
    metaFiles: SYNTHETIC_PYTHON_META,
    tree: SYNTHETIC_PYTHON_TREE,
  },
  {
    name: "rust-cargo-repo",
    metaFiles: {
      "Cargo.toml": `[package]\nname = "my-rust"\nversion = "0.1.0"\n`,
      "README.md": `# Rust Project\n\n## Getting Started\n\n\`\`\`bash\ncargo build --release\ncargo test\n\`\`\`\n`,
    },
    tree: [
      { path: "Cargo.toml", blobSha: "b1", size: 50 },
      { path: "README.md", blobSha: "b2", size: 100 },
      { path: "src/main.rs", blobSha: "b3", size: 200 },
    ],
  },
  {
    name: "go-project",
    metaFiles: {
      "go.mod": `module github.com/example/mygo\n\ngo 1.22\n`,
      "Makefile": `build:\n\tgo build ./...\n\ntest:\n\tgo test ./...\n`,
      "README.md": `# Go Project\n\n## Installation\n\n\`\`\`bash\ngo install github.com/example/mygo@latest\n\`\`\`\n`,
    },
    tree: [
      { path: "go.mod", blobSha: "b1", size: 40 },
      { path: "Makefile", blobSha: "b2", size: 60 },
      { path: "README.md", blobSha: "b3", size: 100 },
      { path: "main.go", blobSha: "b4", size: 300 },
    ],
  },
  {
    name: "multi-script-node-repo",
    metaFiles: {
      "package.json": JSON.stringify({
        name: "node-app",
        scripts: {
          dev: "next dev",
          build: "next build",
          test: "vitest",
        },
      }),
      "README.md": `# Node App\n\n## Quick Start\n\n\`\`\`shell\nnpm run dev\n\`\`\`\n\n## Setup\n\n\`\`\`bash\nnpm install --legacy-peer-deps\n\`\`\`\n`,
    },
    tree: [
      { path: "package.json", blobSha: "b1", size: 120 },
      { path: "README.md", blobSha: "b2", size: 150 },
      { path: "package-lock.json", blobSha: "b3", size: 2000 },
    ],
  },
];

function normalizeWS(s: string): string {
  return s.replace(/\s+/g, " ").trim();
}

async function main() {
  console.log("=== eval-howto.ts: Evaluating 100% verbatim command substring rule ===");
  let totalVerbatim = 0;
  let totalPassed = 0;
  let totalDerived = 0;
  let totalConventional = 0;

  for (const repo of TEST_REPOS) {
    console.log(`\nEvaluating: ${repo.name}`);
    const result: HowToRunResult = buildHowToRun(repo.metaFiles, repo.tree);

    for (const section of result.sections) {
      for (const item of section.items) {
        if (item.kind === "verbatim") {
          totalVerbatim++;
          const sourceContent = repo.metaFiles[item.source.path];
          if (!sourceContent) {
            console.error(`  FAIL: Source file ${item.source.path} not found in metaFiles!`);
            process.exit(1);
          }
          const isSubstring = normalizeWS(sourceContent).includes(normalizeWS(item.command));
          if (!isSubstring) {
            console.error(`  FAIL: Command "${item.command}" is NOT a substring of ${item.source.path}!`);
            process.exit(1);
          }
          totalPassed++;
          console.log(`  ✓ Verbatim command verified: "${item.command.split("\n")[0]}"`);
        } else if (item.kind === "derived") {
          totalDerived++;
          console.log(`  ⬡ Derived command: "${item.command}" (${item.source.hint})`);
        } else if (item.kind === "conventional") {
          totalConventional++;
          console.log(`  ● Conventional command: "${item.command}" (${item.source.hint})`);
        }
      }
    }
  }

  const passRate = totalVerbatim > 0 ? (totalPassed / totalVerbatim) * 100 : 100;
  console.log(`\n======================================================`);
  console.log(`Summary:`);
  console.log(`  Verbatim commands evaluated : ${totalVerbatim}`);
  console.log(`  Verbatim substring check    : ${totalPassed}/${totalVerbatim} (${passRate.toFixed(1)}%)`);
  console.log(`  Derived commands            : ${totalDerived}`);
  console.log(`  Conventional commands       : ${totalConventional}`);
  console.log(`======================================================`);

  if (passRate !== 100) {
    console.error("FAIL: Verbatim pass rate was less than 100%!");
    process.exit(1);
  }
  console.log("PASS: 100% of verbatim commands are exact substrings of their source files.");
}

main().catch((err) => {
  console.error("Evaluation error:", err);
  process.exit(1);
});

