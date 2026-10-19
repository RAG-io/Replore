import { describe, it, expect } from "vitest";
import { extractDependencies } from "../src/core/analysis/dependencies";
import { evaluateRepoHealth } from "../src/core/analysis/health";
import { buildArchitectureGraph } from "../src/core/analysis/graph";
import { scanOsvAdvisories } from "../src/core/analysis/security";
import { TreeFileEntry } from "../src/core/github/tree";
import { ParsedFileResult } from "../src/core/indexer/parser";

describe("Analysis Core Engine", () => {
  describe("extractDependencies", () => {
    it("extracts npm dependencies from package.json", () => {
      const metaFiles = {
        "package.json": JSON.stringify({
          dependencies: {
            next: "^14.2.0",
            react: "18.2.0",
          },
          devDependencies: {
            typescript: "^5.0.0",
          },
        }),
      };

      const deps = extractDependencies(metaFiles);
      expect(deps).toHaveLength(3);
      expect(deps.find((d) => d.name === "next")).toMatchObject({
        name: "next",
        version: "14.2.0",
        ecosystem: "npm",
        type: "runtime",
      });
      expect(deps.find((d) => d.name === "typescript")).toMatchObject({
        name: "typescript",
        version: "5.0.0",
        ecosystem: "npm",
        type: "dev",
      });
    });

    it("extracts PyPI dependencies from requirements.txt", () => {
      const metaFiles = {
        "requirements.txt": `
# Dependencies
fastapi==0.95.0
uvicorn>=0.20.0
pytest~=7.0
`,
      };

      const deps = extractDependencies(metaFiles);
      expect(deps).toHaveLength(3);
      expect(deps.find((d) => d.name === "fastapi")).toMatchObject({
        name: "fastapi",
        version: "0.95.0",
        ecosystem: "PyPI",
        type: "runtime",
      });
    });

    it("extracts Cargo.toml dependencies", () => {
      const metaFiles = {
        "Cargo.toml": `
[dependencies]
serde = "1.0"
tokio = { version = "1.28", features = ["full"] }

[dev-dependencies]
tempfile = "3.5"
`,
      };

      const deps = extractDependencies(metaFiles);
      expect(deps).toHaveLength(3);
      expect(deps.find((d) => d.name === "serde")).toMatchObject({
        name: "serde",
        version: "1.0",
        ecosystem: "crates.io",
        type: "runtime",
      });
      expect(deps.find((d) => d.name === "tempfile")).toMatchObject({
        name: "tempfile",
        version: "3.5",
        ecosystem: "crates.io",
        type: "dev",
      });
    });
  });

  describe("evaluateRepoHealth", () => {
    it("evaluates a complete repository with high health score", () => {
      const metaFiles = {
        "README.md": "# Project Title",
        "CONTRIBUTING.md": "Please follow PR guidelines",
        "LICENSE": "MIT License",
        "SECURITY.md": "Report security issues here",
      };
      const tree: TreeFileEntry[] = [
        { path: ".github/workflows/ci.yml", blobSha: "1", size: 100 },
        { path: "README.md", blobSha: "2", size: 100 },
      ];

      const health = evaluateRepoHealth(metaFiles, tree, "MIT");
      expect(health.healthScore).toBe(100);
      expect(health.hasReadme).toBe(true);
      expect(health.hasContributing).toBe(true);
      expect(health.hasLicense).toBe(true);
      expect(health.hasSecurity).toBe(true);
      expect(health.hasCi).toBe(true);
      expect(health.licenseName).toBe("MIT");
    });

    it("evaluates minimal repository without guidelines", () => {
      const metaFiles = {
        "README.md": "Minimal",
      };
      const tree: TreeFileEntry[] = [
        { path: "README.md", blobSha: "1", size: 100 },
      ];

      const health = evaluateRepoHealth(metaFiles, tree, null);
      expect(health.healthScore).toBe(30); // only README (30)
      expect(health.hasContributing).toBe(false);
      expect(health.hasLicense).toBe(false);
    });
  });

  describe("buildArchitectureGraph", () => {
    it("constructs topology nodes and directional edges from AST imports", () => {
      const tree: TreeFileEntry[] = [
        { path: "src/components/Header.tsx", blobSha: "1", size: 100 },
        { path: "src/core/client.ts", blobSha: "2", size: 100 },
      ];

      const parsedFiles: ParsedFileResult[] = [
        {
          path: "src/components/Header.tsx",
          language: "tsx",
          lineCount: 40,
          imports: ["@/core/client"],
          symbols: [{ name: "Header", kind: "function", startLine: 1, endLine: 40 }],
        },
        {
          path: "src/core/client.ts",
          language: "typescript",
          lineCount: 80,
          imports: [],
          symbols: [{ name: "createClient", kind: "function", startLine: 1, endLine: 80 }],
        },
      ];

      const graph = buildArchitectureGraph(tree, parsedFiles, 800, 460);
      expect(graph.nodes.length).toBeGreaterThanOrEqual(2);
      expect(graph.edges).toHaveLength(1);
      expect(graph.edges[0]).toMatchObject({
        source: "src/components",
        target: "src/core",
        weight: 1,
      });

      // Verify coordinate assignment for SVG canvas
      for (const node of graph.nodes) {
        expect(typeof node.x).toBe("number");
        expect(typeof node.y).toBe("number");
        expect(node.x).toBeGreaterThan(0);
        expect(node.y).toBeGreaterThan(0);
      }
    });
  });

  describe("scanOsvAdvisories", () => {
    it("handles empty dependencies cleanly without error", async () => {
      const res = await scanOsvAdvisories([]);
      expect(res.status).toBe("clean");
      expect(res.scannedCount).toBe(0);
      expect(res.vulnerabilities).toHaveLength(0);
    });
  });
});
