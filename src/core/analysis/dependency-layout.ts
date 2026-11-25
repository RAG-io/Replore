/**
 * Deterministic dependency graph layout.
 *
 * The simulation uses a seeded generator and a fixed tick count, so the same
 * graph always produces the same coordinates. A collision pass guarantees that
 * node circles do not overlap before the result is scaled to the canvas.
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
}

export interface ModuleLayeredResult {
  positions: Map<string, { x: number; y: number }>;
  radii: Map<string, number>;
  width: number;
  height: number;
  edges: Array<{ source: string; target: string; path: string }>;
  ranks: string[][];
  backEdgeCount: number;
}

/**
 * Deterministic layered layout for the module dependency graph.
 *
 * Cycles are broken by removing DFS back edges from ranking; those edges are
 * still drawn with a wider bow. Nodes are grouped into columns by longest
 * path so the result is stable across runs and reads left to right.
 */
export function computeModuleLayeredLayout(
  nodes: DependencyLayoutInputNode[],
  edges: DependencyLayoutInputEdge[],
  options: ModuleLayeredOptions = {}
): ModuleLayeredResult {
  const padding = options.padding ?? 36;
  const horizontalGap = options.horizontalGap ?? 96;
  const verticalGap = options.verticalGap ?? 34;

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
      ranks: [],
      backEdgeCount: 0,
    };
  }

  const ids = sorted.map((node) => node.id);
  const adjacency = new Map<string, string[]>();
  for (const id of ids) adjacency.set(id, []);
  for (const edge of edges) {
    if (!adjacency.has(edge.source) || !adjacency.has(edge.target) || edge.source === edge.target) continue;
    adjacency.get(edge.source)!.push(edge.target);
  }
  for (const targets of adjacency.values()) targets.sort();

  const state = new Map<string, 0 | 1 | 2>();
  const backEdges = new Set<string>();
  const postOrder: string[] = [];
  const key = (from: string, to: string) => `${from}\u0000${to}`;

  function visit(id: string): void {
    state.set(id, 1);
    for (const target of adjacency.get(id) ?? []) {
      const current = state.get(target) ?? 0;
      if (current === 1) backEdges.add(key(id, target));
      else if (current === 0) visit(target);
    }
    state.set(id, 2);
    postOrder.push(id);
  }

  for (const id of ids) {
    if ((state.get(id) ?? 0) === 0) visit(id);
  }

  const topological = [...postOrder].reverse();
  const ranks = new Map<string, number>();
  for (const id of ids) ranks.set(id, 0);
  for (const id of topological) {
    const rank = ranks.get(id) ?? 0;
    for (const target of adjacency.get(id) ?? []) {
      if (backEdges.has(key(id, target))) continue;
      if ((ranks.get(target) ?? 0) < rank + 1) ranks.set(target, rank + 1);
    }
  }

  const maxRank = Math.max(...ids.map((id) => ranks.get(id) ?? 0));
  const rankLists: string[][] = Array.from({ length: maxRank + 1 }, () => []);
  for (const id of ids) rankLists[ranks.get(id) ?? 0]!.push(id);
  for (const rank of rankLists) {
    rank.sort((a, b) => {
      const left = radii.get(a)!;
      const right = radii.get(b)!;
      return right - left || (a < b ? -1 : a > b ? 1 : 0);
    });
  }

  const rankHeights = rankLists.map((rank) =>
    rank.reduce((total, id) => total + radii.get(id)! * 2, 0) +
    Math.max(0, rank.length - 1) * verticalGap
  );
  const rankWidths = rankLists.map((rank) =>
    rank.reduce((max, id) => Math.max(max, radii.get(id)! * 2), 0)
  );
  const maxHeight = Math.max(0, ...rankHeights);

  const xCenters: number[] = [];
  let cursorX = padding;
  for (let rank = 0; rank < rankLists.length; rank++) {
    xCenters.push(cursorX + rankWidths[rank]! / 2);
    cursorX += rankWidths[rank]! + horizontalGap;
  }

  const positions = new Map<string, { x: number; y: number }>();
  rankLists.forEach((rank, rankIndex) => {
    let cursorY = padding + (maxHeight - rankHeights[rankIndex]!) / 2;
    for (const id of rank) {
      const radius = radii.get(id)!;
      positions.set(id, { x: xCenters[rankIndex]!, y: cursorY + radius });
      cursorY += radius * 2 + verticalGap;
    }
  });

  const width = Math.ceil(cursorX - horizontalGap + padding);
  const height = Math.ceil(maxHeight + padding * 2);

  const routedEdges: Array<{ source: string; target: string; path: string }> = [];
  for (const edge of edges) {
    const from = positions.get(edge.source);
    const to = positions.get(edge.target);
    if (!from || !to || edge.source === edge.target) continue;
    const fromRadius = radii.get(edge.source)!;
    const toRadius = radii.get(edge.target)!;
    const sx = from.x + fromRadius;
    const sy = from.y;
    const tx = to.x - toRadius;
    const ty = to.y;
    const span = Math.max(30, Math.abs(tx - sx));
    const bow = backEdges.has(key(edge.source, edge.target)) ? -Math.min(150, 50 + span * 0.6) : 26;
    routedEdges.push({
      source: edge.source,
      target: edge.target,
      path: `M ${sx.toFixed(1)} ${sy.toFixed(1)} C ${(sx + bow).toFixed(1)} ${sy.toFixed(1)}, ${(tx - bow).toFixed(1)} ${ty.toFixed(1)}, ${tx.toFixed(1)} ${ty.toFixed(1)}`,
    });
  }

  return {
    positions,
    radii,
    width,
    height,
    edges: routedEdges,
    ranks: rankLists,
    backEdgeCount: backEdges.size,
  };
}
