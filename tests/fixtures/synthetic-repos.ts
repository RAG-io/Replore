/**
 * Synthetic test fixtures for indexer and analysis tests:
 * 1. TS monorepo (workspace packages, tsconfig paths, .js -> .ts imports)
 * 2. Python package (absolute + relative imports with levels)
 * 3. Sample README with fenced commands
 */

import { TreeFileEntry } from "../../src/core/github/tree";

export const SYNTHETIC_TS_MONOREPO_META: Record<string, string> = {
  "package.json": JSON.stringify(
    {
      name: "root",
      private: true,
      workspaces: ["packages/*"],
      scripts: {
        dev: "turbo dev",
        build: "turbo build",
        test: "vitest run",
      },
    },
    null,
    2
  ),
  "tsconfig.json": `{
    // TS Config with comments and trailing commas
    "compilerOptions": {
      "baseUrl": ".",
      "paths": {
        "@core/*": ["packages/core/src/*"],
        "@ui/*": ["packages/ui/src/*"],
      },
    },
  }`,
  "packages/core/package.json": JSON.stringify(
    {
      name: "@synthetic/core",
      main: "src/index.ts",
      dependencies: {
        zod: "^3.0.0",
      },
    },
    null,
    2
  ),
  "packages/ui/package.json": JSON.stringify(
    {
      name: "@synthetic/ui",
      main: "src/index.ts",
      dependencies: {
        "@synthetic/core": "*",
        react: "^19.0.0",
      },
    },
    null,
    2
  ),
  "packages/app/package.json": JSON.stringify(
    {
      name: "@synthetic/app",
      main: "src/index.ts",
      dependencies: {
        "@synthetic/core": "*",
        "@synthetic/ui": "*",
      },
    },
    null,
    2
  ),
  "packages/shared/package.json": JSON.stringify(
    {
      name: "shared",
      private: true,
    },
    null,
    2
  ),
  "pnpm-lock.yaml": "lockfile-version: '9.0'",
  "README.md": `# Synthetic Monorepo

## Installation

\`\`\`bash
pnpm install
\`\`\`

## Getting Started

\`\`\`bash
pnpm run dev
\`\`\`

## Build

\`\`\`bash
pnpm run build
\`\`\`
`,
};

export const SYNTHETIC_TS_MONOREPO_TREE: TreeFileEntry[] = [
  { path: "package.json", blobSha: "b_root_pkg", size: 150 },
  { path: "tsconfig.json", blobSha: "b_tsconfig", size: 200 },
  { path: "pnpm-lock.yaml", blobSha: "b_lock", size: 5000 },
  { path: "README.md", blobSha: "b_readme", size: 250 },
  { path: "packages/core/package.json", blobSha: "b_core_pkg", size: 120 },
  { path: "packages/core/src/index.ts", blobSha: "b_core_idx", size: 300 },
  { path: "packages/core/src/utils.ts", blobSha: "b_core_utl", size: 400 },
  { path: "packages/ui/package.json", blobSha: "b_ui_pkg", size: 130 },
  { path: "packages/ui/src/index.ts", blobSha: "b_ui_idx", size: 200 },
  { path: "packages/ui/src/button.tsx", blobSha: "b_ui_btn", size: 500 },
  { path: "packages/app/package.json", blobSha: "b_app_pkg", size: 140 },
  { path: "packages/app/src/index.ts", blobSha: "b_app_idx", size: 350 },
  { path: "packages/shared/package.json", blobSha: "b_shared_pkg", size: 60 },
  { path: "packages/shared/ReactSymbols.js", blobSha: "b_symbols", size: 400 },
];

export const SYNTHETIC_PYTHON_META: Record<string, string> = {
  "pyproject.toml": `[project]
name = "synthetic-py"
version = "0.1.0"
dependencies = [
    "requests>=2.28.0",
    "pydantic>=2.0.0",
]

[project.scripts]
synthetic-cli = "synthetic_py.cli:main"
`,
  "requirements.txt": `requests>=2.28.0
pydantic>=2.0.0
pytest>=7.0.0
`,
  "README.md": `# Synthetic Python Project

## Quick Start

\`\`\`bash
pip install -r requirements.txt
python main.py
\`\`\`
`,
};

export const SYNTHETIC_PYTHON_TREE: TreeFileEntry[] = [
  { path: "pyproject.toml", blobSha: "b_pyproj", size: 200 },
  { path: "requirements.txt", blobSha: "b_reqs", size: 60 },
  { path: "README.md", blobSha: "b_py_readme", size: 150 },
  { path: "main.py", blobSha: "b_main_py", size: 300 },
  { path: "synthetic_py/__init__.py", blobSha: "b_py_init", size: 50 },
  { path: "synthetic_py/core.py", blobSha: "b_py_core", size: 600 },
  { path: "synthetic_py/utils.py", blobSha: "b_py_utl", size: 400 },
  { path: "synthetic_py/sub/__init__.py", blobSha: "b_py_subinit", size: 50 },
  { path: "synthetic_py/sub/worker.py", blobSha: "b_py_worker", size: 800 },
];

