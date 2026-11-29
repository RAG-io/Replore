import { describe, expect, it } from "vitest";
import {
  computeDependencyViewport,
  computeModuleLayeredLayout,
  layoutModuleLabels,
  segmentIntersectsBox,
  type RoutedModuleEdge,
} from "../src/core/analysis/dependency-layout";
import tailwindGraph from "./fixtures/graph-tailwindcss.json";
import reactGraph from "./fixtures/graph-react.json";
import zodGraph from "./fixtures/graph-zod.json";
import { isToolingPath } from "../src/core/analysis/tooling-paths";
import { wrapRoleLines, computeLayeredLayout, SYSTEM_MIN_SCALE } from "../src/core/analysis/layered-layout";
import { inferKindHint } from "../src/core/analysis/system-diagram";
import systemReact from "./fixtures/system-react.json";
import systemZod from "./fixtures/system-zod.json";
import systemTailwind from "./fixtures/system-tailwindcss.json";

const nodes = [
  { id: "src/a.ts", fileCount: 10 },
  { id: "src/b.ts", fileCount: 6 },
  { id: "src/c.ts", fileCount: 3 },
  { id: "src/d.ts", fileCount: 1 },
];
const edges = [
  { source: "src/a.ts", target: "src/b.ts", weight: 4 },
  { source: "src/b.ts", target: "src/c.ts", weight: 3 },
  { source: "src/c.ts", target: "src/a.ts", weight: 2 },
  { source: "src/c.ts", target: "src/d.ts", weight: 1 },
];

function expectNoEdgeCrossesNode(
  routed: RoutedModuleEdge[],
  positions: Map<string, { x: number; y: number }>,
  radii: Map<string, number>
) {
  for (const edge of routed) {
    for (let index = 0; index < edge.points.length - 1; index++) {
      const from = edge.points[index]!;
      const to = edge.points[index + 1]!;
      for (const [id, position] of positions) {
        if (id === edge.source || id === edge.target) continue;
        const radius = radii.get(id) ?? 0;
        const box = {
          x: position.x - radius,
          y: position.y - radius,
          width: radius * 2,
          height: radius * 2,
        };
        if (segmentIntersectsBox(from, to, box)) {
          throw new Error(
            `edge ${edge.source} -> ${edge.target} crosses node ${id} between ` +
              `(${from.x},${from.y}) and (${to.x},${to.y})`
          );
        }
      }
    }
  }
}

function expectNoEdgeCrossesLabel(
  routed: RoutedModuleEdge[],
  labels: Array<{ id: string; x: number; y: number; width: number; height: number }>
) {
  for (const edge of routed) {
    for (let index = 0; index < edge.points.length - 1; index++) {
      const from = edge.points[index]!;
      const to = edge.points[index + 1]!;
      for (const label of labels) {
        if (label.id === edge.source || label.id === edge.target) continue;
        if (
          segmentIntersectsBox(from, to, {
            x: label.x,
            y: label.y,
            width: label.width,
            height: label.height,
          })
        ) {
          throw new Error(`edge ${edge.source} -> ${edge.target} crosses label pill ${label.id}`);
        }
      }
    }
  }
}

function graphLabels(graph: typeof reactGraph): Record<string, string> {
  return Object.fromEntries(graph.nodes.map((node) => [node.id, node.id.split("/").pop() ?? node.id]));
}

interface FixtureGraph {
  nodes: Array<{ id: string; fileCount: number }>;
  edges: Array<{ source: string; target: string; weight: number }>;
}

/** Peripheral off removes the tooling/support modules from the fixture. */
function fixtureWithoutPeripheral(graph: FixtureGraph): FixtureGraph {
  const ids = new Set(graph.nodes.filter((node) => !isToolingPath(node.id)).map((node) => node.id));
  return {
    nodes: graph.nodes.filter((node) => ids.has(node.id)),
    edges: graph.edges.filter((edge) => ids.has(edge.source) && ids.has(edge.target)),
  };
}

function expectLabelsAdjacent(
  nodes: FixtureGraph["nodes"],
  positions: Map<string, { x: number; y: number }>,
  radii: Map<string, number>,
  labels: Array<{ id: string; x: number; y: number; width: number; height: number }>
): void {
  for (const label of labels) {
    const position = positions.get(label.id);
    const radius = radii.get(label.id);
    expect(position).toBeDefined();
    expect(radius).toBeGreaterThan(0);
    const gap =
      label.x >= position!.x
        ? label.x - (position!.x + radius!)
        : position!.x - radius! - (label.x + label.width);
    expect(gap).toBeGreaterThanOrEqual(0);
    expect(gap).toBeLessThanOrEqual(12);
    expect(Math.abs(label.y + label.height / 2 - position!.y)).toBeLessThan(1);
  }
  for (let i = 0; i < labels.length; i++) {
    for (let j = i + 1; j < labels.length; j++) {
      const a = labels[i]!;
      const b = labels[j]!;
      const overlaps =
        a.x < b.x + b.width && a.x + a.width > b.x && a.y < b.y + b.height && a.y + a.height > b.y;
      expect(overlaps).toBe(false);
    }
  }
}

describe("computeModuleLayeredLayout", () => {
  it("is deterministic across runs", () => {
    const first = computeModuleLayeredLayout(nodes, edges);
    const second = computeModuleLayeredLayout(nodes, edges);
    expect([...first.positions.entries()]).toEqual([...second.positions.entries()]);
    expect(first.edges.map((edge) => edge.path)).toEqual(second.edges.map((edge) => edge.path));
    expect(first.width).toBe(second.width);
    expect(first.height).toBe(second.height);
  });

  it("breaks cycles by removing DFS back edges", () => {
    const result = computeModuleLayeredLayout(nodes, edges);
    expect(result.backEdgeCount).toBeGreaterThanOrEqual(1);
    expect(result.ranks.flat()).toEqual(expect.arrayContaining(nodes.map((node) => node.id)));
    expect(result.ranks.flat()).toHaveLength(nodes.length);
    expect(result.edges).toHaveLength(edges.length);
  });

  it("routes forward edges as polylines and back edges as short cubic arcs", () => {
    const result = computeModuleLayeredLayout(nodes, edges);
    for (const edge of result.edges) {
      expect(edge.points.length).toBeGreaterThanOrEqual(2);
      if (edge.back) {
        expect(edge.path).toMatch(/^M .+ C /);
        const from = result.positions.get(edge.source)!;
        const to = result.positions.get(edge.target)!;
        const minX = Math.min(from.x, to.x) - 40;
        const maxX = Math.max(from.x, to.x) + 40;
        for (const point of edge.points) {
          expect(point.x).toBeGreaterThanOrEqual(minX);
          expect(point.x).toBeLessThanOrEqual(maxX);
        }
      } else {
        expect(edge.path).toMatch(/^M .+ L /);
        expect(edge.path).not.toMatch(/ C /);
      }
    }
    const xs = result.ranks.map((rank) =>
      Math.min(...rank.map((id) => result.positions.get(id)!.x))
    );
    for (let index = 1; index < xs.length; index++) {
      expect(xs[index]!).toBeGreaterThan(xs[index - 1]!);
    }
  });

  it("never lets an edge segment cross a module it does not connect", () => {
    const result = computeModuleLayeredLayout(nodes, edges);
    expectNoEdgeCrossesNode(result.edges, result.positions, result.radii);
  });

  it("keeps the tailwindcss graph readable without edge/box crossings", () => {
    const result = computeModuleLayeredLayout(tailwindGraph.nodes, tailwindGraph.edges);
    expect(result.edges.length).toBe(tailwindGraph.edges.length);
    expectNoEdgeCrossesNode(result.edges, result.positions, result.radii);
  });

  it("keeps the react graph readable without edge/box crossings", () => {
    const result = computeModuleLayeredLayout(reactGraph.nodes, reactGraph.edges);
    expect(result.edges.length).toBe(reactGraph.edges.length);
    expectNoEdgeCrossesNode(result.edges, result.positions, result.radii);
  });

  it("routes around label pills on the tailwindcss fixture", () => {
    const result = computeModuleLayeredLayout(tailwindGraph.nodes, tailwindGraph.edges, {
      labels: graphLabels(tailwindGraph),
    });
    expect(result.labels.length).toBeLessThanOrEqual(tailwindGraph.nodes.length);
    expectNoEdgeCrossesLabel(result.edges, result.labels);
    expectNoEdgeCrossesNode(result.edges, result.positions, result.radii);
  });

  it("routes around label pills on the react fixture", () => {
    const result = computeModuleLayeredLayout(reactGraph.nodes, reactGraph.edges, {
      labels: graphLabels(reactGraph),
    });
    expect(result.labels.length).toBeLessThanOrEqual(reactGraph.nodes.length);
    expectNoEdgeCrossesLabel(result.edges, result.labels);
    expectNoEdgeCrossesNode(result.edges, result.positions, result.radii);
  });

  it("keeps the react graph deterministic without edge/box crossings", () => {
    const first = computeModuleLayeredLayout(reactGraph.nodes, reactGraph.edges);
    const second = computeModuleLayeredLayout(reactGraph.nodes, reactGraph.edges);
    expect([...first.positions.entries()]).toEqual([...second.positions.entries()]);
    expect(first.edges.map((edge) => edge.path)).toEqual(second.edges.map((edge) => edge.path));
  });
});

describe("label placement and viewport", () => {
  const result = computeModuleLayeredLayout(reactGraph.nodes, reactGraph.edges);
  const labels = layoutModuleLabels(
    reactGraph.nodes.flatMap((node) => {
      const position = result.positions.get(node.id);
      if (!position) return [];
      return [
        {
          id: node.id,
          x: position.x,
          y: position.y,
          radius: result.radii.get(node.id) ?? 10,
          label: node.id,
        },
      ];
    })
  );

  it("does not overlap labels or other node circles", () => {
    for (let i = 0; i < labels.length; i++) {
      for (let j = i + 1; j < labels.length; j++) {
        const a = labels[i]!;
        const b = labels[j]!;
        const overlaps =
          a.x < b.x + b.width && a.x + a.width > b.x && a.y < b.y + b.height && a.y + a.height > b.y;
        expect(overlaps).toBe(false);
      }
      const node = reactGraph.nodes.find((entry) => entry.id === labels[i]!.id)!;
      const position = result.positions.get(node.id)!;
      const radius = result.radii.get(node.id) ?? 10;
      for (const other of reactGraph.nodes) {
        if (other.id === node.id) continue;
        const otherPosition = result.positions.get(other.id)!;
        const otherRadius = result.radii.get(other.id) ?? 10;
        const label = labels[i]!;
        const overlaps =
          label.x < otherPosition.x + otherRadius &&
          label.x + label.width > otherPosition.x - otherRadius &&
          label.y < otherPosition.y + otherRadius &&
          label.y + label.height > otherPosition.y - otherRadius;
        expect(overlaps).toBe(false);
      }
      expect(position).toBeDefined();
      expect(radius).toBeGreaterThan(0);
    }
  });

  it("returns a viewBox that contains every circle and label", () => {
    const bounds = computeDependencyViewport(
      reactGraph.nodes.map((node) => ({
        x: result.positions.get(node.id)!.x,
        y: result.positions.get(node.id)!.y,
        radius: result.radii.get(node.id) ?? 10,
      })),
      labels,
      20
    );
    for (const node of reactGraph.nodes) {
      const position = result.positions.get(node.id)!;
      const radius = result.radii.get(node.id) ?? 10;
      expect(position.x - radius).toBeGreaterThanOrEqual(bounds.minX);
      expect(position.y - radius).toBeGreaterThanOrEqual(bounds.minY);
      expect(position.x + radius).toBeLessThanOrEqual(bounds.minX + bounds.width);
      expect(position.y + radius).toBeLessThanOrEqual(bounds.minY + bounds.height);
    }
    for (const label of labels) {
      expect(label.x).toBeGreaterThanOrEqual(bounds.minX);
      expect(label.y).toBeGreaterThanOrEqual(bounds.minY);
      expect(label.x + label.width).toBeLessThanOrEqual(bounds.minX + bounds.width);
      expect(label.y + label.height).toBeLessThanOrEqual(bounds.minY + bounds.height);
    }
  });
});

describe("adjacent label placement on real graphs", () => {
  const fixtures: Array<{ name: string; graph: FixtureGraph }> = [
    { name: "zod", graph: zodGraph as FixtureGraph },
    { name: "tailwindcss", graph: tailwindGraph as FixtureGraph },
  ];

  for (const { name, graph } of fixtures) {
    for (const peripheral of [false, true]) {
      it(`${name} keeps labels adjacent, non-overlapping and clear of edges (peripheral ${peripheral ? "on" : "off"})`, () => {
        const scoped = peripheral ? graph : fixtureWithoutPeripheral(graph);
        const labels = Object.fromEntries(
          scoped.nodes.map((node) => [node.id, node.id.split("/").pop() ?? node.id])
        );
        const result = computeModuleLayeredLayout(scoped.nodes, scoped.edges, { labels });
        expect(result.labels.length).toBeGreaterThan(0);
        expectLabelsAdjacent(scoped.nodes, result.positions, result.radii, result.labels);
        expectNoEdgeCrossesLabel(result.edges, result.labels);
        expectNoEdgeCrossesNode(result.edges, result.positions, result.radii);
      });
    }
  }
});

describe("system role wrapping and integration kinds", () => {
  it("wraps long roles into two lines without an ellipsis", () => {
    const lines = wrapRoleLines(
      "Parses candidate class lists and compiles them into optimised stylesheet rules",
      24,
      2
    );
    expect(lines.length).toBeLessThanOrEqual(2);
    expect(lines.length).toBeGreaterThan(0);
    for (const line of lines) {
      expect(line.length).toBeLessThanOrEqual(24);
      expect(line).not.toContain("…");
    }
    expect(lines.join(" ")).not.toContain("…");
  });

  it("classifies integration adapters as libraries", () => {
    for (const id of ["vite", "webpack", "turbopack", "browser", "@tailwindcss/postcss"]) {
      expect(inferKindHint(id, [`packages/${id}/src/index.ts`])).toBe("library");
    }
  });

  it("keeps every system card inside the 1440px canvas for react, zod and tailwindcss", () => {
    const maxColumns = Math.max(1, Math.floor(1440 / SYSTEM_MIN_SCALE / 316));
    for (const diagram of [systemReact, systemZod, systemTailwind]) {
      const layout = computeLayeredLayout(diagram as never, { maxColumns });
      for (const node of layout.nodes) {
        expect(node.x).toBeGreaterThanOrEqual(0);
        expect(node.x + node.width).toBeLessThanOrEqual(layout.width);
      }
    }
  });
});

describe("segmentIntersectsBox", () => {
  const box = { x: 0, y: 0, width: 10, height: 10 };

  it("detects segments that pass through a box", () => {
    expect(segmentIntersectsBox({ x: -5, y: 5 }, { x: 15, y: 5 }, box)).toBe(true);
  });

  it("ignores segments that stop at the boundary", () => {
    expect(segmentIntersectsBox({ x: -5, y: 0 }, { x: 0, y: 0 }, box)).toBe(false);
    expect(segmentIntersectsBox({ x: -5, y: -5 }, { x: 0, y: 0 }, box)).toBe(false);
  });

  it("detects an endpoint strictly inside a box", () => {
    expect(segmentIntersectsBox({ x: 5, y: 5 }, { x: 20, y: 20 }, box)).toBe(true);
  });
});
