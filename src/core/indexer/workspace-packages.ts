export interface WorkspacePackageInput {
  path: string;
  content: string;
}

export interface WorkspacePackageInfo {
  directory: string;
  dependencyNames: string[];
}

export interface WorkspacePackagesResult {
  packages: Record<string, string>;
  manifests: Record<string, WorkspacePackageInfo>;
}

const MAX_PACKAGE_FILES = 30;
const MAX_PACKAGE_BYTES = 64 * 1024;
const MAX_DEPTH = 3;

function directoryFor(path: string): string {
  const lastSlash = path.lastIndexOf("/");
  return lastSlash === -1 ? "" : path.slice(0, lastSlash);
}

function depthFor(path: string): number {
  const directory = directoryFor(path);
  return directory ? directory.split("/").length : 0;
}

function dependencyNames(value: unknown): string[] {
  if (!value || typeof value !== "object" || Array.isArray(value)) return [];
  return Object.keys(value as Record<string, unknown>).sort((a, b) => a.localeCompare(b));
}

/**
 * Finds a bounded set of workspace manifests from archive files. The raw
 * dependency names are retained for deterministic stack detection later.
 */
export function collectWorkspacePackages(inputs: readonly WorkspacePackageInput[]): WorkspacePackagesResult {
  const packages: Record<string, string> = {};
  const manifests: Record<string, WorkspacePackageInfo> = {};
  let seen = 0;

  for (const input of inputs) {
    if (seen >= MAX_PACKAGE_FILES || !input.path.endsWith("package.json") || input.content.length > MAX_PACKAGE_BYTES || depthFor(input.path) > MAX_DEPTH) continue;
    seen++;
    try {
      const parsed: unknown = JSON.parse(input.content);
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) continue;
      const pkg = parsed as Record<string, unknown>;
      if (typeof pkg.name !== "string" || !pkg.name.trim()) continue;
      const names = new Set<string>();
      for (const field of ["dependencies", "devDependencies", "peerDependencies", "optionalDependencies"]) {
        for (const name of dependencyNames(pkg[field])) names.add(name);
      }
      const name = pkg.name.trim();
      const directory = directoryFor(input.path);
      packages[name] = directory;
      manifests[name] = { directory, dependencyNames: [...names].sort((a, b) => a.localeCompare(b)) };
    } catch {
      // A malformed nested manifest must not fail the repository index.
    }
  }
  return { packages, manifests };
}

export const WORKSPACE_PACKAGE_LIMITS = { MAX_PACKAGE_FILES, MAX_PACKAGE_BYTES, MAX_DEPTH } as const;
