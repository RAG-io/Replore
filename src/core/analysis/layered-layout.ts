import type {
  EnrichedSystemComponent,
  EnrichedSystemDiagram,
  EnrichedSystemEdge,
} from "./system-diagram";

/**
 * Deterministic layered layout for the system design.
 *
 * Ranking uses a DFS over the component graph; edges that point back into the
 * active DFS stack are excluded from ranking but still drawn. Ranks are the
 * longest path in the resulting DAG, and nodes inside a rank are ordered by
 * kind then name so repeated runs produce identical coordinates.
 */

export const COMPONENT_KIND_ORDER = [
  "ui",
  "api",
  "service",
  "data",
  "infra",
  "tooling",
  "library",
  "cli",
  "external",
  "other",
] as const;

export interface LayeredLayoutOptions {
  nodeWidth?: number;
  nodeHeight?: number;
  horizontalGap?: number;
  verticalGap?: number;
  padding?: number;
  direction?: "LR" | "TB";
}

export interface PositionedNode {
  id: string;
  name: string;
  role: string;
  kind: string;
  x: number;
  y: number;
  width: number;
  height: number;
  rank: number;
  order: number;
}

export interface PositionedEdge {
  from: string;
  to: string;
  support: "verified" | "inferred";
  label?: string;
  kind: string;
  path: string;
  labelX: number;
  labelY: number;
  /** Cubic control points, reused by callers that need to re-route labels. */
  controls: [number, number, number, number];
}

export interface GroupBox {
  name: string;
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface LayeredLayout {
  width: number;
  height: number;
  nodes: PositionedNode[];
  edges: PositionedEdge[];
  groups: GroupBox[];
  ranks: string[][];
  backEdgeCount: number;
}

/** Surface-token colours; language colour never drives node fills. */
export const KIND_FILL: Record<string, string> = {
  ui: "#3178c6",
  api: "#22a06b",
  service: "#ff6a3d",
  data: "#c08a2e",
  infra: "#87837a",
  tooling: "#6b675f",
  library: "#7d5bb8",
  cli: "#c25a9a",
  external: "#b5543f",
  other: "#5d6470",
};

export function kindFill(kind: string): string {
  return (KIND_FILL[kind] ?? KIND_FILL.other) as string;
}

function compareText(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

function kindRank(kind: string): number {
  const index = COMPONENT_KIND_ORDER.indexOf(kind as (typeof COMPONENT_KIND_ORDER)[number]);
  return index === -1 ? COMPONENT_KIND_ORDER.length : index;
}

function compareComponents(a: EnrichedSystemComponent, b: EnrichedSystemComponent): number {
  return (
    kindRank(a.kind) - kindRank(b.kind) ||
    compareText(a.name, b.name) ||
    compareText(a.id, b.id)
  );
}

function edgeKey(from: string, to: string): string {
  return `${from}\u0000${to}`;
}

interface RankResult {
  ranks: Map<string, number>;
  backEdges: Set<string>;
  topological: string[];
}

function computeRanks(
  components: EnrichedSystemComponent[],
  edges: EnrichedSystemEdge[]
): RankResult {
  const byId = new Map(components.map((component) => [component.id, component]));
  const sorted = [...components].sort(compareComponents);
  const adjacency = new Map<string, string[]>();

  for (const component of sorted) {
    adjacency.set(component.id, []);
  }
  for (const edge of edges) {
    if (!byId.has(edge.from) || !byId.has(edge.to) || edge.from === edge.to) continue;
    adjacency.get(edge.from)!.push(edge.to);
  }
  for (const targets of adjacency.values()) {
    targets.sort((a, b) => {
      const left = byId.get(a)!;
      const right = byId.get(b)!;
      return compareComponents(left, right);
    });
  }

  const state = new Map<string, 0 | 1 | 2>();
  const backEdges = new Set<string>();
  const postOrder: string[] = [];

  function visit(id: string): void {
    state.set(id, 1);
    for (const target of adjacency.get(id) ?? []) {
      const current = state.get(target) ?? 0;
      if (current === 1) {
        backEdges.add(edgeKey(id, target));
      } else if (current === 0) {
        visit(target);
      }
    }
    state.set(id, 2);
    postOrder.push(id);
  }

  for (const component of sorted) {
    if ((state.get(component.id) ?? 0) === 0) visit(component.id);
  }

  const topological = [...postOrder].reverse();
  const ranks = new Map<string, number>();
  for (const id of topological) ranks.set(id, 0);

  for (const id of topological) {
    const rank = ranks.get(id) ?? 0;
    for (const target of adjacency.get(id) ?? []) {
      if (backEdges.has(edgeKey(id, target))) continue;
      if ((ranks.get(target) ?? 0) < rank + 1) ranks.set(target, rank + 1);
    }
  }

  return { ranks, backEdges, topological };
}

interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

function sampleCurve(
  sx: number,
  sy: number,
  c1x: number,
  c1y: number,
  c2x: number,
  c2y: number,
  tx: number,
  ty: number
): Array<{ x: number; y: number }> {
  const points: Array<{ x: number; y: number }> = [];
  for (let step = 1; step < 12; step++) {
    const t = step / 12;
    const u = 1 - t;
    points.push({
      x: u * u * u * sx + 3 * u * u * t * c1x + 3 * u * t * t * c2x + t * t * t * tx,
      y: u * u * u * sy + 3 * u * u * t * c1y + 3 * u * t * t * c2y + t * t * t * ty,
    });
  }
  return points;
}

function hitsBoxes(points: Array<{ x: number; y: number }>, boxes: Box[]): boolean {
  return boxes.some((box) =>
    points.some(
      (point) =>
        point.x >= box.x &&
        point.x <= box.x + box.width &&
        point.y >= box.y &&
        point.y <= box.y + box.height
    )
  );
}

function edgePath(
  from: PositionedNode,
  to: PositionedNode,
  direction: "LR" | "TB",
  isBackEdge: boolean,
  obstacles: Box[]
): { path: string; controls: [number, number, number, number] } {
  const multipliers = [1, 1.35, 0.7, 1.7, 0.45, 2, -0.6];
  let result: { path: string; controls: [number, number, number, number] } | null = null;
  for (const multiplier of multipliers) {
    let sx: number;
    let sy: number;
    let tx: number;
    let ty: number;
    let c1x: number;
    let c1y: number;
    let c2x: number;
    let c2y: number;
    if (direction === "LR") {
      sx = from.x + from.width;
      sy = from.y + from.height / 2;
      tx = to.x;
      ty = to.y + to.height / 2;
      const span = Math.max(40, Math.abs(tx - sx));
      const bow =
        (isBackEdge ? -Math.min(140, 40 + span * 0.5) : Math.min(120, 32 + span * 0.35)) *
        multiplier;
      c1x = sx + bow;
      c1y = sy;
      c2x = tx - bow;
      c2y = ty;
    } else {
      sx = from.x + from.width / 2;
      sy = from.y + from.height;
      tx = to.x + to.width / 2;
      ty = to.y;
      const span = Math.max(40, Math.abs(ty - sy));
      const bow =
        (isBackEdge ? -Math.min(140, 40 + span * 0.5) : Math.min(120, 32 + span * 0.35)) *
        multiplier;
      c1x = sx;
      c1y = sy + bow;
      c2x = tx;
      c2y = ty - bow;
    }
    const path = `M ${round(sx)} ${round(sy)} C ${round(c1x)} ${round(c1y)}, ${round(c2x)} ${round(c2y)}, ${round(tx)} ${round(ty)}`;
    result = { path, controls: [c1x, c1y, c2x, c2y] };
    const points = sampleCurve(sx, sy, c1x, c1y, c2x, c2y, tx, ty);
    if (!hitsBoxes(points, obstacles)) return result;
  }
  return result!;
}

function round(value: number): number {
  return Math.round(value * 100) / 100;
}

/**
 * Fits the content bounds plus padding. Callers get a tight viewBox so the
 * whole design fills the available pane instead of a fixed 960x560 canvas.
 */
export function fitBounds(
  nodes: Array<{ x: number; y: number; width: number; height: number }>,
  padding = 40
): { x: number; y: number; width: number; height: number } {
  if (nodes.length === 0) {
    return { x: 0, y: 0, width: padding * 2, height: padding * 2 };
  }
  const minX = Math.min(...nodes.map((node) => node.x));
  const minY = Math.min(...nodes.map((node) => node.y));
  const maxX = Math.max(...nodes.map((node) => node.x + node.width));
  const maxY = Math.max(...nodes.map((node) => node.y + node.height));
  return {
    x: round(minX - padding),
    y: round(minY - padding),
    width: Math.ceil(maxX - minX + padding * 2),
    height: Math.ceil(maxY - minY + padding * 2),
  };
}

export function computeLayeredLayout(
  diagram: EnrichedSystemDiagram,
  options: LayeredLayoutOptions = {}
): LayeredLayout {
  const nodeWidth = options.nodeWidth ?? 200;
  const nodeHeight = options.nodeHeight ?? 76;
  const horizontalGap = options.horizontalGap ?? 96;
  const verticalGap = options.verticalGap ?? 26;
  const padding = options.padding ?? 40;
  const direction = options.direction ?? "LR";

  const components = [...diagram.components].sort(compareComponents);
  if (components.length === 0) {
    return {
      width: padding * 2,
      height: padding * 2,
      nodes: [],
      edges: [],
      groups: [],
      ranks: [],
      backEdgeCount: 0,
    };
  }

  const { ranks, backEdges } = computeRanks(components, diagram.edges);
  const maxRank = Math.max(...components.map((component) => ranks.get(component.id) ?? 0));

  const ranksList: EnrichedSystemComponent[][] = Array.from(
    { length: maxRank + 1 },
    () => []
  );
  for (const component of components) {
    ranksList[ranks.get(component.id) ?? 0]!.push(component);
  }
  for (const rank of ranksList) {
    rank.sort(compareComponents);
  }

  const positioned: PositionedNode[] = [];
  const rankSizes = ranksList.map(
    (rank) => (direction === "LR" ? rank.length * nodeHeight + Math.max(0, rank.length - 1) * verticalGap : rank.length * nodeWidth + Math.max(0, rank.length - 1) * horizontalGap)
  );
  const maxRankSize = Math.max(0, ...rankSizes);

  ranksList.forEach((rank, rankIndex) => {
    const offset = (maxRankSize - rankSizes[rankIndex]!) / 2;
    rank.forEach((component, order) => {
      if (direction === "LR") {
        positioned.push({
          id: component.id,
          name: component.name,
          role: component.role,
          kind: component.kind,
          x: padding + rankIndex * (nodeWidth + horizontalGap),
          y: padding + offset + order * (nodeHeight + verticalGap),
          width: nodeWidth,
          height: nodeHeight,
          rank: rankIndex,
          order,
        });
      } else {
        positioned.push({
          id: component.id,
          name: component.name,
          role: component.role,
          kind: component.kind,
          x: padding + offset + order * (nodeWidth + horizontalGap),
          y: padding + rankIndex * (nodeHeight + verticalGap),
          width: nodeWidth,
          height: nodeHeight,
          rank: rankIndex,
          order,
        });
      }
    });
  });

  const byId = new Map(positioned.map((node) => [node.id, node]));

  const groups: GroupBox[] = [];
  const groupMembership = new Map<string, Set<string>>();
  for (const group of diagram.groups ?? []) {
    const members = group.componentIds
      .map((id) => byId.get(id))
      .filter((node): node is PositionedNode => Boolean(node));
    if (members.length === 0) continue;
    const minX = Math.min(...members.map((node) => node.x));
    const minY = Math.min(...members.map((node) => node.y));
    const maxX = Math.max(...members.map((node) => node.x + node.width));
    const maxY = Math.max(...members.map((node) => node.y + node.height));
    groups.push({
      name: group.name,
      x: round(minX - 16),
      y: round(minY - 32),
      width: round(maxX - minX + 32),
      height: round(maxY - minY + 48),
    });
    const memberIds = new Set(members.map((node) => node.id));
    for (const id of memberIds) {
      const set = groupMembership.get(id) ?? new Set<string>();
      set.add(group.name);
      groupMembership.set(id, set);
    }
  }

  const edges: PositionedEdge[] = [];
  for (const edge of diagram.edges) {
    const from = byId.get(edge.from);
    const to = byId.get(edge.to);
    if (!from || !to || edge.from === edge.to) continue;
    const fromGroups = groupMembership.get(edge.from);
    const toGroups = groupMembership.get(edge.to);
    const obstacles = groups.filter(
      (group) =>
        !fromGroups?.has(group.name) &&
        !toGroups?.has(group.name)
    );
    const routed = edgePath(
      from,
      to,
      direction,
      backEdges.has(edgeKey(edge.from, edge.to)),
      obstacles
    );
    edges.push({
      from: edge.from,
      to: edge.to,
      support: edge.support,
      label: edge.label,
      kind: edge.kind,
      path: routed.path,
      controls: routed.controls.map((value) => round(value)) as [number, number, number, number],
      labelX: round((from.x + from.width + to.x) / 2),
      labelY: round((from.y + to.y + from.height) / 2 - 6),
    });
  }
  edges.sort(
    (a, b) =>
      compareText(a.from, b.from) ||
      compareText(a.to, b.to) ||
      compareText(a.support, b.support)
  );

  const bounds = fitBounds(positioned, padding);

  return {
    width: bounds.width,
    height: bounds.height,
    nodes: positioned,
    edges,
    groups,
    ranks: ranksList.map((rank) => rank.map((component) => component.id)),
    backEdgeCount: backEdges.size,
  };
}

function escapeXml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function truncate(value: string, limit: number): string {
  return value.length > limit ? `${value.slice(0, limit - 1)}…` : value;
}

/** Standalone SVG for download; the on-screen view uses the same layout data. */
export function buildLayeredSvg(
  diagram: EnrichedSystemDiagram,
  layout: LayeredLayout
): string {
  const parts: string[] = [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${layout.width}" height="${layout.height}" viewBox="0 0 ${layout.width} ${layout.height}" font-family="ui-monospace, SFMono-Regular, Menlo, monospace">`,
    `<rect width="100%" height="100%" fill="#0b0b0a"/>`,
    `<defs>`,
    `<marker id="arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M 0 0 L 10 5 L 0 10 z" fill="#87837a"/></marker>`,
    `</defs>`,
  ];

  for (const group of layout.groups) {
    parts.push(
      `<g><rect x="${group.x}" y="${group.y}" width="${group.width}" height="${group.height}" rx="10" fill="none" stroke="#2a2a26" stroke-dasharray="4 4"/><text x="${group.x + 10}" y="${group.y + 18}" fill="#87837a" font-size="11">${escapeXml(group.name)}</text></g>`
    );
  }

  for (const edge of layout.edges) {
    const dashed = edge.support === "inferred" ? ` stroke-dasharray="5 4"` : "";
    parts.push(
      `<path d="${edge.path}" fill="none" stroke="#ff6a3d" stroke-opacity="${edge.support === "verified" ? 0.75 : 0.45}" stroke-width="1.4"${dashed} marker-end="url(#arrow)"/>`
    );
  }

  const nodeById = new Map(layout.nodes.map((node) => [node.id, node]));
  for (const edge of layout.edges) {
    if (!edge.label) continue;
    const from = nodeById.get(edge.from);
    const to = nodeById.get(edge.to);
    if (!from || !to) continue;
    parts.push(
      `<text x="${edge.labelX}" y="${edge.labelY}" fill="#aaa69b" font-size="10" text-anchor="middle">${escapeXml(truncate(edge.label, 32))}</text>`
    );
  }

  for (const node of layout.nodes) {
    const fill = kindFill(node.kind);
    parts.push(
      `<g><rect x="${node.x}" y="${node.y}" width="${node.width}" height="${node.height}" rx="9" fill="#161613" stroke="${fill}" stroke-opacity="0.55" stroke-width="1.4"/><text x="${node.x + 12}" y="${node.y + 24}" fill="#f3f0e8" font-size="13" font-weight="600">${escapeXml(truncate(node.name, 24))}</text><text x="${node.x + 12}" y="${node.y + 41}" fill="#aaa69b" font-size="10">${escapeXml(truncate(node.kind.toUpperCase(), 14))}</text><text x="${node.x + 12}" y="${node.y + 58}" fill="#87837a" font-size="9">${escapeXml(truncate(node.role, 34))}</text></g>`
    );
  }

  parts.push(`</svg>`);
  return parts.join("\n");
}