/**
 * Replore — Indexer Version.
 * Bump this version whenever the indexer's output format or deterministic analysis changes.
 * Rows with older versions are automatically rebuilt in the same repo slot upon next access.
 *
 * History:
 *   - Version 1: Initial baseline (AST parser, LOC, stack detection, graph).
 *   - Version 2: Plan-first extraction, declared workspaces, test-edge exclusion.
 */
export const INDEX_VERSION = 2;

