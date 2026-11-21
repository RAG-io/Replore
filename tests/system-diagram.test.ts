import { describe, expect, it } from "vitest";
import {
  buildSystemDiagramMermaid,
  buildSystemDiagramPromptInput,
  coerceEdge,
  SYSTEM_DIAGRAM_PROMPT_LIMITS,
  validateSystemDiagram,
  type EnrichedSystemDiagram,
  type SystemDiagramOutput,
} from "../src/core/analysis/system-diagram";
import { extractImportStatements } from "../scripts/eval/eval-diagram";
import type { RepoIndex } from "../src/core/indexer/index-repo";
import {
  buildLayeredSvg,
  computeLayeredLayout,
} from "../src/core/analysis/layered-layout";
import { computeDependencyLayout } from "../src/core/analysis/dependency-layout";

const treePaths = new Set([
  "README.md",
  "src/ui/App.tsx",
  "src/ui/Button.tsx",
  "src/api/server.ts",
  "src/data/db.ts",
  "src/lib/utils.ts",
]);

const resolvedEdges = [
  { fromPath: "src/ui/App.tsx", toPath: "src/api/server.ts" },
  { fromPath: "src/ui/Button.tsx", toPath: "src/api/server.ts" },
  { fromPath: "src/api/server.ts", toPath: "src/data/db.ts" },
  { fromPath: "src/api/server.ts", toPath: "src/data/db.ts" },
  { fromPath: "src/lib/utils.ts", toPath: "src/api/server.ts" },
  { fromPath: "src/ui/App.tsx", toPath: "src/data/db.ts" },
];

function raw(overrides: Partial<SystemDiagramOutput> = {}): SystemDiagramOutput {
  return {
    title: "Project design",
    summary: "A small UI, API, and data stack.",
    components: [
      { id: "ui", name: "Web UI", role: "Renders pages", kind: "ui", paths: ["src/ui"] },
      { id: "api", name: "API", role: "Serves requests", kind: "api", paths: ["src/api"] },
      { id: "data", name: "Data", role: "Persists state", kind: "data", paths: ["src/data"] },
      { id: "lib", name: "Shared lib", role: "Utilities", kind: "library", paths: ["src/lib"] },
      { id: "db", name: "Postgres", role: "External database", kind: "external", paths: ["postgres"] },
      { id: "ghost", name: "Ghost", role: "Missing path", kind: "service", paths: ["src/missing"] },
      { id: "ui", name: "Duplicate", role: "Duplicate id", kind: "ui", paths: ["src/ui"] },
    ],
    edges: [
      { from: "ui", to: "api", label: "calls", kind: "calls" },
      { from: "api", to: "data", label: "reads", kind: "reads" },
      { from: "data", to: "ui", label: "feeds", kind: "other" },
      { from: "ui", to: "ui", kind: "other" },
      { from: "ui", to: "missing", kind: "other" },
      { from: "api", to: "db", label: "queries", kind: "reads" },
    ],
    groups: [{ name: "Core", componentIds: ["ui", "api", "ghost"] }],
    ...overrides,
  };
}

function enrich(options: { lightMode?: boolean } = {}): EnrichedSystemDiagram {
  return validateSystemDiagram(raw(), {
    treePaths,
    resolvedEdges,
    lightMode: options.lightMode ?? false,
  });
}

describe("validateSystemDiagram", () => {
  it("drops duplicate ids and components without a real tree path", () => {
    const diagram = enrich();
    const ids = diagram.components.map((component) => component.id);
    expect(ids).toEqual(["ui", "api", "data", "lib", "db"]);
    expect(ids).not.toContain("ghost");
    expect(diagram.meta.droppedComponents).toBe(2);
    expect(diagram.components.find((component) => component.id === "db")?.paths).toEqual([
      "postgres",
    ]);
  });

  it("drops self edges and edges that reference unknown components", () => {
    const diagram = enrich();
    expect(diagram.edges).toHaveLength(4);
    expect(diagram.edges.some((edge) => edge.from === edge.to)).toBe(false);
    expect(diagram.edges.some((edge) => edge.to === "missing")).toBe(false);
    expect(diagram.meta.droppedEdges).toBe(2);
  });

  it("marks edges backed by resolved imports as verified with samples", () => {
    const diagram = enrich();
    const uiToApi = diagram.edges.find((edge) => edge.from === "ui" && edge.to === "api");
    expect(uiToApi?.support).toBe("verified");
    expect(uiToApi?.evidenceCount).toBe(2);
    expect(uiToApi?.samples).toHaveLength(2);

    const apiToData = diagram.edges.find((edge) => edge.from === "api" && edge.to === "data");
    expect(apiToData?.support).toBe("verified");
    expect(apiToData?.evidenceCount).toBe(2);
    expect(apiToData?.samples.length).toBeLessThanOrEqual(3);
  });

  it("marks edges without import evidence as inferred and notes reverse imports", () => {
    const diagram = enrich();
    const dataToUi = diagram.edges.find((edge) => edge.from === "data" && edge.to === "ui");
    expect(dataToUi?.support).toBe("inferred");
    expect(dataToUi?.note).toBe("reverse import exists");

    const apiToDb = diagram.edges.find((edge) => edge.from === "api" && edge.to === "db");
    expect(apiToDb?.support).toBe("inferred");
    expect(apiToDb?.evidenceCount).toBe(0);
  });

  it("marks every edge inferred in light mode", () => {
    const diagram = enrich({ lightMode: true });
    expect(diagram.meta.lightMode).toBe(true);
    expect(diagram.meta.verifiedEdges).toBe(0);
    expect(diagram.edges.every((edge) => edge.support === "inferred")).toBe(true);
  });

  it("filters groups to components that survived validation", () => {
    const diagram = enrich();
    expect(diagram.groups).toEqual([{ name: "Core", componentIds: ["ui", "api"] }]);
  });
});

describe("buildSystemDiagramMermaid", () => {
  it("escapes quotes, brackets, pipes, and newlines", () => {
    const diagram: EnrichedSystemDiagram = {
      title: "Design",
      summary: "Summary",
      components: [
        {
          id: "ui-main",
          name: 'A "quoted" [name] | pipe',
          role: "Role",
          kind: "ui",
          paths: ["src/ui"],
        },
        {
          id: "api",
          name: "API\nservice",
          role: "Role",
          kind: "api",
          paths: ["src/api"],
        },
      ],
      edges: [
        {
          from: "ui-main",
          to: "api",
          label: 'calls "now" | later [ok]',
          kind: "calls",
          support: "verified",
          evidenceCount: 2,
          samples: [],
        },
        {
          from: "api",
          to: "ui-main",
          kind: "other",
          support: "inferred",
          evidenceCount: 0,
          samples: [],
        },
      ],
      meta: {
        lightMode: false,
        verifiedEdges: 1,
        inferredEdges: 1,
        droppedPaths: 0,
        droppedComponents: 0,
        droppedEdges: 0,
      },
    };

    const mermaid = buildSystemDiagramMermaid(diagram);
    expect(mermaid.startsWith("graph LR")).toBe(true);
    expect(mermaid).toContain("#quot;");
    expect(mermaid).toContain("#91;");
    expect(mermaid).toContain("#93;");
    expect(mermaid).toContain("#124;");
    expect(mermaid).toContain("-->");
    expect(mermaid).toContain("-.->");
    expect(mermaid).toContain("ui_main");
    expect(mermaid).not.toContain('calls "now"');
    expect(mermaid.split("\n").every((line) => !line.includes("\n"))).toBe(true);
  });
});

describe("buildSystemDiagramPromptInput", () => {
  function oversizedIndex(): RepoIndex {
    const tree = Array.from({ length: 200 }, (_, index) => ({
      path: `pkg${index}/src/file${index}.ts`,
      blobSha: `b${index}`,
      size: 10,
    }));
    const nodes = Array.from({ length: 30 }, (_, index) => ({
      id: `pkg${index}`,
      fileCount: index + 1,
      dominantLanguage: "TypeScript",
      inWeight: 0,
      outWeight: 0,
      topFiles: Array.from({ length: 8 }, (__, fileIndex) => `pkg${index}/src/file${fileIndex}.ts`),
    }));
    const edges = Array.from({ length: 40 }, (_, index) => ({
      from: `pkg${index}`,
      to: `pkg${(index + 1) % 40}`,
      weight: index + 1,
      samples: [],
    }));

    return {
      owner: "acme",
      repo: "huge",
      commitSha: "abcdef123456",
      mode: "full",
      indexVersion: 6,
      tree,
      parsedFiles: [],
      metaFiles: { "README.md": "r".repeat(12_000) },
      languages: { TypeScript: 1_000_000 },
      loc: null,
      totalLines: 0,
      dirCount: 200,
      sourceBytes: 2_000,
      structure: Array.from({ length: 20 }, (_, index) => ({
        directory: `pkg${index}`,
        fileCount: 10,
        moduleCount: 1,
        dominantLanguage: "TypeScript",
      })),
      fileMap: new Map(),
      workspacePackages: {},
      stack: [{ label: "TypeScript" }, { label: "Node.js" }],
      entryPoints: null,
      graph: { depth: 1, mode: "directory", nodes, edges, edgeCount: 40, unresolvedCount: 0 },
      stats: null,
      cpuMs: 1,
      createdAt: Date.now(),
    } as RepoIndex;
  }

  it("trims oversized input to the prompt budget and records what was cut", () => {
    const prompt = buildSystemDiagramPromptInput(oversizedIndex());
    const limits = SYSTEM_DIAGRAM_PROMPT_LIMITS;

    expect(prompt.estimatedTokens).toBeLessThanOrEqual(3_500);
    expect(prompt.chars).toBeLessThanOrEqual(limits.promptChars);
    expect(prompt.stats.readmeChars).toBeLessThanOrEqual(limits.readmeChars);
    expect(prompt.stats.readmeTruncated).toBe(true);
    expect(prompt.stats.structureRows).toBe(limits.structureRows);
    expect(prompt.stats.directoriesIncluded).toBe(limits.directories);
    expect(prompt.stats.directoriesTruncated).toBe(true);
    expect(prompt.stats.graphNodes).toBe(limits.graphNodes);
    expect(prompt.stats.graphEdgesIncluded).toBe(limits.graphEdges);
    expect(prompt.stats.graphEdgesTruncated).toBe(true);
  });

  it("keeps the highest-weight edges and only three files per node", () => {
    const prompt = buildSystemDiagramPromptInput(oversizedIndex());

    expect(prompt.text).toContain("pkg39 -> pkg0 (weight 40)");
    expect(prompt.text).not.toContain("pkg9 -> pkg10 (weight 10)");
    expect(prompt.text).toContain(
      "pkg0 (1 files; TypeScript; top: pkg0/src/file0.ts, pkg0/src/file1.ts, pkg0/src/file2.ts)"
    );
    expect(prompt.text).not.toContain("pkg0/src/file3.ts");
  });
});

describe("computeLayeredLayout", () => {
  it("is deterministic", () => {
    const diagram = enrich();
    const first = computeLayeredLayout(diagram);
    const second = computeLayeredLayout(diagram);
    expect(second).toEqual(first);
  });

  it("ranks a cycle and still draws every edge", () => {
    const diagram = validateSystemDiagram(
      {
        title: "Cycle",
        summary: "Cycle",
        components: [
          { id: "a", name: "A", role: "", kind: "ui", paths: ["src/ui"] },
          { id: "b", name: "B", role: "", kind: "api", paths: ["src/api"] },
          { id: "c", name: "C", role: "", kind: "data", paths: ["src/data"] },
        ],
        edges: [
          { from: "a", to: "b", kind: "calls" },
          { from: "b", to: "c", kind: "calls" },
          { from: "c", to: "a", kind: "calls" },
        ],
      },
      { treePaths, resolvedEdges: [], lightMode: true }
    );

    const layout = computeLayeredLayout(diagram);
    const rankById = new Map(layout.nodes.map((node) => [node.id, node.rank]));
    expect(rankById.get("a")).toBe(0);
    expect(rankById.get("b")).toBe(1);
    expect(rankById.get("c")).toBe(2);
    expect(layout.backEdgeCount).toBe(1);
    expect(layout.edges).toHaveLength(3);
    expect(layout.nodes.every((node) => Number.isFinite(node.x) && Number.isFinite(node.y))).toBe(
      true
    );
  });

  it("places disconnected components in the first rank", () => {
    const diagram = validateSystemDiagram(
      {
        title: "Disconnected",
        summary: "Disconnected",
        components: [
          { id: "a", name: "A", role: "", kind: "api", paths: ["src/api"] },
          { id: "b", name: "B", role: "", kind: "ui", paths: ["src/ui"] },
        ],
        edges: [],
      },
      { treePaths, resolvedEdges: [], lightMode: true }
    );
    const layout = computeLayeredLayout(diagram);
    expect(layout.nodes.map((node) => node.rank)).toEqual([0, 0]);
  });

  it("orders a rank by kind then name", () => {
    const diagram = validateSystemDiagram(
      {
        title: "Order",
        summary: "Order",
        components: [
          { id: "z", name: "Zeta", role: "", kind: "data", paths: ["src/data"] },
          { id: "a", name: "Alpha", role: "", kind: "ui", paths: ["src/ui"] },
          { id: "b", name: "Beta", role: "", kind: "api", paths: ["src/api"] },
        ],
        edges: [],
      },
      { treePaths, resolvedEdges: [], lightMode: true }
    );
    const layout = computeLayeredLayout(diagram);
    expect(layout.ranks[0]).toEqual(["a", "b", "z"]);
  });

  it("draws group boxes around their members", () => {
    const diagram = enrich();
    const layout = computeLayeredLayout(diagram);
    expect(layout.groups).toHaveLength(1);
    const group = layout.groups[0]!;
    const members = layout.nodes.filter((node) =>
      ["ui", "api"].includes(node.id)
    );
    for (const member of members) {
      expect(member.x).toBeGreaterThanOrEqual(group.x);
      expect(member.y).toBeGreaterThanOrEqual(group.y);
      expect(member.x + member.width).toBeLessThanOrEqual(group.x + group.width);
    }
  });

  it("exports SVG with solid and dashed edges", () => {
    const diagram = enrich();
    const svg = buildLayeredSvg(diagram, computeLayeredLayout(diagram));
    expect(svg.startsWith("<svg")).toBe(true);
    expect(svg).toContain("marker-end=\"url(#arrow)\"");
    expect(svg).toContain("stroke-dasharray=\"5 4\"");
    expect(svg).toContain("Web UI");
  });
});

describe("computeDependencyLayout", () => {
  const nodes = [
    { id: "src", fileCount: 40 },
    { id: "src/core", fileCount: 20 },
    { id: "src/ui", fileCount: 12 },
    { id: "docs", fileCount: 4 },
  ];
  const edges = [
    { source: "src/ui", target: "src/core", weight: 3 },
    { source: "src", target: "src/core", weight: 8 },
    { source: "src/core", target: "src", weight: 2 },
  ];

  it("is deterministic", () => {
    const first = computeDependencyLayout(nodes, edges);
    const second = computeDependencyLayout(nodes, edges);
    expect([...second.positions.entries()]).toEqual([...first.positions.entries()]);
    expect([...second.radii.entries()]).toEqual([...first.radii.entries()]);
  });

  it("keeps nodes inside the canvas and free of overlaps", () => {
    const layout = computeDependencyLayout(nodes, edges, { width: 640, height: 400 });
    const entries = [...layout.positions.entries()];
    for (const [id, position] of entries) {
      const radius = layout.radii.get(id)!;
      expect(position.x - radius).toBeGreaterThanOrEqual(0);
      expect(position.y - radius).toBeGreaterThanOrEqual(0);
      expect(position.x + radius).toBeLessThanOrEqual(640);
      expect(position.y + radius).toBeLessThanOrEqual(400);
    }
    for (let i = 0; i < entries.length; i++) {
      for (let j = i + 1; j < entries.length; j++) {
        const [idA, a] = entries[i]!;
        const [idB, b] = entries[j]!;
        const distance = Math.hypot(a.x - b.x, a.y - b.y);
        expect(distance).toBeGreaterThanOrEqual(layout.radii.get(idA)! + layout.radii.get(idB)!);
      }
    }
  });

  it("returns an empty layout for no nodes", () => {
    const layout = computeDependencyLayout([], []);
    expect(layout.positions.size).toBe(0);
    expect(layout.width).toBe(960);
  });
});

describe("coerceEdge and edge aliases", () => {
  it("coerces all from-aliases (source, src, from_id, fromId, start, origin)", () => {
    expect(coerceEdge({ source: "a", to: "b" })).toMatchObject({ from: "a", to: "b" });
    expect(coerceEdge({ src: "a", to: "b" })).toMatchObject({ from: "a", to: "b" });
    expect(coerceEdge({ from_id: "a", to: "b" })).toMatchObject({ from: "a", to: "b" });
    expect(coerceEdge({ fromId: "a", to: "b" })).toMatchObject({ from: "a", to: "b" });
    expect(coerceEdge({ start: "a", to: "b" })).toMatchObject({ from: "a", to: "b" });
    expect(coerceEdge({ origin: "a", to: "b" })).toMatchObject({ from: "a", to: "b" });
  });

  it("coerces all to-aliases (target, dst, to_id, toId, end, destination)", () => {
    expect(coerceEdge({ from: "a", target: "b" })).toMatchObject({ from: "a", to: "b" });
    expect(coerceEdge({ from: "a", dst: "b" })).toMatchObject({ from: "a", to: "b" });
    expect(coerceEdge({ from: "a", to_id: "b" })).toMatchObject({ from: "a", to: "b" });
    expect(coerceEdge({ from: "a", toId: "b" })).toMatchObject({ from: "a", to: "b" });
    expect(coerceEdge({ from: "a", end: "b" })).toMatchObject({ from: "a", to: "b" });
    expect(coerceEdge({ from: "a", destination: "b" })).toMatchObject({ from: "a", to: "b" });
  });

  it("maps component names to component IDs", () => {
    const nameToId = new Map([
      ["web ui", "ui"],
      ["database", "db"],
    ]);
    expect(coerceEdge({ from: "Web UI", to: "Database" }, nameToId)).toMatchObject({
      from: "ui",
      to: "db",
    });
  });

  it("truncates long edge labels to 40 characters", () => {
    const longLabel = "This is a very long label that exceeds forty characters and should be trimmed";
    const result = coerceEdge({ from: "a", to: "b", label: longLabel }) as { label: string };
    expect(result.label.length).toBeLessThanOrEqual(40);
    expect(result.label).toBe(longLabel.slice(0, 40));
  });
});

describe("verified edge downgrade rule", () => {
  it("downgrades verified edge with zero evidence count to inferred", () => {
    const input: SystemDiagramOutput = {
      title: "Test",
      summary: "Test",
      components: [
        { id: "c1", name: "Comp 1", role: "Role 1", kind: "service", paths: ["src/ui"] },
        { id: "c2", name: "Comp 2", role: "Role 2", kind: "service", paths: ["src/api"] },
      ],
      edges: [
        { from: "c2", to: "c1", kind: "calls" },
      ],
    };
    const result = validateSystemDiagram(input, {
      treePaths,
      resolvedEdges: [], // zero resolved edges
      lightMode: false,
    });
    expect(result.edges[0]?.evidenceCount).toBe(0);
    expect(result.edges[0]?.support).toBe("inferred");
  });
});

describe("extractImportStatements import forms", () => {
  it("parses Python 'from . import utils' and 'from . import packages, utils'", () => {
    const content = "from . import packages, utils";
    const res = extractImportStatements(content, "Python");
    expect(res).toHaveLength(1);
    expect(res[0]?.specifiers).toContain(".packages");
    expect(res[0]?.specifiers).toContain(".utils");
  });

  it("parses Python multi-line parenthesized imports", () => {
    const content = [
      "from .models import (",
      "    Response,",
      "    Request,",
      ")",
    ].join("\n");
    const res = extractImportStatements(content, "Python");
    expect(res).toHaveLength(1);
    expect(res[0]?.specifiers).toContain(".models.Response");
    expect(res[0]?.specifiers).toContain(".models.Request");
  });

  it("parses Python 'import pkg.utils'", () => {
    const content = "import pkg.utils";
    const res = extractImportStatements(content, "Python");
    expect(res).toHaveLength(1);
    expect(res[0]?.specifiers).toContain("pkg.utils");
  });

  it("parses JS/TS imports and requires", () => {
    const content = [
      "import { foo } from './foo';",
      "export * from '../bar';",
      "const baz = require('baz');",
    ].join("\n");
    const res = extractImportStatements(content, "TypeScript");
    expect(res).toHaveLength(3);
    expect(res[0]?.specifiers).toEqual(["./foo"]);
    expect(res[1]?.specifiers).toEqual(["../bar"]);
    expect(res[2]?.specifiers).toEqual(["baz"]);
  });
});
