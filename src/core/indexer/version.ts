/**
 * Replore — Indexer Version.
 * Bump this version whenever the indexer's output format or deterministic analysis changes.
 * Rows with older versions are automatically rebuilt in the same repo slot upon next access.
 *
 * History:
 *   - Version 1: Initial baseline (AST parser, LOC, stack detection, graph).
 *   - Version 2: Plan-first extraction, declared workspaces, test-edge exclusion.
 *   - Version 3: Workspace subpath resolution, Python relative import resolution, test package graph exclusion.
 *   - Version 4: Distinct file-pair edge weights, distinct sample pairs, and distinct importer in-degree accounting.
 *   - Version 5: Start-reading excludes benchmark/example/doc/script paths and always lists the root README when present.
 *   - Version 6: Tree entries carry Git modes; README symlinks resolve to in-repo targets.
 *   - Version 10: Peripheral tokens include devtools/testing/mocks; locales stay in-library;
 *     react-devtools-* packages collapse to one graph family.
 */
export const INDEX_VERSION = 10;

