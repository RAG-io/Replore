import { z } from "zod";
import { getPullRequestDetail } from "./client";
import { llmRouter } from "../llm/router";
import { env } from "../config/env";

export const PrExplanationSchema = z.object({
  summary: z.string(),
  keyChanges: z.array(z.string()),
  architecturalImpact: z.string(),
  lessonsForBeginners: z.array(z.string()),
  filesSummary: z.array(
    z.object({
      path: z.string(),
      purpose: z.string(),
    })
  ),
});

export type PrExplanation = z.infer<typeof PrExplanationSchema>;

// Cache explanations per PR head SHA
const prExplanationCache = new Map<string, PrExplanation>();

export async function explainPullRequest(
  owner: string,
  repo: string,
  pullNumber: number,
  token?: string,
  geminiApiKey?: string
): Promise<PrExplanation> {
  const pr = await getPullRequestDetail(owner, repo, pullNumber, token);
  const cacheKey = `${owner}/${repo}#${pullNumber}@${pr.headSha}`;

  if (prExplanationCache.has(cacheKey)) {
    return prExplanationCache.get(cacheKey)!;
  }

  // Format changed files diff summary for LLM context
  const fileContexts = pr.files
    .slice(0, 15)
    .map((f) => {
      const patchSnippet = f.patch ? `\nDiff:\n${f.patch.slice(0, 1500)}` : "";
      return `File: ${f.filename} (+${f.additions}, -${f.deletions}, status: ${f.status})${patchSnippet}`;
    })
    .join("\n\n---\n\n");

  const prompt = `You are a Principal Software Engineer explaining an open-source GitHub Pull Request to a software developer who wants to contribute to this repository.

Repository: ${owner}/${repo}
PR Number: #${pr.number}
Title: ${pr.title}
Author: @${pr.user.login}
Target Branch: ${pr.baseBranch} <- Source Branch: ${pr.branch}
Total Additions: +${pr.additions}, Deletions: -${pr.deletions}, Changed Files: ${pr.changedFilesCount}

PR Description from Author:
${pr.body || "No description provided."}

Changed Files & Diff Samples:
${fileContexts || "No file diff available."}

Explain this Pull Request cleanly and accurately. Focus on:
1. "summary": What problem does this PR solve or what feature does it introduce?
2. "keyChanges": 3 to 5 clear bullet points describing the core technical changes made in the code.
3. "architecturalImpact": A concise paragraph explaining how this change interacts with the broader architecture.
4. "lessonsForBeginners": 2 to 4 actionable takeaways for contributors (e.g. how testing was conducted, edge cases considered, conventions followed).
5. "filesSummary": A concise explanation of the purpose of each key changed file.`;

  const { data } = await llmRouter.generateJson<PrExplanation>({
    system:
      "You are an expert code reviewer and mentor. You generate structured JSON matching the requested schema. Provide concrete technical explanations with zero generic filler.",
    user: prompt,
    schema: PrExplanationSchema,
    model: env.GEMINI_CHAT_MODEL,
    temperature: 0.2,
    apiKey: geminiApiKey,
  });

  prExplanationCache.set(cacheKey, data);
  return data;
}
