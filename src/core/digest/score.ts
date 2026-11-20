/**
 * Deterministic file scoring for token-budget digests.
 * Weights are named constants so their effect is testable.
 */

export const SCORE_WEIGHTS = {
  importInDegree: 3,
  entryPoint: 2,
  topLevelDoc: 2,
  symbolCount: 1,
  depthPenalty: 0.5,
  tokenPenalty: 1,
} as const;

export interface ScoreInput {
  importInDegree: number;
  isEntryPoint: boolean;
  isTopLevelDoc: boolean;
  symbolCount: number;
  depth: number;
  estimatedTokens: number;
}

export interface ScoreMaxima {
  importInDegree: number;
  symbolCount: number;
  depth: number;
  estimatedTokens: number;
}

function normalise(value: number, max: number): number {
  if (max <= 0) return 0;
  return Math.min(1, Math.max(0, value / max));
}

/** Exact token estimate used everywhere a token count is shown. */
export function estimateTokens(chars: number): number {
  return Math.ceil(Math.max(0, chars) / 4);
}

/** Score in roughly [0, 9]; higher means more useful to include. */
export function scoreFile(input: ScoreInput, maxima: ScoreMaxima): number {
  const importScore =
    SCORE_WEIGHTS.importInDegree * normalise(input.importInDegree, maxima.importInDegree);
  const entryScore = input.isEntryPoint ? SCORE_WEIGHTS.entryPoint : 0;
  const docScore = input.isTopLevelDoc ? SCORE_WEIGHTS.topLevelDoc : 0;
  const symbolScore =
    SCORE_WEIGHTS.symbolCount * normalise(input.symbolCount, maxima.symbolCount);
  const depthScore = SCORE_WEIGHTS.depthPenalty * normalise(input.depth, maxima.depth);
  const tokenScore =
    SCORE_WEIGHTS.tokenPenalty * normalise(input.estimatedTokens, maxima.estimatedTokens);

  return importScore + entryScore + docScore + symbolScore - depthScore - tokenScore;
}

/** Greedy ordering signal: score per estimated token. */
export function scoreDensity(score: number, estimatedTokens: number): number {
  return score / Math.max(1, estimatedTokens);
}
