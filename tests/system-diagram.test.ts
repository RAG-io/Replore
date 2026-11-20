import { describe, expect, it } from "vitest";
import {
  buildSystemDiagramMermaid,
  validateSystemDiagram,
  type EnrichedSystemDiagram,
  type SystemDiagramOutput,
} from "../src/core/analysis/system-diagram";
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
