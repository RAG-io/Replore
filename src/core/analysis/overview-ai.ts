import { z } from "zod";
import { and, eq } from "drizzle-orm";
import { db } from "../db/client";
import { repoInsights } from "../db/schema";
import { llmRouter } from "../llm/router";
import { OVERVIEW_AI_SYSTEM_PROMPT } from "../llm/prompts/overview";
import { env } from "../config/env";
import { reserveAiExtraQuota } from "../quota/quota";
import type { RepoIndex } from "../indexer/index-repo";

export const OverviewAiOutputSchema = z.object({
  summary: z.string().max(600),
  key_areas: z
    .array(
      z.object({
        name: z.string().optional(),
        path: z.string(),
        description: z.string().max(140),
      })
    )
    .max(6),
});

export type OverviewAiOutput = z.infer<typeof OverviewAiOutputSchema>;

export interface OverviewAiResult {
  summary: string;
  keyAreas: { name?: string; path: string; description: string }[];
}

export interface GetOrGenerateOverviewAiOptions {
  owner: string;
  repo: string;
  commitSha: string;
  index: RepoIndex;
  actorId?: string;
  ipHash?: string;
  apiKey?: string;
  signal?: AbortSignal;
}

/** Reads the shared overview_ai insight for an exact commit. */
export async function readOverviewAiCache(
  owner: string,
  repo: string,
  commitSha: string
): Promise<OverviewAiResult | null> {
  try {
    const [cached] = await db
      .select()
      .from(repoInsights)
      .where(
        and(
          eq(repoInsights.owner, owner),
          eq(repoInsights.repo, repo),
          eq(repoInsights.commitSha, commitSha),
          eq(repoInsights.kind, "overview_ai")
        )
      )
      .limit(1);

    if (!cached?.payload) return null;
    const payload = cached.payload as {
      summary?: string;
      keyAreas?: { name?: string; path: string; description: string }[];
    };
    if (typeof payload.summary === "string" && Array.isArray(payload.keyAreas)) {
      return { summary: payload.summary, keyAreas: payload.keyAreas };
    }
    return null;
  } catch {
    return null;
  }
}

/**
 * Returns deterministic overview fallback when LLM is unavailable or quota is exceeded.
 */
export function getDeterministicOverviewFallback(index: RepoIndex): OverviewAiResult {
  const readme = Object.entries(index.metaFiles).find(([k]) =>
    /^readme(\..+)?$/i.test(k)
  )?.[1];

  const topDirs = (index.structure || []).slice(0, 6).map((s) => ({
    path: s.directory,
    description: `${s.moduleCount} modules / files`,
  }));

  const cleanSummary = readme
    ? readme
        .split("\n")
        .filter((l) => l.trim() && !l.startsWith("#") && !l.startsWith("!") && !l.startsWith("["))
        .slice(0, 4)
        .join(" ")
        .replace(/[`*#]/g, "")
        .trim()
        .slice(0, 300)
    : `Repository ${index.owner}/${index.repo} containing ${index.tree.length} files.`;

  return {
    summary: cleanSummary || `Repository ${index.owner}/${index.repo}.`,
    keyAreas: topDirs.length > 0 ? topDirs : [{ path: "root", description: "Root repository directory." }],
  };
}

function buildOverviewPrompt(index: RepoIndex): string {
  const readmeContent =
    Object.entries(index.metaFiles).find(([k]) => /^readme(\..+)?$/i.test(k))?.[1]?.slice(0, 6000) ||
    "None available";

  const topLangs = Object.entries(index.languages)
    .slice(0, 5)
    .map(([l, b]) => `${l} (${b} bytes)`)
    .join(", ");

  const topDirs = (index.structure || [])
    .slice(0, 10)
    .map((s) => `${s.directory} (${s.moduleCount} files)`)
    .join(", ");

  const ep = (index.entryPoints as { startReading?: { path: string; reason: string }[] } | null)
    ?.startReading
    ?.slice(0, 5)
    .map((e) => `${e.path} (${e.reason})`)
    .join(", ") || "None identified";

  return `Repository: ${index.owner}/${index.repo}
Languages: ${topLangs || "Unknown"}
Primary Directories: ${topDirs || "None detected"}
Key Entry Points: ${ep}

README snippet:
${readmeContent}

Generate a high-level executive overview for this repository conforming strictly to the JSON schema.
- summary must be <= 600 characters.
- key_areas must have <= 6 items, each description <= 140 characters, and each path must exist in the directory structure or file tree.`;
}

/**
 * Generates and persists overview_ai. Quota must be handled by the caller.
 * Returns null on LLM/schema failure when `fallbackOnError` is false.
 */
export async function generateOverviewAiUncached(
  options: Omit<GetOrGenerateOverviewAiOptions, "actorId"> & {
    fallbackOnError?: boolean;
    onLlmRequest?: () => void;
  }
): Promise<OverviewAiResult | null> {
  const { owner, repo, commitSha, index, apiKey, signal, fallbackOnError = true, onLlmRequest } = options;

  try {
    onLlmRequest?.();
    const response = await llmRouter.generateJson({
      model: env.GEMINI_MODEL,
      system: OVERVIEW_AI_SYSTEM_PROMPT,
      user: buildOverviewPrompt(index),
      schema: OverviewAiOutputSchema,
      apiKey,
      signal,
      temperature: 0.2,
      purpose: "overview_ai",
    });

    const treePathSet = new Set(index.tree.map((f) => f.path));
    const treeDirSet = new Set((index.structure || []).map((s) => s.directory));

    const validKeyAreas = response.data.key_areas
      .filter((k) => treePathSet.has(k.path) || treeDirSet.has(k.path))
      .slice(0, 6)
      .map((k) => ({
        name: k.name,
        path: k.path,
        description: k.description.slice(0, 140),
      }));

    const result: OverviewAiResult = {
      summary: response.data.summary.slice(0, 600),
      keyAreas:
        validKeyAreas.length > 0
          ? validKeyAreas
          : getDeterministicOverviewFallback(index).keyAreas,
    };

    try {
      await db
        .insert(repoInsights)
        .values({
          owner,
          repo,
          commitSha,
          kind: "overview_ai",
          payload: result,
        })
        .onConflictDoUpdate({
          target: [
            repoInsights.owner,
            repoInsights.repo,
            repoInsights.commitSha,
            repoInsights.kind,
          ],
          set: { payload: result },
        });
    } catch {
      // DB write error fail-soft; the summary is still returned.
    }

    return result;
  } catch {
    return fallbackOnError ? getDeterministicOverviewFallback(index) : null;
  }
}

/**
 * Get cached overview_ai or generate a new one with 1 ai_extras unit.
 * Shared across visitors via repo_insights.
 */
export async function getOrGenerateOverviewAi(
  options: GetOrGenerateOverviewAiOptions
): Promise<OverviewAiResult> {
  const { owner, repo, commitSha, index, actorId, ipHash, apiKey, signal } = options;

  const cached = await readOverviewAiCache(owner, repo, commitSha);
  if (cached) return cached;

  if (actorId && !apiKey) {
    try {
      const res = await reserveAiExtraQuota(actorId, ipHash ?? "", 1);
      if (!res.allowed) return getDeterministicOverviewFallback(index);
    } catch {
      return getDeterministicOverviewFallback(index);
    }
  }

  return (
    (await generateOverviewAiUncached({ owner, repo, commitSha, index, apiKey, signal })) ??
    getDeterministicOverviewFallback(index)
  );
}
