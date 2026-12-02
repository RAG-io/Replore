/**
 * Detects "shared sink" nodes in a directed dependency picture.
 *
 * A sink is a module or component that almost every other visible node imports.
 * Drawing every incoming edge to it turns the diagram into a starburst, so both
 * diagram views hide those edges by default and offer an explicit toggle.
 */

export interface DirectedPair {
  source: string;
  target: string;
}

export interface SharedSink {
  id: string;
  importedBy: number;
  ratio: number;
}

/**
 * Returns the sinks imported by at least `threshold` of the *other* visible
 * nodes (self-imports are ignored). The denominator excludes the sink itself:
 * with 10 modules, a sink imported by 6 of the remaining 9 crosses 60%.
 */
export function findSharedSinks(
  nodeIds: Iterable<string>,
  edges: Iterable<DirectedPair>,
  threshold = 0.6
): Map<string, SharedSink> {
  const ids = new Set(nodeIds);
  const importers = new Map<string, Set<string>>();
  for (const edge of edges) {
    if (edge.source === edge.target) continue;
    if (!ids.has(edge.source) || !ids.has(edge.target)) continue;
    const sources = importers.get(edge.target) ?? new Set<string>();
    sources.add(edge.source);
    importers.set(edge.target, sources);
  }

  const denominator = Math.max(1, ids.size - 1);
  const sinks = new Map<string, SharedSink>();
  for (const [id, sources] of importers) {
    const importedBy = sources.size;
    const ratio = importedBy / denominator;
    if (importedBy >= 2 && ratio >= threshold) {
      sinks.set(id, { id, importedBy, ratio });
    }
  }
  return sinks;
}

/** Highest-coverage sink first, used for the toolbar badge. */
export function primarySharedSink(
  sinks: Map<string, SharedSink>
): SharedSink | null {
  let best: SharedSink | null = null;
  for (const sink of sinks.values()) {
    if (
      !best ||
      sink.importedBy > best.importedBy ||
      (sink.importedBy === best.importedBy && sink.id.localeCompare(best.id) < 0)
    ) {
      best = sink;
    }
  }
  return best;
}
