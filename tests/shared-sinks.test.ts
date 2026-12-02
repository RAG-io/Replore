import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { findSharedSinks, primarySharedSink } from "../src/core/analysis/shared-sinks";

interface GraphFixture {
  nodes: Array<{ id: string }>;
  edges: Array<{ source: string; target: string }>;
}

interface SystemFixture {
  components: Array<{ id: string }>;
  edges: Array<{ from: string; to: string }>;
}

function load<T>(name: string): T {
  const file = path.join(process.cwd(), "tests", "fixtures", name);
  return JSON.parse(fs.readFileSync(file, "utf8")) as T;
}

describe("shared sink detection", () => {
  it("collapses react's shared module but leaves a 58% node alone", () => {
    const graph = load<GraphFixture>("graph-react.json");
    const sinks = findSharedSinks(
      graph.nodes.map((node) => node.id),
      graph.edges
    );
    expect(sinks.has("shared")).toBe(true);
    expect(sinks.get("shared")?.importedBy).toBe(28);
    expect(sinks.has("react")).toBe(false);
    expect(primarySharedSink(sinks)?.id).toBe("shared");
  });

  it("finds no sink in the tailwindcss module graph (below 60%)", () => {
    const graph = load<GraphFixture>("graph-tailwindcss.json");
    const sinks = findSharedSinks(
      graph.nodes.map((node) => node.id),
      graph.edges
    );
    expect([...sinks.keys()]).toEqual([]);
  });

  it("collapses react's shared component in the system view", () => {
    const system = load<SystemFixture>("system-react.json");
    const sinks = findSharedSinks(
      system.components.map((component) => component.id),
      system.edges.map((edge) => ({ source: edge.from, target: edge.to }))
    );
    expect(sinks.has("shared")).toBe(true);
  });

  it("collapses the tailwindcss node component in the system view", () => {
    const system = load<SystemFixture>("system-tailwindcss.json");
    const sinks = findSharedSinks(
      system.components.map((component) => component.id),
      system.edges.map((edge) => ({ source: edge.from, target: edge.to }))
    );
    expect(sinks.has("@tailwindcss/node")).toBe(true);
    expect(primarySharedSink(sinks)?.id).toBe("@tailwindcss/node");
  });

  it("keeps incoming edges only behind the explicit toggle", () => {
    const graph = load<GraphFixture>("graph-react.json");
    const sinks = findSharedSinks(graph.nodes.map((node) => node.id), graph.edges);
    const collapsed = graph.edges.filter((edge) => !sinks.has(edge.target));
    const expanded = graph.edges;
    expect(collapsed.length).toBeLessThan(expanded.length);
    expect(collapsed.some((edge) => edge.target === "shared")).toBe(false);
    expect(expanded.some((edge) => edge.target === "shared")).toBe(true);
  });
});
