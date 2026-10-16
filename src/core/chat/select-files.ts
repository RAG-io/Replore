import { z } from "zod";
import { llmRouter } from "../llm/router";
import { SELECTOR_SYSTEM_PROMPT } from "../llm/prompts/system";
import { env } from "../config/env";
import type { RepoIndex } from "../indexer/index-repo";

export const SelectorOutputSchema = z.object({
  files: z.array(z.string()),
  intent: z.enum(["code_logic", "architecture", "setup_usage", "history_meta", "other"]),
});

export type SelectorOutput = z.infer<typeof SelectorOutputSchema>;

export async function selectFilesForQuery(
  question: string,
  candidates: string[],
  index: RepoIndex,
  limit = 25
): Promise<SelectorOutput> {
  const treePathSet = new Set(index.tree.map((f) => f.path));

  // If candidate count is already small, return directly without extra LLM call
  if (candidates.length <= limit && candidates.length > 0) {
    return {
      files: candidates.filter((p) => treePathSet.has(p)),
      intent: "code_logic",
    };
  }

  const promptUser = `Repository: ${index.owner}/${index.repo}
Candidates:
${candidates.slice(0, 150).map((c) => `- ${c}`).join("\n")}

User Query: "${question}"

Select up to ${limit} files strictly from the list above. Return JSON only.`;

  try {
    const result = await llmRouter.generateJson({
      system: SELECTOR_SYSTEM_PROMPT,
      user: promptUser,
      schema: SelectorOutputSchema,
      model: env.GEMINI_SELECTOR_MODEL,
      temperature: 0.2,
    });

    // Validate that every selected path actually exists in tree
    const validFiles = result.data.files.filter((f) => treePathSet.has(f));

    return {
      files: validFiles.length > 0 ? validFiles.slice(0, limit) : candidates.slice(0, limit),
      intent: result.data.intent,
    };
  } catch {
    // Graceful fallback to top candidates if selector LLM is unavailable
    return {
      files: candidates.filter((p) => treePathSet.has(p)).slice(0, limit),
      intent: "code_logic",
    };
  }
}
