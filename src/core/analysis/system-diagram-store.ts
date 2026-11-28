import { and, eq } from "drizzle-orm";
import { db } from "../db/client";
import { repoInsights } from "../db/schema";
import { llmRouter } from "../llm/router";
import { SYSTEM_DESIGN_PROMPT, SYSTEM_DESIGN_PROMPT_VERSION } from "../llm/prompts/system-design";
import { env } from "../config/env";
import { refundCounter, reserveAiExtraQuota, type QuotaReservationResult } from "../quota/quota";
import type { RepoIndex } from "../indexer/index-repo";
import {
  buildResolverContext,
  resolveAllImports,
  type FileEdge,
} from "./import-resolver";
import {
  ModelOutputSchema,
  buildSystemDiagramSkeleton,
  buildHybridSystemDiagram,
  buildSystemDiagramPromptContext,
  type EnrichedSystemDiagram,
  type SystemModelOutput,
} from "./system-diagram";

/**
 * Persistence and generation for the AI system design. Results are shared per
 * commit in repo_insights. Only the model output is stored; edge support is
 * recomputed from the persisted index so it always matches the current tree.
 */

const INSIGHT_KIND = "system_diagram";

export type SystemDiagramOutcome =
  | { status: "ok"; diagram: EnrichedSystemDiagram; cached: boolean }
  | { status: "quota"; reservation: QuotaReservationResult }
  | { status: "backend" }
  | { status: "failed"; reason: "llm" | "validation" };

/** Rebuilds file-level resolved imports from the persisted index. */
export function buildResolvedFileEdges(index: RepoIndex): FileEdge[] {
  const pathSet = new Set(index.tree.map((entry) => entry.path));
  const context = buildResolverContext(
    pathSet,
    index.workspacePackages ?? {},
    index.metaFiles ?? {}
  );
  return resolveAllImports(
    (index.parsedFiles ?? []).map((file) => ({
      path: file.path,
      language: file.language,
      imports: file.imports ?? [],
    })),
    context
  ).edges;
}

/** Validates model output against the current tree and import graph. */
export function enrichSystemDiagram(
  index: RepoIndex,
  raw: SystemModelOutput
): EnrichedSystemDiagram {
  const skeleton = buildSystemDiagramSkeleton(index);
  return buildHybridSystemDiagram({
    model: raw,
    skeleton,
    treePaths: new Set(index.tree.map((entry) => entry.path)),
    resolvedEdges: buildResolvedFileEdges(index),
    lightMode: index.mode === "light",
    extraEdges: raw.extraEdges,
    howItWorks: raw.howItWorks,
    entryPoints: raw.entryPoints,
  });
}

export async function readSystemDiagramRaw(
  owner: string,
  repo: string,
  commitSha: string
): Promise<SystemModelOutput | null> {
  try {
    const [row] = await db
      .select({ payload: repoInsights.payload })
      .from(repoInsights)
      .where(
        and(
          eq(repoInsights.owner, owner),
          eq(repoInsights.repo, repo),
          eq(repoInsights.commitSha, commitSha),
          eq(repoInsights.kind, INSIGHT_KIND)
        )
      )
      .limit(1);

    if (!row?.payload) return null;
    const rawPayload = row.payload as Record<string, unknown>;
    // Cache miss if payload has no version or version does not match prompt version
    if (typeof rawPayload !== "object" || rawPayload.version !== SYSTEM_DESIGN_PROMPT_VERSION) {
      return null;
    }
    const parsed = ModelOutputSchema.safeParse(row.payload);
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

/** Returns the cached system design enriched against the current index. */
export async function readSystemDiagram(
  owner: string,
  repo: string,
  commitSha: string,
  index: RepoIndex
): Promise<EnrichedSystemDiagram | null> {
  const raw = await readSystemDiagramRaw(owner, repo, commitSha);
  if (!raw) return null;
  const enriched = enrichSystemDiagram(index, raw);
  return enriched.components.length >= 2 ? enriched : null;
}

async function persistOutput(
  owner: string,
  repo: string,
  commitSha: string,
  output: SystemModelOutput
): Promise<void> {
  try {
    const payloadWithVersion = {
      ...output,
      version: SYSTEM_DESIGN_PROMPT_VERSION,
    };
    await db
      .insert(repoInsights)
      .values({ owner, repo, commitSha, kind: INSIGHT_KIND, payload: payloadWithVersion })
      .onConflictDoUpdate({
        target: [
          repoInsights.owner,
          repoInsights.repo,
          repoInsights.commitSha,
          repoInsights.kind,
        ],
        set: { payload: payloadWithVersion },
      });
  } catch {
    // Persistence is best effort; the response is still useful.
  }
}

export interface GenerateSystemDiagramOptions {
  owner: string;
  repo: string;
  commitSha: string;
  index: RepoIndex;
  apiKey?: string;
  signal?: AbortSignal;
  /** Optional instrumentation for scripts that report LLM request counts. */
  onLlmRequest?: () => void;
}

/** Calls the model once and persists a usable result. */
export async function generateSystemDiagramUncached(
  options: GenerateSystemDiagramOptions
): Promise<EnrichedSystemDiagram | null> {
  const { owner, repo, commitSha, index, apiKey, signal, onLlmRequest } = options;

  const compactIndex = (): RepoIndex => {
    const metaFiles = { ...(index.metaFiles ?? {}) };
    for (const key of Object.keys(metaFiles)) {
      if (/^readme(\.[^.]+)?$/i.test(key.split("/").pop() ?? "")) {
        metaFiles[key] = metaFiles[key]!.slice(0, 1200);
      }
    }
    return { ...index, metaFiles };
  };

  let lastFailure: string | null = null;
  try {
    for (const attempt of [index, compactIndex()]) {
      try {
        onLlmRequest?.();
        const response = await llmRouter.generateJson({
          model: env.GEMINI_MODEL,
          system: SYSTEM_DESIGN_PROMPT,
          user: buildSystemDiagramPromptContext(attempt),
          schema: ModelOutputSchema,
          apiKey,
          signal,
          temperature: 0.2,
          purpose: "system_design",
          maxOutputTokens: attempt === index ? 4500 : 3000,
        });

        const enriched = enrichSystemDiagram(index, response.data);
        if (enriched.components.length < 2 || enriched.edges.length === 0) {
          lastFailure = "validation";
          continue;
        }
        await persistOutput(owner, repo, commitSha, response.data);
        return enriched;
      } catch (error) {
        lastFailure = error instanceof Error ? error.message : String(error);
      }
    }
  } catch {
    return null;
  }
  if (lastFailure) console.warn(`[system-design] generation failed: ${lastFailure}`);
  return null;
}

export interface GetOrGenerateSystemDiagramOptions
  extends GenerateSystemDiagramOptions {
  actorId: string;
  ipHash: string;
}

/**
 * Returns a cached diagram for free, otherwise generates one with a single AI
 * extra unit. A failed generation refunds the reservation.
 */
export async function getOrGenerateSystemDiagram(
  options: GetOrGenerateSystemDiagramOptions
): Promise<SystemDiagramOutcome> {
  const { owner, repo, commitSha, index, actorId, ipHash, apiKey, signal } = options;

  const cached = await readSystemDiagram(owner, repo, commitSha, index);
  if (cached) return { status: "ok", diagram: cached, cached: true };

  let charged = false;
  if (!apiKey) {
    try {
      const reservation = await reserveAiExtraQuota(actorId, ipHash, 1);
      if (!reservation.allowed) return { status: "quota", reservation };
      charged = true;
    } catch {
      return { status: "backend" };
    }
  }

  const diagram = await generateSystemDiagramUncached({
    owner,
    repo,
    commitSha,
    index,
    apiKey,
    signal,
  });

  if (!diagram) {
    if (charged) {
      await refundCounter(actorId, "aiextras", 1, ipHash).catch(() => {});
    }
    return { status: "failed", reason: "llm" };
  }

  return { status: "ok", diagram, cached: false };
}
