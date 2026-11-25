import { describe, expect, it } from "vitest";
import { computeModuleLayeredLayout } from "../src/core/analysis/dependency-layout";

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

describe("computeModuleLayeredLayout", () => {
  it("is deterministic across runs", () => {
    const first = computeModuleLayeredLayout(nodes, edges);
    const second = computeModuleLayeredLayout(nodes, edges);
    expect([...first.positions.entries()]).toEqual([...second.positions.entries()]);
    expect(first.width).toBe(second.width);
    expect(first.height).toBe(second.height);
  });

  it("breaks cycles by removing DFS back edges", () => {
    const result = computeModuleLayeredLayout(nodes, edges);
    expect(result.backEdgeCount).toBeGreaterThanOrEqual(1);
    expect(result.ranks.flat()).toEqual(expect.arrayContaining(nodes.map((node) => node.id)));
    expect(result.edges).toHaveLength(edges.length);
  });

  it("routes every edge with a cubic path and ordered columns", () => {
    const result = computeModuleLayeredLayout(nodes, edges);
    for (const edge of result.edges) expect(edge.path).toMatch(/^M .+ C .+/);
    const xs = result.ranks.map((rank) =>
      Math.min(...rank.map((id) => result.positions.get(id)!.x))
    );
    for (let index = 1; index < xs.length; index++) {
      expect(xs[index]!).toBeGreaterThan(xs[index - 1]!);
    }
  });
});
