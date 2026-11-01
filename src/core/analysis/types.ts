export type Ecosystem =
  | "npm"
  | "PyPI"
  | "crates.io"
  | "Go"
  | "RubyGems"
  | "Packagist"
  | "unknown";

export interface DependencyItem {
  name: string;
  version: string;
  ecosystem: Ecosystem;
  type: "runtime" | "dev" | "peer";
}



export interface ArchitectureGraphNode {
  id: string; // e.g. "src/core", "components", "root"
  label: string;
  fileCount: number;
  lines: number;
  isCore?: boolean;
  x?: number;
  y?: number;
}

export interface ArchitectureGraphEdge {
  source: string;
  target: string;
  weight: number;
}

export interface ArchitectureGraph {
  nodes: ArchitectureGraphNode[];
  edges: ArchitectureGraphEdge[];
}

export interface RepoHealthCheck {
  hasReadme: boolean;
  hasContributing: boolean;
  hasLicense: boolean;
  hasSecurity: boolean;
  hasCi: boolean;
  licenseName: string | null;
  healthScore: number; // 0 - 100
  checks: {
    id: string;
    label: string;
    passed: boolean;
    importance: "high" | "medium" | "low";
  }[];
}

export interface AiArchitecturalInsights {
  architecturalStyle: string;
  coreModules: { name: string; purpose: string }[];
  keyDataFlow: string;
  recommendedContributionAreas: string[];
  summary: string;
}

export interface RepoAnalysisResult {
  owner: string;
  repo: string;
  defaultBranch: string;
  description: string | null;
  stars: number;
  forks: number;
  openIssuesCount: number;
  sizeKb: number;
  language: string | null;
  topics: string[];
  stats: {
    totalFiles: number;
    linesOfCode: number;
    symbolCount: number;
    moduleCount: number;
    dependenciesCount: number;
  };
  languages: {
    name: string;
    percentage: number;
    bytes: number;
  }[];
  structure: {
    directory: string;
    moduleCount: number;
  }[];
  hotspots: {
    path: string;
    lines: number;
    symbols: number;
    language: string;
  }[];
  dependencies: DependencyItem[];
  directoryEdges: Record<string, Record<string, number>>;
  graph: ArchitectureGraph;
  health: RepoHealthCheck;
  aiInsights?: AiArchitecturalInsights;
  analyzedAt: number;
}
