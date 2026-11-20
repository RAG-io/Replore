/**
 * Deterministic Overview payload. Combines persisted index facts with GitHub
 * repository metadata; never calls an LLM.
 */

import type { RepoIndex } from "../indexer/index-repo";
import type { RepoMetadata } from "../github/repo";
import type { StackChip } from "./stack-detect";
import type { EntryPoint } from "./entry-points";
import type { HowToRunResult } from "./how-to-run";
import type { IndexStats } from "./stats";

export interface OverviewLanguage {
  name: string;
  bytes: number;
  percentage: number;
  lines: number | null;
}

export interface OverviewStructureRow {
  directory: string;
  fileCount: number;
  moduleCount: number;
  dominantLanguage: string | null;
}

export interface OverviewData {
  owner: string;
  repo: string;
  commitSha: string;
  mode: "full" | "light" | "facts_only";
  defaultBranch: string;
  description: string | null;
  topics: string[];
  license: string | null;
  homepage: string | null;
  stars: number | null;
  forks: number | null;
  createdAt: string | null;
  pushedAt: string | null;
  githubSizeKb: number | null;
  stats: {
    fileCount: number;
    dirCount: number;
    totalLines: number;
    sourceBytes: number;
  };
  languages: OverviewLanguage[];
  structure: OverviewStructureRow[];
  workspacePackages: Record<string, string>;
  stack: StackChip[];
  startReading: EntryPoint[];
  howToRun: HowToRunResult;
  largestFiles: IndexStats["largestFiles"];
  mostImported: IndexStats["mostImported"];
  externalTop: IndexStats["externalTop"];
  treePreview: string[];
  ai: { summary: string; keyAreas: { name?: string; path: string; description: string }[] } | null;
  metaAvailable: boolean;
}

/** Largest-remainder rounding so displayed percentages total exactly 100. */
export function exactPercentages(
  items: { name: string; bytes: number }[]
): { name: string; bytes: number; percentage: number }[] {
  const total = items.reduce((sum, item) => sum + Math.max(0, item.bytes), 0);
  if (total <= 0) return items.map((item) => ({ ...item, percentage: 0 }));

  const rows = items.map((item, index) => {
    const raw = (Math.max(0, item.bytes) / total) * 100;
    return {
      index,
      item,
      percentage: Math.floor(raw),
      remainder: raw - Math.floor(raw),
    };
  });

  let remaining = 100 - rows.reduce((sum, row) => sum + row.percentage, 0);
  for (const row of [...rows].sort((a, b) => b.remainder - a.remainder)) {
    if (remaining <= 0) break;
    row.percentage += 1;
    remaining -= 1;
  }

  return rows
    .sort((a, b) => a.index - b.index)
    .map((row) => ({ ...row.item, percentage: row.percentage }));
}

function asStack(value: unknown): StackChip[] {
  if (!Array.isArray(value)) return [];
  return value.filter(
    (chip): chip is StackChip =>
      !!chip &&
      typeof chip === "object" &&
      typeof (chip as StackChip).label === "string" &&
      typeof (chip as StackChip).category === "string" &&
      typeof (chip as StackChip).evidence === "string"
  );
}

function asEntryPoints(value: unknown): {
  entries: EntryPoint[];
  startReading: EntryPoint[];
  howToRun: HowToRunResult;
} {
  const empty: HowToRunResult = { sections: [], notes: [] };
  if (!value || typeof value !== "object") {
    return { entries: [], startReading: [], howToRun: empty };
  }
  const record = value as {
    entries?: unknown;
    startReading?: unknown;
    howToRun?: unknown;
  };
  return {
    entries: Array.isArray(record.entries) ? (record.entries as EntryPoint[]) : [],
    startReading: Array.isArray(record.startReading) ? (record.startReading as EntryPoint[]) : [],
    howToRun:
      record.howToRun && typeof record.howToRun === "object"
        ? (record.howToRun as HowToRunResult)
        : empty,
  };
}

function asStats(value: unknown): IndexStats | null {
  if (!value || typeof value !== "object") return null;
  const record = value as Partial<IndexStats>;
  return {
    largestFiles: Array.isArray(record.largestFiles) ? record.largestFiles : [],
    mostImported: Array.isArray(record.mostImported) ? record.mostImported : [],
    externalTop: Array.isArray(record.externalTop) ? record.externalTop : [],
  };
}

/** Builds a bounded depth-3 directory preview for the Markdown report. */
export function buildTreePreview(tree: { path: string }[], maxLines = 200): string[] {
  const dirs = new Set<string>();
  for (const entry of tree) {
    const parts = entry.path.split("/");
    for (let i = 1; i < parts.length && i <= 3; i++) {
      dirs.add(parts.slice(0, i).join("/") + (i < parts.length ? "/" : ""));
    }
    if (parts.length <= 3) dirs.add(entry.path);
  }
  return [...dirs].sort().slice(0, maxLines);
}

export function buildOverviewData(input: {
  index: RepoIndex;
  meta: RepoMetadata | null;
  githubLanguages?: Record<string, number> | null;
  ai?: OverviewData["ai"];
}): OverviewData {
  const { index, meta, githubLanguages, ai = null } = input;
  const ep = asEntryPoints(index.entryPoints);
  const stats = asStats(index.stats);

  const rawLanguages =
    githubLanguages && Object.keys(githubLanguages).length > 0
      ? githubLanguages
      : index.languages;
  const languageRows = Object.entries(rawLanguages)
    .map(([name, bytes]) => ({ name, bytes: Number(bytes) || 0 }))
    .filter((row) => row.name !== "unknown" && row.bytes > 0)
    .sort((a, b) => b.bytes - a.bytes);

  const languages: OverviewLanguage[] = exactPercentages(languageRows).map((row) => ({
    ...row,
    lines: index.loc ? (index.loc[row.name] ?? null) : null,
  }));

  return {
    owner: index.owner,
    repo: index.repo,
    commitSha: index.commitSha,
    mode: index.mode,
    defaultBranch: meta?.defaultBranch ?? "main",
    description: meta?.description ?? null,
    topics: meta?.topics ?? [],
    license: meta?.license ?? null,
    homepage: meta?.homepage ?? null,
    stars: meta?.stars ?? null,
    forks: meta?.forks ?? null,
    createdAt: meta?.createdAt ?? null,
    pushedAt: meta?.pushedAt ?? null,
    githubSizeKb: meta?.sizeKb ?? null,
    stats: {
      fileCount: index.tree.length,
      dirCount: index.dirCount,
      totalLines: index.totalLines,
      sourceBytes: index.sourceBytes,
    },
    languages,
    structure: (index.structure as OverviewStructureRow[]) ?? [],
    workspacePackages: index.workspacePackages ?? {},
    stack: asStack(index.stack),
    startReading: ep.startReading,
    howToRun: ep.howToRun,
    largestFiles: stats?.largestFiles ?? [],
    mostImported: stats?.mostImported ?? [],
    externalTop: stats?.externalTop ?? [],
    treePreview: buildTreePreview(index.tree),
    ai,
    metaAvailable: !!meta,
  };
}
