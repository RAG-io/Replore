/**
 * Deterministic dependency graph layout.
 *
 * The force simulation uses a seeded generator and a fixed tick count, so the
 * same graph always produces the same coordinates. The layered layout is a
 * deterministic Sugiyama pass: DFS cycle breaking, longest-path layering,
 * barycenter ordering, and virtual nodes for edges that span more than one
 * layer. A collision pass guarantees that node circles do not overlap before
 * the result is scaled to the canvas.
 */

export interface DependencyLayoutInputNode {
  id: string;
  fileCount: number;
}

export interface DependencyLayoutInputEdge {
  source: string;
  target: string;
  weight: number;
}

export interface DependencyLayoutOptions {
  width?: number;
  height?: number;
  padding?: number;
  ticks?: number;
}

export interface DependencyLayoutResult {
  positions: Map<string, { x: number; y: number }>;
  radii: Map<string, number>;
  width: number;
  height: number;
}

function hashString(value: string): number {
  let hash = 2166136261;
  for (let index = 0; index < value.length; index++) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

function mulberry32(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

export function computeDependencyLayout(
  nodes: DependencyLayoutInputNode[],
  edges: DependencyLayoutInputEdge[],
  options: DependencyLayoutOptions = {}
): DependencyLayoutResult {
  const width = options.width ?? 960;
  const height = options.height ?? 560;
  const padding = options.padding ?? 48;
  const ticks = options.ticks ?? 320;

  const sorted = [...nodes].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  const radii = new Map<string, number>();
  for (const node of sorted) {
    radii.set(node.id, clamp(9 + Math.sqrt(Math.max(1, node.fileCount)) * 2.4, 10, 36));
  }

  if (sorted.length === 0) {
    return { positions: new Map(), radii, width, height };
  }

  const seed = hashString(
    `${sorted.map((node) => `${node.id}:${node.fileCount}`).join("|")}#${edges
      .map((edge) => `${edge.source}>${edge.target}:${edge.weight}`)
      .join("|")}`
  );
  const random = mulberry32(seed);

  const positions = new Map<string, { x: number; y: number }>();
  const velocities = new Map<string, { x: number; y: number }>();
  const centerX = width / 2;
  const centerY = height / 2;
  const ring = Math.min(width, height) * 0.32;

  sorted.forEach((node, index) => {
    const angle = (index / sorted.length) * Math.PI * 2 + random() * 0.35;
    const distance = ring * (0.65 + random() * 0.5);
    positions.set(node.id, {
      x: centerX + Math.cos(angle) * distance,
      y: centerY + Math.sin(angle) * distance,
    });
    velocities.set(node.id, { x: 0, y: 0 });
  });

  const nodeIds = new Set(sorted.map((node) => node.id));
  const links = edges.filter(
    (edge) => nodeIds.has(edge.source) && nodeIds.has(edge.target) && edge.source !== edge.target
  );

  const repulsion = 5200;
  const springStrength = 0.012;
  const damping = 0.86;
  const centerPull = 0.006;

  for (let tick = 0; tick < ticks; tick++) {
    for (let i = 0; i < sorted.length; i++) {
      const a = sorted[i]!;
      const pa = positions.get(a.id)!;
      const va = velocities.get(a.id)!;

      for (let j = i + 1; j < sorted.length; j++) {
        const b = sorted[j]!;
        const pb = positions.get(b.id)!;
        let dx = pa.x - pb.x;
        let dy = pa.y - pb.y;
        let distanceSq = dx * dx + dy * dy;
        if (distanceSq < 0.01) {
          dx = (random() - 0.5) * 0.6;
          dy = (random() - 0.5) * 0.6;
          distanceSq = dx * dx + dy * dy + 0.01;
        }
        const distance = Math.sqrt(distanceSq);
        const minDistance = (radii.get(a.id)! + radii.get(b.id)! + 10);
        const force = repulsion / Math.max(distanceSq, minDistance * minDistance * 0.5);
        const fx = (dx / distance) * force;
        const fy = (dy / distance) * force;

        const vb = velocities.get(b.id)!;
        va.x += fx;
        va.y += fy;
        vb.x -= fx;
        vb.y -= fy;
      }
    }

    for (const link of links) {
      const pa = positions.get(link.source)!;
      const pb = positions.get(link.target)!;
      const va = velocities.get(link.source)!;
      const vb = velocities.get(link.target)!;
      const dx = pb.x - pa.x;
      const dy = pb.y - pa.y;
      const distance = Math.max(0.01, Math.sqrt(dx * dx + dy * dy));
      const desired =
        radii.get(link.source)! + radii.get(link.target)! + 56 + Math.min(80, link.weight * 3);
      const force = (distance - desired) * springStrength * Math.min(3, 1 + link.weight * 0.1);
      const fx = (dx / distance) * force;
      const fy = (dy / distance) * force;
      va.x += fx;
      va.y += fy;
      vb.x -= fx;
      vb.y -= fy;
    }

    for (const node of sorted) {
      const position = positions.get(node.id)!;
      const velocity = velocities.get(node.id)!;
      velocity.x += (centerX - position.x) * centerPull;
      velocity.y += (centerY - position.y) * centerPull;
      velocity.x *= damping;
      velocity.y *= damping;
      position.x += velocity.x;
      position.y += velocity.y;
      position.x = clamp(position.x, padding, width - padding);
      position.y = clamp(position.y, padding, height - padding);
    }
  }

  // Collision pass: deterministic pairwise separation.
  for (let pass = 0; pass < 80; pass++) {
    let moved = false;
    for (let i = 0; i < sorted.length; i++) {
      const a = sorted[i]!;
      const pa = positions.get(a.id)!;
      for (let j = i + 1; j < sorted.length; j++) {
        const b = sorted[j]!;
        const pb = positions.get(b.id)!;
        let dx = pb.x - pa.x;
        let dy = pb.y - pa.y;
        let distance = Math.sqrt(dx * dx + dy * dy);
        if (distance < 0.01) {
          dx = 0.5;
          dy = 0.5;
          distance = Math.sqrt(0.5);
        }
        const minimum = radii.get(a.id)! + radii.get(b.id)! + 6;
        if (distance < minimum) {
          const push = (minimum - distance) / 2 + 0.5;
          const nx = dx / distance;
          const ny = dy / distance;
          pa.x -= nx * push;
          pa.y -= ny * push;
          pb.x += nx * push;
          pb.y += ny * push;
          moved = true;
        }
      }
    }
    if (!moved) break;
  }

  // Fit everything inside the canvas while keeping circles whole.
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const node of sorted) {
    const position = positions.get(node.id)!;
    const radius = radii.get(node.id)!;
    minX = Math.min(minX, position.x - radius);
    minY = Math.min(minY, position.y - radius);
    maxX = Math.max(maxX, position.x + radius);
    maxY = Math.max(maxY, position.y + radius);
  }
  const graphWidth = Math.max(1, maxX - minX);
  const graphHeight = Math.max(1, maxY - minY);
  const availableWidth = Math.max(1, width - padding * 2);
  const availableHeight = Math.max(1, height - padding * 2);
  const scale = Math.min(1, availableWidth / graphWidth, availableHeight / graphHeight);
  const offsetX = (width - graphWidth * scale) / 2 - minX * scale;
  const offsetY = (height - graphHeight * scale) / 2 - minY * scale;

  for (const node of sorted) {
    const position = positions.get(node.id)!;
    position.x = position.x * scale + offsetX;
    position.y = position.y * scale + offsetY;
    radii.set(node.id, radii.get(node.id)! * scale);
  }

  return { positions, radii, width, height };
}

export interface ModuleLayeredOptions {
  padding?: number;
  horizontalGap?: number;
  verticalGap?: number;
  virtualGap?: number;
  /** Labels placed beside each node; edges route around these pills. */
  labels?: Record<string, string>;
}

export interface RoutedModuleEdge {
  source: string;
  target: string;
  path: string;
  points: Array<{ x: number; y: number }>;
  back: boolean;
}

export interface ModuleLayeredResult {
  positions: Map<string, { x: number; y: number }>;
  radii: Map<string, number>;
  width: number;
  height: number;
  edges: RoutedModuleEdge[];
  labels: ModuleLabelBox[];
  ranks: string[][];
  backEdgeCount: number;
}

interface LayerItem {
  id: string;
  real: boolean;
  radius: number;
  rank: number;
}

function edgeKey(source: string, target: string): string {
  return `${source}\u0000${target}`;
}

function formatPoint(value: number): string {
  return value.toFixed(1);
}

function pathFromPoints(points: Array<{ x: number; y: number }>): string {
  if (points.length === 0) return "";
  const [first, ...rest] = points;
  return `M ${formatPoint(first!.x)} ${formatPoint(first!.y)}${rest
    .map((point) => ` L ${formatPoint(point.x)} ${formatPoint(point.y)}`)
    .join("")}`;
}

/** Short cubic arc for a back edge, with sampled points for collision tests. */
function cubicBackEdge(
  start: { x: number; y: number },
  end: { x: number; y: number },
  index: number,
  bulgeOverride?: number
): { path: string; points: Array<{ x: number; y: number }> } {
  const reach = Math.min(26, Math.max(8, Math.abs(end.x - start.x) / 3 + 10));
  const bulge =
    bulgeOverride ?? (index % 2 === 0 ? 1 : -1) * (18 + (index % 3) * 6);
  // Exit to the right of the source and enter from the left of the target so
  // the arc stays in the inter-column gaps instead of cutting through nodes.
  const c1 = { x: start.x + reach, y: start.y + bulge };
  const c2 = { x: end.x - reach, y: end.y + bulge };
  const path =
    `M ${formatPoint(start.x)} ${formatPoint(start.y)} ` +
    `C ${formatPoint(c1.x)} ${formatPoint(c1.y)} ` +
    `${formatPoint(c2.x)} ${formatPoint(c2.y)} ` +
    `${formatPoint(end.x)} ${formatPoint(end.y)}`;

  const points: Array<{ x: number; y: number }> = [];
  const samples = 14;
  for (let step = 0; step <= samples; step++) {
    const t = step / samples;
    const u = 1 - t;
    points.push({
      x: u * u * u * start.x + 3 * u * u * t * c1.x + 3 * u * t * t * c2.x + t * t * t * end.x,
      y: u * u * u * start.y + 3 * u * u * t * c1.y + 3 * u * t * t * c2.y + t * t * t * end.y,
    });
  }
  return { path, points };
}

/**
 * Deterministic layered layout for the module dependency graph.
 *
 * Cycles are broken by removing DFS back edges from ranking; those edges are
 * still drawn as a short cubic arc directly between the two nodes. Forward
 * edges that span more than one layer get virtual nodes in the gaps of every
 * intermediate column so no segment passes behind a box.
 */
export function computeModuleLayeredLayout(
  nodes: DependencyLayoutInputNode[],
  edges: DependencyLayoutInputEdge[],
  options: ModuleLayeredOptions = {}
): ModuleLayeredResult {
  const padding = options.padding ?? 36;
  const horizontalGap = options.horizontalGap ?? 96;
  const verticalGap = options.verticalGap ?? 34;
  const virtualGap = options.virtualGap ?? 8;

  const sorted = [...nodes].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  const radii = new Map<string, number>();
  for (const node of sorted) {
    radii.set(node.id, clamp(9 + Math.sqrt(Math.max(1, node.fileCount)) * 2.1, 10, 30));
  }
  if (sorted.length === 0) {
    return {
      positions: new Map(),
      radii,
      width: padding * 2,
      height: padding * 2,
      edges: [],
      labels: [],
      ranks: [],
      backEdgeCount: 0,
    };
  }

  const ids = sorted.map((node) => node.id);
  const idSet = new Set(ids);
  const uniqueEdges = new Map<string, DependencyLayoutInputEdge>();
  for (const edge of edges) {
    if (!idSet.has(edge.source) || !idSet.has(edge.target) || edge.source === edge.target) continue;
    const key = edgeKey(edge.source, edge.target);
    const existing = uniqueEdges.get(key);
    if (!existing || edge.weight > existing.weight) uniqueEdges.set(key, edge);
  }
  const graphEdges = [...uniqueEdges.values()].sort(
    (a, b) =>
      a.source.localeCompare(b.source) ||
      a.target.localeCompare(b.target) ||
      b.weight - a.weight
  );

  const adjacency = new Map<string, string[]>();
  for (const id of ids) adjacency.set(id, []);
  for (const edge of graphEdges) {
    adjacency.get(edge.source)!.push(edge.target);
  }
  for (const targets of adjacency.values()) targets.sort();

  // DFS cycle breaking.
  const state = new Map<string, 0 | 1 | 2>();
  const backEdges = new Set<string>();
  const postOrder: string[] = [];

  function visit(id: string): void {
    state.set(id, 1);
    for (const target of adjacency.get(id) ?? []) {
      const current = state.get(target) ?? 0;
      if (current === 1) backEdges.add(edgeKey(id, target));
      else if (current === 0) visit(target);
    }
    state.set(id, 2);
    postOrder.push(id);
  }

  for (const id of ids) {
    if ((state.get(id) ?? 0) === 0) visit(id);
  }

  // Longest-path layering on the DAG.
  const topological = [...postOrder].reverse();
  const ranks = new Map<string, number>();
  for (const id of ids) ranks.set(id, 0);
  for (const id of topological) {
    const rank = ranks.get(id) ?? 0;
    for (const target of adjacency.get(id) ?? []) {
      if (backEdges.has(edgeKey(id, target))) continue;
      if ((ranks.get(target) ?? 0) < rank + 1) ranks.set(target, rank + 1);
    }
  }

  const maxRank = Math.max(...ids.map((id) => ranks.get(id) ?? 0));
  const layerItems: LayerItem[][] = Array.from({ length: maxRank + 1 }, () => []);
  for (const id of ids) {
    layerItems[ranks.get(id) ?? 0]!.push({
      id,
      real: true,
      radius: radii.get(id)!,
      rank: ranks.get(id) ?? 0,
    });
  }

  // Virtual nodes for edges that span more than one layer.
  const virtualIdsByEdge = new Map<string, string[]>();
  for (const edge of graphEdges) {
    const key = edgeKey(edge.source, edge.target);
    if (backEdges.has(key)) continue;
    const sourceRank = ranks.get(edge.source) ?? 0;
    const targetRank = ranks.get(edge.target) ?? 0;
    if (targetRank - sourceRank <= 1) continue;
    const virtualIds: string[] = [];
    for (let rank = sourceRank + 1; rank < targetRank; rank++) {
      const id = `v:${edge.source}\u0000${edge.target}@${rank}`;
      virtualIds.push(id);
      layerItems[rank]!.push({ id, real: false, radius: 0, rank });
    }
    virtualIdsByEdge.set(key, virtualIds);
  }

  // Neighbour chains for barycenter ordering.
  const neighbors = new Map<string, Set<string>>();
  const connect = (a: string, b: string) => {
    if (!neighbors.has(a)) neighbors.set(a, new Set());
    if (!neighbors.has(b)) neighbors.set(b, new Set());
    neighbors.get(a)!.add(b);
    neighbors.get(b)!.add(a);
  };
  for (const edge of graphEdges) {
    const key = edgeKey(edge.source, edge.target);
    if (backEdges.has(key)) continue;
    const virtualIds = virtualIdsByEdge.get(key) ?? [];
    const chain = [edge.source, ...virtualIds, edge.target];
    for (let index = 0; index < chain.length - 1; index++) {
      connect(chain[index]!, chain[index + 1]!);
    }
  }

  for (const layer of layerItems) {
    layer.sort((a, b) => {
      if (a.real !== b.real) return a.real ? -1 : 1;
      return b.radius - a.radius || a.id.localeCompare(b.id);
    });
  }

  const layerPosition = (layer: LayerItem[]) => {
    const map = new Map<string, number>();
    layer.forEach((item, index) => map.set(item.id, index));
    return map;
  };

  // Four alternating barycenter sweeps.
  for (let sweep = 0; sweep < 4; sweep++) {
    const downward = sweep % 2 === 0;
    const order: number[] = [];
    if (downward) {
      for (let rank = 1; rank <= maxRank; rank++) order.push(rank);
    } else {
      for (let rank = maxRank - 1; rank >= 0; rank--) order.push(rank);
    }

    for (const rank of order) {
      const adjacentRank = downward ? rank - 1 : rank + 1;
      if (adjacentRank < 0 || adjacentRank > maxRank) continue;
      const adjacentPosition = layerPosition(layerItems[adjacentRank]!);
      const currentPosition = layerPosition(layerItems[rank]!);
      const decorated = layerItems[rank]!.map((item) => {
        const adjacent = [...(neighbors.get(item.id) ?? [])].filter((neighbor) =>
          adjacentPosition.has(neighbor)
        );
        const barycenter =
          adjacent.length > 0
            ? adjacent.reduce((sum, neighbor) => sum + adjacentPosition.get(neighbor)!, 0) /
              adjacent.length
            : currentPosition.get(item.id)!;
        return { item, barycenter, current: currentPosition.get(item.id)! };
      });
      decorated.sort(
        (a, b) =>
          a.barycenter - b.barycenter ||
          a.current - b.current ||
          a.item.id.localeCompare(b.item.id)
      );
      layerItems[rank] = decorated.map((entry) => entry.item);
    }
  }

  // Keep virtual nodes below real nodes in every layer. A multi-layer edge then
  // crosses a column only through the empty band under the boxes, so it cannot
  // pass behind a module circle.
  for (let rank = 0; rank < layerItems.length; rank++) {
    const real = layerItems[rank]!.filter((item) => item.real);
    const virtual = layerItems[rank]!.filter((item) => !item.real);
    layerItems[rank] = [...real, ...virtual];
  }

  const rankWidths = layerItems.map((layer) =>
    layer.reduce((max, item) => Math.max(max, item.real ? item.radius * 2 : 0), 0)
  );
  const rankHeights = layerItems.map((layer) => {
    let total = 0;
    layer.forEach((item, index) => {
      total += item.real ? item.radius * 2 : 0;
      if (index < layer.length - 1) {
        const next = layer[index + 1]!;
        total += item.real && next.real ? verticalGap : virtualGap;
      }
    });
    return total;
  });
  const maxHeight = Math.max(0, ...rankHeights);

  const xCenters: number[] = [];
  let cursorX = padding;
  for (let rank = 0; rank < layerItems.length; rank++) {
    xCenters.push(cursorX + rankWidths[rank]! / 2);
    cursorX += rankWidths[rank]! + horizontalGap;
  }
  const columnLeft = xCenters.map((x, rank) => x - rankWidths[rank]! / 2);
  const columnRight = xCenters.map((x, rank) => x + rankWidths[rank]! / 2);

  const positions = new Map<string, { x: number; y: number }>();
  const virtualPositions = new Map<string, { x: number; y: number }>();
  layerItems.forEach((layer, rank) => {
    let cursorY = padding + (maxHeight - rankHeights[rank]!) / 2;
    layer.forEach((item, index) => {
      if (item.real) {
        positions.set(item.id, { x: xCenters[rank]!, y: cursorY + item.radius });
        cursorY += item.radius * 2;
      } else {
        virtualPositions.set(item.id, { x: xCenters[rank]!, y: cursorY });
      }
      if (index < layer.length - 1) {
        const next = layer[index + 1]!;
        cursorY += item.real && next.real ? verticalGap : virtualGap;
      }
    });
  });

  const width = Math.ceil(cursorX - horizontalGap + padding);
  const height = Math.ceil(maxHeight + padding * 2);

  const backEdgeOrder = new Map<string, number>();
  [...backEdges].sort().forEach((key, index) => backEdgeOrder.set(key, index));

  const nodeBoxes = sorted.flatMap((node) => {
    const position = positions.get(node.id);
    if (!position) return [];
    const radius = radii.get(node.id) ?? 10;
    return [
      {
        id: node.id,
        x: position.x - radius,
        y: position.y - radius,
        width: radius * 2,
        height: radius * 2,
      },
    ];
  });
  const arcCrossesNode = (
    points: Array<{ x: number; y: number }>,
    source: string,
    target: string
  ): boolean =>
    nodeBoxes.some(
      (box) =>
        box.id !== source &&
        box.id !== target &&
        points.slice(0, -1).some((from, index) =>
          segmentIntersectsBox(from, points[index + 1]!, box)
        )
    );

  const routedEdges: RoutedModuleEdge[] = [];
  for (const edge of graphEdges) {
    const from = positions.get(edge.source);
    const to = positions.get(edge.target);
    if (!from || !to) continue;
    const key = edgeKey(edge.source, edge.target);
    const sourceRank = ranks.get(edge.source) ?? 0;
    const targetRank = ranks.get(edge.target) ?? 0;
    const fromRadius = radii.get(edge.source)!;
    const toRadius = radii.get(edge.target)!;
    const start = { x: from.x + fromRadius, y: from.y };
    const end = { x: to.x - toRadius, y: to.y };
    const isBack = backEdges.has(key) || targetRank <= sourceRank;

    if (isBack) {
      const backIndex = backEdgeOrder.get(key) ?? 0;
      let arc = cubicBackEdge(start, end, backIndex);
      for (const magnitude of [18, 30, 48, 72, 110, 160, 240]) {
        for (const sign of [1, -1]) {
          const candidate = cubicBackEdge(start, end, backIndex, sign * magnitude);
          if (!arcCrossesNode(candidate.points, edge.source, edge.target)) {
            arc = candidate;
            break;
          }
        }
        if (!arcCrossesNode(arc.points, edge.source, edge.target)) break;
      }
      routedEdges.push({
        source: edge.source,
        target: edge.target,
        path: arc.path,
        points: arc.points,
        back: true,
      });
      continue;
    }

    if (targetRank - sourceRank === 1) {
      const midX = (columnRight[sourceRank]! + columnLeft[targetRank]!) / 2;
      const points = [start, { x: midX, y: start.y }, { x: midX, y: end.y }, end];
      routedEdges.push({
        source: edge.source,
        target: edge.target,
        path: pathFromPoints(points),
        points,
        back: false,
      });
      continue;
    }

    const virtualIds = virtualIdsByEdge.get(key) ?? [];
    const points: Array<{ x: number; y: number }> = [start];
    for (const virtualId of virtualIds) {
      const virtual = virtualPositions.get(virtualId);
      if (!virtual) continue;
      const rank = Number(virtualId.slice(virtualId.lastIndexOf("@") + 1));
      points.push({ x: columnLeft[rank]!, y: virtual.y });
      points.push({ x: columnRight[rank]!, y: virtual.y });
    }
    points.push(end);
    routedEdges.push({
      source: edge.source,
      target: edge.target,
      path: pathFromPoints(points),
      points,
      back: false,
    });
  }

  const moduleLabels: ModuleLabelBox[] = options.labels
    ? layoutModuleLabels(
        sorted.flatMap((node) => {
          const label = options.labels?.[node.id];
          const position = positions.get(node.id);
          if (!label || !position) return [];
          return [{ id: node.id, x: position.x, y: position.y, radius: radii.get(node.id) ?? 10, label }];
        }),
        {
          avoidSegments: routedEdges.flatMap((edge) =>
            edge.points.slice(0, -1).map((from, index) => ({
              from,
              to: edge.points[index + 1]!,
              source: edge.source,
              target: edge.target,
            }))
          ),
        }
      )
    : [];

  const realRanks = layerItems.map((layer) =>
    layer.filter((item) => item.real).map((item) => item.id)
  );

  return {
    positions,
    radii,
    width,
    height,
    edges: routedEdges,
    labels: moduleLabels,
    ranks: realRanks,
    backEdgeCount: backEdges.size,
  };
}

// ─────────────────────────────────────────────────────
// Label placement and true viewport bounds
// ─────────────────────────────────────────────────────

export const MODULE_LABEL_FONT_SIZE = 11;
export const MODULE_LABEL_HEIGHT = 18;

export interface ModuleLabelInput {
  id: string;
  x: number;
  y: number;
  radius: number;
  label: string;
}

export const MODULE_LABEL_GAP = 6;

export interface ModuleLabelBox {
  id: string;
  /** Text actually drawn; may be shortened when the full label cannot fit. */
  text: string;
  x: number;
  y: number;
  width: number;
  height: number;
  textX: number;
  textY: number;
}

export interface DependencyViewportBounds {
  minX: number;
  minY: number;
  width: number;
  height: number;
}

export function estimateModuleLabelWidth(label: string): number {
  return Math.ceil(label.length * 6.4 + 14);
}

function boxesOverlap(
  a: { x: number; y: number; width: number; height: number },
  b: { x: number; y: number; width: number; height: number },
  gap: number
): boolean {
  return (
    a.x < b.x + b.width + gap &&
    a.x + a.width + gap > b.x &&
    a.y < b.y + b.height + gap &&
    a.y + a.height + gap > b.y
  );
}

/**
 * Places each label immediately to the left or right of its node at the
 * node's vertical centre. A label is never moved vertically: if the full text
 * collides with another label, node or edge it is shortened, then omitted so
 * the full name can be shown in the node tooltip. Deterministic for a given
 * input order.
 */
export function layoutModuleLabels(
  nodes: ModuleLabelInput[],
  options: {
    gap?: number;
    nodeMargin?: number;
    avoidSegments?: Array<{
      from: { x: number; y: number };
      to: { x: number; y: number };
      source: string;
      target: string;
    }>;
  } = {}
): ModuleLabelBox[] {
  const gap = Math.min(MODULE_LABEL_GAP, options.gap ?? MODULE_LABEL_GAP);
  const nodeMargin = options.nodeMargin ?? 2;
  const sorted = [...nodes].sort(
    (a, b) => a.y - b.y || a.x - b.x || a.id.localeCompare(b.id)
  );
  const placed: ModuleLabelBox[] = [];
  const nodeBoxes = sorted.map((node) => ({
    id: node.id,
    x: node.x - node.radius,
    y: node.y - node.radius,
    width: node.radius * 2,
    height: node.radius * 2,
  }));

  for (const node of sorted) {
    const baseY = node.y - MODULE_LABEL_HEIGHT / 2;
    let chosen: ModuleLabelBox | null = null;

    for (const side of ["right", "left"] as const) {
      for (let length = node.label.length; length >= 2; length--) {
        const text =
          length === node.label.length
            ? node.label
            : `${node.label.slice(0, length).trimEnd()}…`;
        const width = estimateModuleLabelWidth(text);
        if (width < 24) continue;
        const x =
          side === "right"
            ? node.x + node.radius + gap
            : node.x - node.radius - gap - width;
        const candidate: ModuleLabelBox = {
          id: node.id,
          text,
          x,
          y: baseY,
          width,
          height: MODULE_LABEL_HEIGHT,
          textX: x + 6,
          textY: baseY + MODULE_LABEL_HEIGHT / 2 + 4,
        };
        const collidesWithLabel = placed.some((box) => boxesOverlap(candidate, box, 2));
        const collidesWithNode = nodeBoxes.some(
          (box) => box.id !== node.id && boxesOverlap(candidate, box, nodeMargin)
        );
        const collidesWithEdge = (options.avoidSegments ?? []).some(
          (segment) =>
            segment.source !== node.id &&
            segment.target !== node.id &&
            segmentIntersectsBox(segment.from, segment.to, candidate)
        );
        if (!collidesWithLabel && !collidesWithNode && !collidesWithEdge) {
          chosen = candidate;
          break;
        }
      }
      if (chosen) break;
    }

    // A label with no adjacent free position is omitted rather than drawn
    // away from its node or over an edge. The node tooltip carries its name.
    if (chosen) placed.push(chosen);
  }

  return placed.sort((a, b) => a.id.localeCompare(b.id));
}

/**
 * Union of every node circle and every label pill. The SVG viewBox uses these
 * bounds so labels are never clipped, regardless of graph or window size.
 */
export function computeDependencyViewport(
  nodes: Array<{ x: number; y: number; radius: number }>,
  labels: ModuleLabelBox[],
  padding = 16
): DependencyViewportBounds {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;

  for (const node of nodes) {
    minX = Math.min(minX, node.x - node.radius);
    minY = Math.min(minY, node.y - node.radius);
    maxX = Math.max(maxX, node.x + node.radius);
    maxY = Math.max(maxY, node.y + node.radius);
  }
  for (const label of labels) {
    minX = Math.min(minX, label.x);
    minY = Math.min(minY, label.y);
    maxX = Math.max(maxX, label.x + label.width);
    maxY = Math.max(maxY, label.y + label.height);
  }

  if (!Number.isFinite(minX) || !Number.isFinite(minY)) {
    return { minX: 0, minY: 0, width: 1, height: 1 };
  }

  return {
    minX: minX - padding,
    minY: minY - padding,
    width: Math.max(1, maxX - minX + padding * 2),
    height: Math.max(1, maxY - minY + padding * 2),
  };
}

/** True when a segment intersects an axis-aligned box, endpoints excluded. */
export function segmentIntersectsBox(
  from: { x: number; y: number },
  to: { x: number; y: number },
  box: { x: number; y: number; width: number; height: number }
): boolean {
  const left = box.x;
  const right = box.x + box.width;
  const top = box.y;
  const bottom = box.y + box.height;

  const inside = (point: { x: number; y: number }) =>
    point.x > left && point.x < right && point.y > top && point.y < bottom;

  if (inside(from) || inside(to)) return true;

  const edges: Array<[number, number, number, number]> = [
    [left, top, right, top],
    [right, top, right, bottom],
    [right, bottom, left, bottom],
    [left, bottom, left, top],
  ];

  const intersects = (
    a: { x: number; y: number },
    b: { x: number; y: number },
    c: { x: number; y: number },
    d: { x: number; y: number }
  ): boolean => {
    const cross = (p: { x: number; y: number }, q: { x: number; y: number }, r: { x: number; y: number }) =>
      (q.x - p.x) * (r.y - p.y) - (q.y - p.y) * (r.x - p.x);
    const d1 = cross(a, b, c);
    const d2 = cross(a, b, d);
    const d3 = cross(c, d, a);
    const d4 = cross(c, d, b);
    return ((d1 > 0 && d2 < 0) || (d1 < 0 && d2 > 0)) && ((d3 > 0 && d4 < 0) || (d3 < 0 && d4 > 0));
  };

  return edges.some(([x1, y1, x2, y2]) =>
    intersects(from, to, { x: x1, y: y1 }, { x: x2, y: y2 })
  );
}
