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
  /** Wrap ranks into extra rows after this many columns (width-first fit). */
  maxColumns?: number;
  /** Wrap tall dependency layers so a column never holds more than this many cards. */
  maxPerRank?: number;
}

/** Minimum on-screen scale for the system design; text never renders smaller. */
export const SYSTEM_MIN_SCALE = 0.7;
/** Cards keep a two-line role without shrinking the name. */
export const SYSTEM_NODE_WIDTH = 220;
export const SYSTEM_NODE_HEIGHT = 100;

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
  /** False when the label has no free space and would cover a card. */
  labelVisible: boolean;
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

function cubicAt(p0: number, p1: number, p2: number, p3: number, t: number): number {
  const u = 1 - t;
  return u * u * u * p0 + 3 * u * u * t * p1 + 3 * u * t * t * p2 + t * t * t * p3;
}

function boxesOverlap(a: Box, b: Box, gap: number): boolean {
  return (
    a.x < b.x + b.width + gap &&
    a.x + a.width + gap > b.x &&
    a.y < b.y + b.height + gap &&
    a.y + a.height + gap > b.y
  );
}

/**
 * Places one label per edge at its midpoint. A label is hidden when it would
 * cover a card or another placed label; repeated texts are shown only once.
 */
function placeEdgeLabels(edges: PositionedEdge[], nodes: PositionedNode[]): void {
  const nodeBoxes: Box[] = nodes.map((node) => ({
    x: node.x - 4,
    y: node.y - 4,
    width: node.width + 8,
    height: node.height + 8,
  }));
  const placed: Box[] = [];
  const usedLabels = new Set<string>();
  const ordered = edges
    .filter((edge) => edge.label)
    .sort(
      (a, b) =>
        a.labelY - b.labelY ||
        a.labelX - b.labelX ||
        compareText(a.from, b.from) ||
        compareText(a.to, b.to)
    );

  for (const edge of ordered) {
    const label = edge.label!;
    const key = label.trim().toLowerCase();
    const width = Math.ceil(label.length * 6 + 10);
    const candidate: Box = {
      x: edge.labelX - width / 2,
      y: edge.labelY - 11,
      width,
      height: 15,
    };
    const clear =
      !usedLabels.has(key) &&
      !nodeBoxes.some((box) => boxesOverlap(candidate, box, 3)) &&
      !placed.some((box) => boxesOverlap(candidate, box, 2));
    edge.labelVisible = clear;
    if (clear) {
      usedLabels.add(key);
      placed.push(candidate);
    }
  }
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
  const nodeWidth = options.nodeWidth ?? SYSTEM_NODE_WIDTH;
  const nodeHeight = options.nodeHeight ?? SYSTEM_NODE_HEIGHT;
  const horizontalGap = options.horizontalGap ?? 96;
  const verticalGap = options.verticalGap ?? 26;
  const padding = options.padding ?? 40;
  const direction = options.direction ?? "LR";
  const maxPerRank = Math.max(1, options.maxPerRank ?? 5);
  const maxColumns = Math.max(1, options.maxColumns ?? Number.MAX_SAFE_INTEGER);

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

  const ranked: EnrichedSystemComponent[][] = Array.from(
    { length: maxRank + 1 },
    () => []
  );
  for (const component of components) {
    ranked[ranks.get(component.id) ?? 0]!.push(component);
  }
  for (const rank of ranked) {
    rank.sort(compareComponents);
  }

  // Wrap tall layers into extra columns so no column shows more than
  // `maxPerRank` cards. Splitting a layer only inserts ranks; dependencies
  // still point forward, so cycle-breaking is unchanged.
  const ranksList: EnrichedSystemComponent[][] = [];
  for (const rank of ranked) {
    if (rank.length === 0) {
      ranksList.push([]);
      continue;
    }
    for (let start = 0; start < rank.length; start += maxPerRank) {
      ranksList.push(rank.slice(start, start + maxPerRank));
    }
  }

  const positioned: PositionedNode[] = [];
  const rankSizes = ranksList.map(
    (rank) => (direction === "LR" ? rank.length * nodeHeight + Math.max(0, rank.length - 1) * verticalGap : rank.length * nodeWidth + Math.max(0, rank.length - 1) * horizontalGap)
  );
  const maxRankSize = Math.max(0, ...rankSizes);
  const rowStride = maxRankSize + verticalGap * 2;

  ranksList.forEach((rank, rankIndex) => {
    const offset = (maxRankSize - rankSizes[rankIndex]!) / 2;
    const column = rankIndex % maxColumns;
    const row = Math.floor(rankIndex / maxColumns);
    rank.forEach((component, order) => {
      if (direction === "LR") {
        positioned.push({
          id: component.id,
          name: component.name,
          role: component.role,
          kind: component.kind,
          x: padding + column * (nodeWidth + horizontalGap),
          y: padding + row * rowStride + offset + order * (nodeHeight + verticalGap),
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
          y: padding + column * (nodeHeight + verticalGap),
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
    const [c1x, c1y, c2x, c2y] = routed.controls;
    const startX = direction === "LR" ? from.x + from.width : from.x + from.width / 2;
    const startY = direction === "LR" ? from.y + from.height / 2 : from.y + from.height;
    const endX = direction === "LR" ? to.x : to.x + to.width / 2;
    const endY = direction === "LR" ? to.y + to.height / 2 : to.y;
    edges.push({
      from: edge.from,
      to: edge.to,
      support: edge.support,
      label: edge.label,
      kind: edge.kind,
      path: routed.path,
      controls: routed.controls.map((value) => round(value)) as [number, number, number, number],
      labelX: round(cubicAt(startX, c1x, c2x, endX, 0.5)),
      labelY: round(cubicAt(startY, c1y, c2y, endY, 0.5)),
      labelVisible: false,
    });
  }
  edges.sort(
    (a, b) =>
      compareText(a.from, b.from) ||
      compareText(a.to, b.to) ||
      compareText(a.support, b.support)
  );
  placeEdgeLabels(edges, positioned);

  const contentBoxes: Array<{ x: number; y: number; width: number; height: number }> = [
    ...positioned,
  ];
  for (const edge of edges) {
    for (let index = 0; index < edge.controls.length; index += 2) {
      contentBoxes.push({
        x: edge.controls[index]! - 2,
        y: edge.controls[index + 1]! - 2,
        width: 4,
        height: 4,
      });
    }
    if (!edge.labelVisible || !edge.label) continue;
    const width = Math.ceil(edge.label.length * 6 + 10);
    contentBoxes.push({
      x: edge.labelX - width / 2,
      y: edge.labelY - 11,
      width,
      height: 15,
    });
  }
  const bounds = fitBounds(contentBoxes, padding);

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

/**
 * Wraps a role into at most `maxLines` lines of `maxChars` characters. Text
 * that does not fit is clipped at a word boundary without an ellipsis; the
 * full role is always carried in the node tooltip.
 */
export function wrapRoleLines(role: string, maxChars = 28, maxLines = 2): string[] {
  const clean = role.replace(/\s+/g, " ").trim();
  if (!clean) return [];
  const lines: string[] = [];
  let current = "";
  for (const word of clean.split(" ")) {
    const piece = word.length > maxChars ? word.slice(0, maxChars) : word;
    const next = current ? `${current} ${piece}` : piece;
    if (next.length <= maxChars) {
      current = next;
      continue;
    }
    if (current) {
      lines.push(current);
      current = "";
      if (lines.length >= maxLines) return lines;
    }
    current = piece;
  }
  if (current && lines.length < maxLines) lines.push(current);
  return lines;
}

function truncate(value: string, limit: number): string {
  return value.length > limit ? `${value.slice(0, limit - 1)}…` : value;
}

function fitCardText(value: string, cardWidth: number, fontSize: number): string {
  const maxChars = Math.max(6, Math.floor((cardWidth - 24) / (fontSize * 0.56)));
  return value.length <= maxChars ? value : truncate(value, maxChars);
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
    if (!edge.label || !edge.labelVisible) continue;
    const from = nodeById.get(edge.from);
    const to = nodeById.get(edge.to);
    if (!from || !to) continue;
    parts.push(
      `<text x="${edge.labelX}" y="${edge.labelY}" fill="#aaa69b" font-size="10" text-anchor="middle">${escapeXml(truncate(edge.label, 32))}</text>`
    );
  }

  for (const node of layout.nodes) {
    const fill = kindFill(node.kind);
    const roles = wrapRoleLines(node.role, 26, 2);
    const roleLines = roles
      .map(
        (line, index) =>
          `<text x="${node.x + 12}" y="${node.y + 58 + index * 16}" fill="#87837a" font-size="11">${escapeXml(line)}</text>`
      )
      .join("");
    parts.push(
      `<g><rect x="${node.x}" y="${node.y}" width="${node.width}" height="${node.height}" rx="9" fill="#161613" stroke="${fill}" stroke-opacity="0.55" stroke-width="1.4"/><text x="${node.x + 12}" y="${node.y + 24}" fill="#f3f0e8" font-size="12" font-weight="600">${escapeXml(fitCardText(node.name, node.width, 12))}</text><text x="${node.x + 12}" y="${node.y + 41}" fill="#aaa69b" font-size="8" letter-spacing="1">${escapeXml(truncate(node.kind.toUpperCase(), 14))}</text>${roleLines}</g>`
    );
  }

  parts.push(`</svg>`);
  return parts.join("\n");
}