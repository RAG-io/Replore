import { z } from "zod";
import { getIssue } from "../github/issues";
import { getBlobContent } from "../github/tree";
import { getOrBuildRepoIndex } from "../indexer/index-repo";
import { extractEvidenceFromIssue } from "./extract-evidence";
import { llmRouter } from "../llm/router";
import { ISSUE_EXPLAINER_PROMPT } from "../llm/prompts/system";
import { env } from "../config/env";
import { formatFileWithLineNumbers } from "../chat/context-builder";
import { db } from "../db/client";
import { issueExplanations } from "../db/schema";
import { eq, and } from "drizzle-orm";

export const IssueExplanationSchema = z.object({
  plain_summary: z.string(),
  whats_wrong: z.string(),
  expected_behavior: z.string(),
  likely_affected_files: z.array(
    z.object({
      path: z.string(),
      why: z.string(),
      evidence: z.string(),
      confidence: z.number().min(0).max(1),
    })
  ),
  investigation_steps: z.array(z.string()),
  difficulty: z.enum(["easy", "medium", "hard"]),
  difficulty_reason: z.string(),
  beginner_friendly: z.boolean(),
  prerequisites: z.array(z.string()),
  clarifying_questions: z.array(z.string()),
});

export type IssueExplanation = z.infer<typeof IssueExplanationSchema>;

// In-memory fallback cache
const explanationCache = new Map<string, IssueExplanation>();

export async function explainIssue(
  owner: string,
  repo: string,
  issueNumber: number,
  token?: string,
  commitSha = "HEAD"
): Promise<IssueExplanation> {
  // 1. Fetch real GitHub issue
  const issue = await getIssue(owner, repo, issueNumber, token);
  const updatedAtStr = issue.updatedAt || new Date().toISOString();

  const cacheKey = `${owner}/${repo}#${issueNumber}@${updatedAtStr}`;
  if (explanationCache.has(cacheKey)) {
    return explanationCache.get(cacheKey)!;
  }

  // 2. Check Neon Postgres cache
  try {
    const [cached] = await db
      .select()
      .from(issueExplanations)
      .where(
        and(
          eq(issueExplanations.owner, owner),
          eq(issueExplanations.repo, repo),
          eq(issueExplanations.issueNumber, issueNumber),
          eq(issueExplanations.issueUpdatedAt, updatedAtStr)
        )
      )
      .limit(1);

    if (cached) {
      const parsed = IssueExplanationSchema.safeParse(cached.explanation);
      if (parsed.success) {
        explanationCache.set(cacheKey, parsed.data);
        return parsed.data;
      }
    }
  } catch (dbErr) {
    console.warn("issue_explanations cache read skipped:", (dbErr as Error).message);
  }

  // 3. Load repo index
  const index = await getOrBuildRepoIndex(owner, repo, commitSha, token);
  const treePathSet = new Set(index.tree.map((f) => f.path));

  // 4. Deterministic evidence extraction
  const evidence = extractEvidenceFromIssue(issue.title, issue.body, index.tree);

  // 5. Load top candidate files (<= 8)
  const candidatePaths = evidence.paths.map((p) => p.path).slice(0, 8);
  const treeMap = new Map(index.tree.map((f) => [f.path, f.blobSha]));

  const loadedFilesText: string[] = [];
  for (const cPath of candidatePaths) {
    const blobSha = treeMap.get(cPath);
    if (blobSha) {
      try {
        const content = await getBlobContent(owner, repo, blobSha, token);
        const { formatted } = formatFileWithLineNumbers(cPath, blobSha, content.slice(0, 4000));
        loadedFilesText.push(formatted);
      } catch {
        // Continue if single blob fails
      }
    }
  }

  const promptUser = `Issue #${issue.number}: ${issue.title}
Author: ${issue.user.login}
Labels: ${issue.labels.map((l) => l.name).join(", ") || "none"}

Issue Description:
${issue.body || "No description provided."}

Extracted Evidence:
- Error Messages: ${evidence.errorMessages.join("; ") || "none"}
- Candidate Paths: ${candidatePaths.join(", ") || "none"}
- Identifiers: ${evidence.identifiers.slice(0, 15).join(", ") || "none"}

Available Valid Repository Files:
${candidatePaths.map((p) => `- ${p}`).join("\n") || "No exact file matches found in issue text."}

${loadedFilesText.join("\n\n")}

Provide the structured explanation matching the schema.`;

  try {
    const response = await llmRouter.generateJson({
      system: ISSUE_EXPLAINER_PROMPT,
      user: promptUser,
      schema: IssueExplanationSchema,
      model: env.GEMINI_CHAT_MODEL,
      temperature: 0.2,
    });

    // CRITICAL ACCURACY BAR: Validate that every returned path actually exists in the repository tree!
    const validatedFiles = response.data.likely_affected_files.filter((f) =>
      treePathSet.has(f.path)
    );

    const result: IssueExplanation = {
      ...response.data,
      likely_affected_files: validatedFiles,
    };

    // Save to Neon Postgres
    try {
      await db
        .insert(issueExplanations)
        .values({
          owner,
          repo,
          issueNumber,
          issueUpdatedAt: updatedAtStr,
          commitSha,
          explanation: result,
          createdAt: new Date(),
        })
        .onConflictDoNothing();
    } catch (saveErr) {
      console.warn("issue_explanations insert skipped:", (saveErr as Error).message);
    }

    explanationCache.set(cacheKey, result);
    return result;
  } catch {
    // Deterministic fallback if LLM is unavailable
    const fallback: IssueExplanation = {
      plain_summary: `This issue discusses "${issue.title}". Based on static evidence, it affects ${candidatePaths.length > 0 ? candidatePaths.join(", ") : "the repository"}.`,
      whats_wrong: issue.body?.slice(0, 200) || "Issue description mentions unexpected behavior.",
      expected_behavior: "Expected the feature to operate without errors as described by the author.",
      likely_affected_files: candidatePaths.filter((p) => treePathSet.has(p)).map((p) => ({
        path: p,
        why: "Referenced directly in the issue description or stack trace.",
        evidence: "Mentioned in issue body",
        confidence: 0.8,
      })),
      investigation_steps: [
        `Clone the repository and locate files: ${candidatePaths.slice(0, 2).join(", ") || "source files"}.`,
        "Search for keywords from the issue title in the codebase.",
        "Attempt to write a minimal test reproducing the reported behavior.",
      ],
      difficulty: candidatePaths.length <= 2 ? "easy" : "medium",
      difficulty_reason: "Estimated based on number of candidate files extracted from evidence.",
      beginner_friendly: issue.labels.some((l) => /good|beginner|easy/i.test(l.name)),
      prerequisites: ["Git basics", "Node/TypeScript or repository language familiarity"],
      clarifying_questions: [
        "What environment / operating system did this occur on?",
        "Is there a minimal code example or repository reproducing the behavior?",
      ],
    };

    return fallback;
  }
}
