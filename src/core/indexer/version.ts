/**
 * Replore — Indexer Version.
 * Bump this version whenever the indexer's output format or deterministic analysis changes.
 * Spec §8.1 step 4: "A ready row with an older version is rebuilt (same repo slot);
 * bump INDEX_VERSION whenever the indexer's output changes."
 *
 * History:
 *   - Version 1: Phase 4 baseline (AST parser, LOC, stack detection, graph).
 *   - Version 2: Phase 4.1 (plan-first extraction, declared workspaces, test-edge exclusion).
 */
export const INDEX_VERSION = 2;

