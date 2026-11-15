/**
 * Replore — Import resolver.
 * Resolves each file's imports to repo-relative paths or classifies as external.
 *
 * Supported:
 *   - TS/JS: relative (exact, extensions, /index.*), tsconfig/jsconfig aliases,
 *     workspace package bare specifiers, .js→.ts ESM convention.
 *   - Python: absolute and relative imports with level.
 *   - Go: best effort via go.mod module prefix.
 * Never draws unresolved imports.
 */

import { isTestPath } from "../indexer/filters";

/** Raw import record from the parser. */
export interface RawImport {
  spec: string;    // the import specifier as written
  level?: number;  // Python relative level (number of leading dots)
}

/** Resolved output for one import. */
export type ResolvedImport =
  | { kind: "internal"; toPath: string }
  | { kind: "external"; packageName: string }
  | { kind: "unresolved" };

/** tsconfig/jsconfig path aliases: { aliasPrefix → [replacement, ...] } */
export type PathAliases = Record<string, string[]>;

export interface ResolverContext {
  /** Set of all file paths in the repo (from tree). */
  pathSet: Set<string>;
  /** workspace packages: package name → directory */
  workspacePackages: Record<string, string>;
  /** tsconfig/jsconfig baseUrl (relative to repo root) */
  baseUrl?: string;
  /** tsconfig/jsconfig paths aliases */
  aliases: PathAliases;
  /** Go module name from go.mod */
  goModuleName?: string;
  /** Python source roots (directories containing __init__.py or src/) */
  pythonSourceRoots: string[];
}

const TS_EXTENSIONS = [".ts", ".tsx", ".js", ".jsx", ".mjs", ".cjs", ".json"];

/**
 * Try to resolve a file path (without extension or index) in the pathSet.
 * Returns the matched path or null.
 */
function tryResolve(candidate: string, pathSet: Set<string>): string | null {
  // Exact match
  if (pathSet.has(candidate)) return candidate;

  // Try known extensions
  for (const ext of TS_EXTENSIONS) {
    const p = candidate + ext;
    if (pathSet.has(p)) return p;
  }

  // Try index file
  for (const ext of TS_EXTENSIONS) {
    const p = candidate + "/index" + ext;
    if (pathSet.has(p)) return p;
  }

  return null;
}

/** Resolve .js → .ts / .tsx convention (TypeScript ESM). */
function tryJsToTs(specPath: string, pathSet: Set<string>): string | null {
  if (!specPath.endsWith(".js") && !specPath.endsWith(".mjs")) return null;
  const base = specPath.replace(/\.(m?js)$/, "");
  if (pathSet.has(base + ".ts")) return base + ".ts";
  if (pathSet.has(base + ".tsx")) return base + ".tsx";
  return null;
}

/** Join path segments and normalise (resolve ..). */
function joinPath(dir: string, rel: string): string {
  const joined = dir ? dir + "/" + rel : rel;
  const parts: string[] = [];
  for (const seg of joined.split("/")) {
    if (seg === "..") parts.pop();
    else if (seg !== ".") parts.push(seg);
  }
  return parts.join("/");
}

/** Extract the bare package name from an import specifier. */
function packageNameFromSpec(spec: string): string {
  if (spec.startsWith("@")) {
    return spec.split("/").slice(0, 2).join("/");
  }
  return spec.split("/")[0] ?? spec;
}

/**
 * Match a specifier to a declared workspace package.
 * Matches by package name or by workspace directory basename.
 */
function findWorkspacePackage(
  spec: string,
  workspacePackages: Record<string, string>
): { pkgName: string; pkgDir: string; subPath: string } | null {
  const pkgName = packageNameFromSpec(spec);
  if (pkgName in workspacePackages) {
    const pkgDir = workspacePackages[pkgName]!;
    const subPath = spec.length > pkgName.length ? spec.slice(pkgName.length + 1) : "";
    return { pkgName, pkgDir, subPath };
  }

  // Also check if first path segment matches any workspace package directory basename
  const firstSeg = spec.startsWith("@") ? spec.split("/").slice(0, 2).join("/") : spec.split("/")[0] ?? "";
  for (const [name, dir] of Object.entries(workspacePackages)) {
    const dirBasename = dir.includes("/") ? dir.slice(dir.lastIndexOf("/") + 1) : dir;
    if (dirBasename === firstSeg) {
      const subPath = spec.length > firstSeg.length ? spec.slice(firstSeg.length + 1) : "";
      return { pkgName: name, pkgDir: dir, subPath };
    }
  }

  return null;
}

/** Resolve a TS/JS import. */
function resolveJsTs(
  fromFile: string,
  spec: string,
  ctx: ResolverContext
): ResolvedImport {
  const fromDir = fromFile.includes("/") ? fromFile.slice(0, fromFile.lastIndexOf("/")) : "";

  // 1. Relative imports
  if (spec.startsWith(".")) {
    const rawJoined = joinPath(fromDir, spec);
    const resolved =
      tryJsToTs(rawJoined, ctx.pathSet) ??
      tryResolve(rawJoined, ctx.pathSet);
    if (resolved) return { kind: "internal", toPath: resolved };
    return { kind: "unresolved" };
  }

  // 2. tsconfig paths aliases
  for (const [alias, replacements] of Object.entries(ctx.aliases)) {
    const isWildcard = alias.endsWith("/*");
    const prefix = isWildcard ? alias.slice(0, -1) : alias;
    if (isWildcard ? spec.startsWith(prefix) : spec === alias) {
      const suffix = isWildcard ? spec.slice(prefix.length) : "";
      for (const rep of replacements) {
        const repBase = rep.endsWith("/*") ? rep.slice(0, -1) : rep;
        const candidate = joinPath(ctx.baseUrl ?? "", repBase + suffix);
        const resolved = tryResolve(candidate, ctx.pathSet);
        if (resolved) return { kind: "internal", toPath: resolved };
      }
    }
  }

  // 3. baseUrl bare imports
  if (ctx.baseUrl) {
    const candidate = joinPath(ctx.baseUrl, spec);
    const resolved = tryResolve(candidate, ctx.pathSet);
    if (resolved) return { kind: "internal", toPath: resolved };
  }

  // 4. Workspace packages
  const wsPkg = findWorkspacePackage(spec, ctx.workspacePackages);
  if (wsPkg) {
    const { pkgName, pkgDir, subPath } = wsPkg;
    if (!subPath) {
      // Try conventional package entry files
      for (const tryPath of [
        `${pkgDir}/index`,
        `${pkgDir}/src/index`,
        `${pkgDir}/${pkgName}`,
        `${pkgDir}/src/${pkgName}`,
        `${pkgDir}/main`,
        `${pkgDir}/src/main`,
      ]) {
        const resolved = tryResolve(tryPath, ctx.pathSet) ?? tryJsToTs(tryPath, ctx.pathSet);
        if (resolved) return { kind: "internal", toPath: resolved };
      }
      // If any source file exists in pkgDir, pick the root or index
      for (const p of ctx.pathSet) {
        if (p.startsWith(pkgDir + "/")) {
          return { kind: "internal", toPath: p };
        }
      }
      if (pkgDir && ctx.pathSet.has(pkgDir)) return { kind: "internal", toPath: pkgDir };
      return { kind: "unresolved" };
    } else {
      // Rule: a bare specifier equal to or under a workspace package name must resolve to a file inside that package directory.
      // Try the subpath as given, then <pkgdir>/<subpath>, then <pkgdir>/src/<subpath>, each with extensions and /index.
      const asGiven = tryResolve(subPath, ctx.pathSet) ?? tryJsToTs(subPath, ctx.pathSet);
      if (asGiven && (asGiven.startsWith(pkgDir + "/") || asGiven === pkgDir || !pkgDir)) {
        return { kind: "internal", toPath: asGiven };
      }

      const candidate = joinPath(pkgDir, subPath);
      const resolved = tryResolve(candidate, ctx.pathSet) ?? tryJsToTs(candidate, ctx.pathSet);
      if (resolved) return { kind: "internal", toPath: resolved };

      const srcCandidate = joinPath(pkgDir ? pkgDir + "/src" : "src", subPath);
      const srcResolved = tryResolve(srcCandidate, ctx.pathSet) ?? tryJsToTs(srcCandidate, ctx.pathSet);
      if (srcResolved) return { kind: "internal", toPath: srcResolved };

      return { kind: "unresolved" };
    }
  }

  // 5. Check packages/ prefix for monorepo internal aliases (e.g. shared/... in facebook/react)
  const underPackages =
    tryResolve("packages/" + spec, ctx.pathSet) ??
    tryJsToTs("packages/" + spec, ctx.pathSet);
  if (underPackages) return { kind: "internal", toPath: underPackages };

  const underPackagesSrc =
    tryResolve("packages/" + spec.replace(/^([^/]+)\//, "$1/src/"), ctx.pathSet) ??
    tryJsToTs("packages/" + spec.replace(/^([^/]+)\//, "$1/src/"), ctx.pathSet);
  if (underPackagesSrc) return { kind: "internal", toPath: underPackagesSrc };

  // 6. External
  const pkgName = packageNameFromSpec(spec);
  return { kind: "external", packageName: pkgName };
}

/** Resolve a Python import. */
function resolvePython(
  fromFile: string,
  spec: string,
  level: number,
  ctx: ResolverContext
): ResolvedImport {
  const fromDir = fromFile.includes("/") ? fromFile.slice(0, fromFile.lastIndexOf("/")) : "";

  if (level > 0) {
    // Relative import: go up `level` directories
    const parts = fromDir ? fromDir.split("/") : [];
    const upDir = parts.slice(0, Math.max(0, parts.length - (level - 1))).join("/");
    if (spec) {
      const modPath = spec.replace(/\./g, "/");
      const candidates = [
        `${upDir}/${modPath}.py`,
        `${upDir}/${modPath}/__init__.py`,
      ];
      if (modPath.includes("/")) {
        const shorter = modPath.slice(0, modPath.lastIndexOf("/"));
        candidates.push(`${upDir}/${shorter}.py`, `${upDir}/${shorter}/__init__.py`);
      }
      for (const c of candidates) {
        const normalised = c.replace(/^\//, "");
        if (ctx.pathSet.has(normalised)) return { kind: "internal", toPath: normalised };
      }
      // If symbol import from __init__.py (e.g. from . import x where x is inside __init__.py)
      const initPath = `${upDir}/__init__.py`.replace(/^\//, "");
      if (ctx.pathSet.has(initPath)) return { kind: "internal", toPath: initPath };
    } else {
      const initPath = `${upDir}/__init__.py`.replace(/^\//, "");
      if (ctx.pathSet.has(initPath)) return { kind: "internal", toPath: initPath };
    }
    return { kind: "unresolved" };
  }

  // Absolute import
  const modPath = spec.replace(/\./g, "/");
  const roots = ["", ...ctx.pythonSourceRoots];
  for (const root of roots) {
    const prefix = root ? root + "/" : "";
    const candidates = [
      `${prefix}${modPath}.py`,
      `${prefix}${modPath}/__init__.py`,
    ];
    if (modPath.includes("/")) {
      const shorter = modPath.slice(0, modPath.lastIndexOf("/"));
      candidates.push(`${prefix}${shorter}.py`, `${prefix}${shorter}/__init__.py`);
    }
    for (const c of candidates) {
      if (ctx.pathSet.has(c)) return { kind: "internal", toPath: c };
    }
  }

  // External (includes stdlib)
  return { kind: "external", packageName: spec.split(".")[0] ?? spec };
}

/** Resolve a Go import. */
function resolveGo(
  _fromFile: string,
  spec: string,
  ctx: ResolverContext
): ResolvedImport {
  if (ctx.goModuleName && spec.startsWith(ctx.goModuleName)) {
    const sub = spec.slice(ctx.goModuleName.length).replace(/^\//, "");
    if (ctx.pathSet.has(sub)) return { kind: "internal", toPath: sub };
    // Best-effort: return the directory if it exists
    const files = [...ctx.pathSet].filter((p) => p.startsWith(sub + "/"));
    if (files.length > 0) return { kind: "internal", toPath: sub };
  }
  return { kind: "external", packageName: spec };
}

/**
 * Parse tsconfig/jsconfig JSON (comment + trailing-comma tolerant).
 * Returns { baseUrl, aliases }.
 */
export function parseTsConfig(content: string): { baseUrl?: string; aliases: PathAliases } {
  try {
    // Strip single-line and multi-line comments and trailing commas
    const stripped = content
      .replace(/\/\/[^\n]*/g, "")
      .replace(/\/\*[\s\S]*?\*\//g, "")
      .replace(/,(\s*[}\]])/g, "$1");
    const parsed = JSON.parse(stripped) as Record<string, unknown>;
    const opts = parsed.compilerOptions as Record<string, unknown> | undefined;
    if (!opts) return { aliases: {} };
    const baseUrl = typeof opts.baseUrl === "string" ? opts.baseUrl : undefined;
    const paths = (opts.paths ?? {}) as Record<string, string[]>;
    // Normalise baseUrl: strip leading ./ 
    const normalizedBaseUrl = baseUrl?.replace(/^\.\//, "") || undefined;
    return { baseUrl: normalizedBaseUrl, aliases: paths };
  } catch {
    return { aliases: {} };
  }
}

/**
 * Detect Python source roots: directories that contain __init__.py
 * or conventional src/, lib/ directories.
 */
export function detectPythonSourceRoots(pathSet: Set<string>): string[] {
  const roots = new Set<string>();
  for (const p of pathSet) {
    if (p.endsWith("/__init__.py")) {
      const dir = p.slice(0, p.lastIndexOf("/"));
      const parentDir = dir.includes("/") ? dir.slice(0, dir.lastIndexOf("/")) : "";
      roots.add(parentDir);
    }
  }
  if ([...pathSet].some((p) => p.startsWith("src/"))) roots.add("src");
  if ([...pathSet].some((p) => p.startsWith("lib/"))) roots.add("lib");
  return [...roots].filter((r) => r !== "");
}

/** Build a resolver context from the index. */
export function buildResolverContext(
  pathSet: Set<string> | { path: string }[],
  workspacePackages: Record<string, string> = {},
  metaFiles: Record<string, string> = {}
): ResolverContext {
  const actualPathSet =
    pathSet instanceof Set
      ? pathSet
      : new Set(pathSet.map((item) => (typeof item === "string" ? item : item.path)));

  let baseUrl: string | undefined;
  let aliases: PathAliases = {};

  const safeMeta = metaFiles || {};
  for (const configPath of ["tsconfig.json", "jsconfig.json"]) {
    if (safeMeta[configPath]) {
      const parsed = parseTsConfig(safeMeta[configPath]!);
      if (parsed.baseUrl) baseUrl = parsed.baseUrl;
      if (Object.keys(parsed.aliases).length > 0) aliases = parsed.aliases;
      break;
    }
  }

  let goModuleName: string | undefined;
  if (safeMeta["go.mod"]) {
    const moduleMatch = safeMeta["go.mod"]!.match(/^module\s+(\S+)/m);
    if (moduleMatch?.[1]) goModuleName = moduleMatch[1];
  }

  return {
    pathSet: actualPathSet,
    workspacePackages: workspacePackages || {},
    baseUrl,
    aliases,
    goModuleName,
    pythonSourceRoots: detectPythonSourceRoots(actualPathSet),
  };
}

/** Resolve one import for a given file. */
export function resolveImport(
  fromFile: string,
  imp: RawImport | string,
  language: string,
  ctx: ResolverContext
): ResolvedImport {
  const rawImp: RawImport = typeof imp === "string" ? { spec: imp } : imp;
  const spec = (rawImp.spec || "").trim();
  if (!spec) return { kind: "unresolved" };

  if (language === "TypeScript" || language === "JavaScript") {
    return resolveJsTs(fromFile, spec, ctx);
  }
  if (language === "Python") {
    let level = rawImp.level ?? 0;
    let cleanSpec = spec;
    if (level === 0 && spec.startsWith(".")) {
      const dotMatch = spec.match(/^(\.+)(.*)/);
      if (dotMatch && dotMatch[1]) {
        level = dotMatch[1].length;
        cleanSpec = dotMatch[2] || "";
      }
    }
    return resolvePython(fromFile, cleanSpec, level, ctx);
  }
  if (language === "Go") {
    return resolveGo(fromFile, spec, ctx);
  }
  // Other languages: unresolved
  return { kind: "unresolved" };
}

/** File-level edge. */
export interface FileEdge {
  fromPath: string;
  toPath: string;
}

/** Summary of resolved imports across all files. */
export interface PythonRelativeStats {
  resolved: number;
  unresolved: number;
}

export interface ResolvedImports {
  edges: FileEdge[];
  unresolvedCount: number;
  unresolvedPrefixes?: Record<string, number>;
  externalModules: Map<string, number>; // packageName → distinct importing files count
  pythonRelativeStats?: PythonRelativeStats;
}

/**
 * Resolve all imports across the parsed files.
 */
export function resolveAllImports(
  parsedFiles: Array<{ path: string; language: string; imports: string[] | RawImport[] }>,
  ctx: ResolverContext
): ResolvedImports {
  const edges: FileEdge[] = [];
  const seenEdgeKeys = new Set<string>();
  let unresolvedCount = 0;
  const unresolvedPrefixCounts = new Map<string, number>();
  const externalFiles = new Map<string, Set<string>>(); // pkg → Set<fromPath>
  let pythonRelResolved = 0;
  let pythonRelUnresolved = 0;
  let hasPython = false;

  for (const file of parsedFiles) {
    // Test files never create edges and do not contribute to in-degree.
    if (isTestPath(file.path)) continue;
    const isPy = file.language === "Python";
    if (isPy) hasPython = true;

    for (const rawImp of file.imports) {
      const imp: RawImport = typeof rawImp === "string" ? { spec: rawImp } : rawImp;
      const spec = imp.spec.trim();
      if (!spec) continue;

      const isPyRel = isPy && ((imp.level !== undefined && imp.level > 0) || spec.startsWith("."));
      const result = resolveImport(file.path, imp, file.language, ctx);

      if (result.kind === "internal") {
        if (isPyRel) pythonRelResolved++;
        // Skip self-edges and edges pointing to test files
        if (result.toPath !== file.path && !isTestPath(result.toPath)) {
          const edgeKey = `${file.path}→${result.toPath}`;
          if (!seenEdgeKeys.has(edgeKey)) {
            seenEdgeKeys.add(edgeKey);
            edges.push({ fromPath: file.path, toPath: result.toPath });
          }
        }
      } else if (result.kind === "external") {
        const set = externalFiles.get(result.packageName) ?? new Set();
        set.add(file.path);
        externalFiles.set(result.packageName, set);
      } else {
        unresolvedCount++;
        if (isPyRel) pythonRelUnresolved++;
        const prefix = spec.startsWith("@")
          ? spec.split("/").slice(0, 2).join("/")
          : (spec.split("/")[0] ?? spec);
        unresolvedPrefixCounts.set(prefix, (unresolvedPrefixCounts.get(prefix) ?? 0) + 1);
      }
    }
  }

  const externalModules = new Map<string, number>();
  for (const [pkg, files] of externalFiles) {
    externalModules.set(pkg, files.size);
  }

  const sortedUnresolved = [...unresolvedPrefixCounts.entries()].sort((a, b) => b[1] - a[1]);
  const unresolvedPrefixes = Object.fromEntries(sortedUnresolved);

  const pythonRelativeStats: PythonRelativeStats | undefined = hasPython
    ? { resolved: pythonRelResolved, unresolved: pythonRelUnresolved }
    : undefined;

  return {
    edges,
    unresolvedCount,
    unresolvedPrefixes,
    externalModules,
    pythonRelativeStats,
  };
}

