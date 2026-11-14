import { getRepo, resolveCommitSha, getRepoLanguages } from "../github/repo";
import { getOrBuildRepoIndex } from "../indexer/index-repo";
import { createOctokit } from "../github/client";
import { extractDependencies } from "./dependencies";
import { buildArchitectureGraph } from "./graph";
import { evaluateRepoHealth } from "./health";
import { generateArchitecturalInsights } from "./ai-insights";
import { RepoAnalysisResult } from "./types";
import { GITHUB_OPERATION_ESTIMATES, reserveGitHubOperation } from "../github/budget";

// In-memory cache for 5 minutes per repo to prevent burning GitHub API rate limits
interface CacheEntry {
  data: RepoAnalysisResult;
  timestamp: number;
}
const analysisCache = new Map<string, CacheEntry>();
const CACHE_TTL_MS = 5 * 60 * 1000;

export interface AnalyzeRepoOptions {
  includeAi?: boolean;
  forceRefresh?: boolean;
}

/**
 * Orchestrates comprehensive live repository analysis.
 * Combines GitHub API metadata, tree-sitter AST indexing, manifest dependency extraction,
 * and architectural topology mapping.
 */
export async function analyzeRepository(
  owner: string,
  repo: string,
  token?: string,
  options: AnalyzeRepoOptions = {}
): Promise<RepoAnalysisResult> {
  const cacheKey = `${owner.toLowerCase()}/${repo.toLowerCase()}`;

  if (!options.forceRefresh && analysisCache.has(cacheKey)) {
    const entry = analysisCache.get(cacheKey)!;
    if (Date.now() - entry.timestamp < CACHE_TTL_MS) {
      if (options.includeAi && !entry.data.aiInsights) {
        // Needs AI insights, continue to generate and update cache
      } else {
        return entry.data;
      }
    }
  }

  // One logical analysis operation may make several GitHub calls. Reserve once
  // here rather than charging each helper independently.
  const budget = await reserveGitHubOperation(GITHUB_OPERATION_ESTIMATES.analysis, token);
  try {

  // 1. Fetch live GitHub repo metadata & official language stats in parallel
  const [meta, ghLanguages] = await Promise.all([
    getRepo(owner, repo, token),
    getRepoLanguages(owner, repo, token).catch(() => ({})),
  ]);

  // Fetch topics and license info via Octokit if available
  let topics: string[] = [];
  let licenseName: string | null = null;
  try {
    const octokit = createOctokit(token);
    const { data } = await octokit.rest.repos.get({ owner, repo });
    if (Array.isArray(data.topics)) topics = data.topics;
    licenseName = data.license?.spdx_id || data.license?.name || null;
  } catch {
    // Non-fatal if extended repo fetch fails
  }

  // 2. Resolve commit SHA and get/build AST index
  const commitSha = await resolveCommitSha(owner, repo, meta.defaultBranch, token);
  const index = await getOrBuildRepoIndex(owner, repo, commitSha, token);

  // 3. Compute lines of code & symbols across parsed files
  let totalLines = 0;
  let totalSymbols = 0;
  const fileStats: { path: string; lines: number; symbols: number; language: string }[] = [];

  for (const parsed of index.parsedFiles) {
    totalLines += parsed.lineCount;
    totalSymbols += parsed.symbols.length;
    fileStats.push({
      path: parsed.path,
      lines: parsed.lineCount,
      symbols: parsed.symbols.length,
      language: parsed.language,
    });
  }

  // Hotspots: top files sorted by lines of code
  const hotspots = [...fileStats]
    .sort((a, b) => b.lines - a.lines)
    .slice(0, 10);

  // 4. Language distribution: Prefer official GitHub Linguist data, fallback to tree detection
  const sourceLanguages: Record<string, number> =
    ghLanguages && Object.keys(ghLanguages).length > 0 ? (ghLanguages as Record<string, number>) : index.languages;

  const rawTotalBytes = Object.values(sourceLanguages).reduce((a: number, b: number) => a + Number(b), 0);
  let languageBreakdown: { name: string; percentage: number; bytes: number }[] = Object.entries(sourceLanguages).map(
    ([name, bytes]) => {
      const byteNum = Number(bytes) || 0;
      return {
        name,
        percentage: rawTotalBytes > 0 ? Math.round((byteNum / rawTotalBytes) * 1000) / 10 : 0,
        bytes: byteNum,
      };
    }
  );

  // Filter out any "unknown" entry if known languages exist
  const knownLangs = languageBreakdown.filter((l) => l.name !== "unknown");
  if (knownLangs.length > 0) {
    const knownTotal = knownLangs.reduce((sum, l) => sum + l.bytes, 0);
    languageBreakdown = knownLangs.map((l) => ({
      name: l.name,
      percentage: knownTotal > 0 ? Math.round((l.bytes / knownTotal) * 1000) / 10 : 0,
      bytes: l.bytes,
    }));
  }

  // Sort languages descending by size
  languageBreakdown.sort((a, b) => b.bytes - a.bytes);

  // 5. Multi-manifest dependency extraction
  const dependencies = extractDependencies(index.metaFiles);

  // 6. Architecture import graph topology & edges
  const graph = buildArchitectureGraph(index.tree, index.parsedFiles);

  if (graph.edges.length === 0) {
    console.info(
      `[analysis/graph] ${owner}/${repo}: Graph generated with ${graph.nodes.length} nodes and 0 edges. ` +
      `Reason: Directory bucketing grouped files under top-level folders ('${graph.nodes.map((n) => n.id).join("', '")}') ` +
      `where relative imports remain within the same bucket and cross-workspace bare specifiers (monorepos) ` +
      `are treated as external. The workspace resolver maps workspace packages and tsconfig paths to cross-package edges.`
    );
  }

  // Extract directory edges lookup for legacy/compatibility
  const directoryEdges: Record<string, Record<string, number>> = {};
  for (const edge of graph.edges) {
    if (!directoryEdges[edge.source]) directoryEdges[edge.source] = {};
    directoryEdges[edge.source]![edge.target] = edge.weight;
  }

  // 8. Repository health evaluation
  const health = evaluateRepoHealth(index.metaFiles, index.tree, licenseName);

  // 9. Optional AI architectural insights
  let aiInsights = undefined;
  if (options.includeAi) {
    aiInsights = await generateArchitecturalInsights({
      owner,
      repo,
      description: meta.description,
      primaryLanguage: meta.language,
      languages: languageBreakdown,
      structure: index.structure,
      hotspots,
      dependencies,
    });
  }

  const result: RepoAnalysisResult = {
    owner,
    repo,
    defaultBranch: meta.defaultBranch,
    description: meta.description,
    stars: meta.stars,
    forks: meta.forks,
    openIssuesCount: meta.openIssuesCount,
    sizeKb: meta.sizeKb,
    language: meta.language,
    topics,
    stats: {
      totalFiles: index.tree.length,
      linesOfCode: totalLines,
      symbolCount: totalSymbols,
      moduleCount: index.structure.length,
      dependenciesCount: dependencies.length,
    },
    languages: languageBreakdown,
    structure: index.structure,
    hotspots,
    dependencies,
    directoryEdges,
    graph,
    health,
    aiInsights,
    analyzedAt: Date.now(),
  };

  analysisCache.set(cacheKey, { data: result, timestamp: Date.now() });
  return result;
  } finally {
    await budget.refundUnused(GITHUB_OPERATION_ESTIMATES.analysis).catch(() => {});
  }
}
