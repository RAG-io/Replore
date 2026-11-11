import yaml from "yaml";
import picomatch from "picomatch";
import { env } from "../config/env";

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

const MAX_PACKAGE_BYTES = 64 * 1024;
const MAX_FALLBACK_DEPTH = 3;

export function directoryFor(path: string): string {
  const lastSlash = path.lastIndexOf("/");
  return lastSlash === -1 ? "" : path.slice(0, lastSlash);
}

export function depthFor(path: string): number {
  const directory = directoryFor(path);
  return directory ? directory.split("/").length : 0;
}

function dependencyNames(value: unknown): string[] {
  if (!value || typeof value !== "object" || Array.isArray(value)) return [];
  return Object.keys(value as Record<string, unknown>).sort((a, b) => a.localeCompare(b));
}

/**
 * Normalizes a workspace glob pattern to match package.json paths.
 * E.g.: "packages/*" -> "packages/* /package.json"
 */
export function normalizeWorkspaceGlob(pattern: string): string {
  const trimmed = pattern.trim().replace(/\\/g, "/");
  const isNegated = trimmed.startsWith("!");
  const body = isNegated ? trimmed.slice(1) : trimmed;

  let normalizedBody: string;
  if (body.endsWith("/package.json") || body.endsWith("package.json")) {
    normalizedBody = body;
  } else {
    const cleaned = body.replace(/\/+$/, "");
    normalizedBody = `${cleaned}/package.json`;
  }

  return isNegated ? `!${normalizedBody}` : normalizedBody;
}

/**
 * Extracts declared workspace globs from root package.json, pnpm-workspace.yaml, or lerna.json.
 * Returns null if no declarations found.
 */
export function parseDeclaredWorkspacePatterns(
  rootPackageJson?: string | null,
  pnpmWorkspaceYaml?: string | null,
  lernaJson?: string | null
): string[] | null {
  const patterns: string[] = [];

  // 1. Root package.json "workspaces" (array or { packages })
  if (rootPackageJson) {
    try {
      const parsed: unknown = JSON.parse(rootPackageJson);
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
        const pkg = parsed as Record<string, unknown>;
        if (Array.isArray(pkg.workspaces)) {
          for (const item of pkg.workspaces) {
            if (typeof item === "string" && item.trim()) patterns.push(item.trim());
          }
        } else if (
          pkg.workspaces &&
          typeof pkg.workspaces === "object" &&
          Array.isArray((pkg.workspaces as Record<string, unknown>).packages)
        ) {
          const list = (pkg.workspaces as { packages: unknown[] }).packages;
          for (const item of list) {
            if (typeof item === "string" && item.trim()) patterns.push(item.trim());
          }
        }
      }
    } catch {
      // ignore JSON parse error in malformed root package.json
    }
  }

  // 2. pnpm-workspace.yaml "packages"
  if (pnpmWorkspaceYaml) {
    try {
      const parsed: unknown = yaml.parse(pnpmWorkspaceYaml);
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
        const pnpmObj = parsed as Record<string, unknown>;
        if (Array.isArray(pnpmObj.packages)) {
          for (const item of pnpmObj.packages) {
            if (typeof item === "string" && item.trim()) patterns.push(item.trim());
          }
        }
      }
    } catch {
      // ignore YAML parse error
    }
  }

  // 3. lerna.json "packages"
  if (lernaJson) {
    try {
      const parsed: unknown = JSON.parse(lernaJson);
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
        const lernaObj = parsed as Record<string, unknown>;
        if (Array.isArray(lernaObj.packages)) {
          for (const item of lernaObj.packages) {
            if (typeof item === "string" && item.trim()) patterns.push(item.trim());
          }
        }
      }
    } catch {
      // ignore JSON parse error
    }
  }

  return patterns.length > 0 ? patterns : null;
}

/**
 * Checks if a directory is excluded in fallback manifest discovery.
 * Spec 8.1 step 8: excluding fixtures, examples, test*, docs and node_modules.
 */
export function isExcludedFallbackDirectory(dir: string): boolean {
  if (!dir) return false;
  const segments = dir.toLowerCase().split("/");
  for (const seg of segments) {
    if (
      seg === "fixtures" ||
      seg === "fixture" ||
      seg === "examples" ||
      seg === "example" ||
      seg.startsWith("test") ||
      seg === "__tests__" ||
      seg === "docs" ||
      seg === "documentation" ||
      seg === "node_modules"
    ) {
      return true;
    }
  }
  return false;
}

/**
 * Plans workspace manifest paths from declared patterns or fallback discovery.
 * Returns sorted list of matching manifest paths capped at maxManifests.
 */
export function planWorkspaceManifestPaths(
  treePaths: string[],
  declaredPatterns: string[] | null,
  maxManifests: number = env.MAX_WORKSPACE_MANIFESTS
): { manifestPaths: string[]; declared: boolean } {
  // Only consider package.json files that are NOT the root package.json
  const candidatePaths = treePaths.filter(
    (p) => p.endsWith("/package.json") && !p.startsWith("/")
  );

  if (declaredPatterns && declaredPatterns.length > 0) {
    const normalizedGlobs = declaredPatterns.map(normalizeWorkspaceGlob);
    const matcher = picomatch(normalizedGlobs, { dot: true });
    const matched = candidatePaths
      .filter((p) => matcher(p))
      .sort((a, b) => a.localeCompare(b))
      .slice(0, maxManifests);
    return { manifestPaths: matched, declared: true };
  }

  // Fallback: depth <= 3, excluding fixtures, examples, test*, docs, node_modules
  const fallbackMatched = candidatePaths
    .filter((p) => {
      const dir = directoryFor(p);
      const depth = depthFor(p);
      if (depth > MAX_FALLBACK_DEPTH) return false;
      if (isExcludedFallbackDirectory(dir)) return false;
      return true;
    })
    .sort((a, b) => a.localeCompare(b))
    .slice(0, maxManifests);

  return { manifestPaths: fallbackMatched, declared: false };
}

/**
 * Collects workspace packages from extracted manifest contents.
 * Evaluates package names and dependency names.
 */
export function collectWorkspacePackages(
  inputs: readonly WorkspacePackageInput[],
  maxManifests: number = env.MAX_WORKSPACE_MANIFESTS
): WorkspacePackagesResult {
  const packages: Record<string, string> = {};
  const manifests: Record<string, WorkspacePackageInfo> = {};
  let seen = 0;

  for (const input of inputs) {
    if (seen >= maxManifests) break;
    if (
      !input.path.endsWith("package.json") ||
      input.content.length > MAX_PACKAGE_BYTES ||
      depthFor(input.path) > MAX_FALLBACK_DEPTH
    ) {
      continue;
    }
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

export const WORKSPACE_PACKAGE_LIMITS = {
  get MAX_PACKAGE_FILES() {
    return env.MAX_WORKSPACE_MANIFESTS;
  },
  MAX_PACKAGE_BYTES,
  MAX_DEPTH: MAX_FALLBACK_DEPTH,
} as const;
