import { getBlobContent } from "../github/tree";
import { getOrBuildRepoIndex, RepoIndex } from "../indexer/index-repo";
import { generateCandidates } from "./candidates";
import { selectFilesForQuery } from "./select-files";
import { buildPromptContext, LoadedFileContext } from "./context-builder";
import { extractAndValidateCitations } from "./citations";
import { llmRouter } from "../llm/router";
import { CHAT_SYSTEM_PROMPT } from "../llm/prompts/system";
import { env } from "../config/env";
import { ChatEvent } from "./events";
import { listIssues } from "../github/issues";
import { rankGoodFirstIssues } from "../issues/good-first";

export interface ChatPipelineRequest {
  owner: string;
  repo: string;
  message: string;
  action?: "overview" | "bugs" | "explain_file" | "architecture" | "good_first_issues" | "contribute";
  pinnedFiles?: string[];
  mode?: "lite" | "deep";
  token?: string;
  signal?: AbortSignal;
}

export async function* runChatPipeline(
  req: ChatPipelineRequest
): AsyncIterable<ChatEvent> {
  const { owner, repo, message, action, pinnedFiles = [], token, signal } = req;

  yield {
    type: "status",
    stage: "indexing",
    detail: `Opening and resolving ${owner}/${repo}...`,
  };

  let index: RepoIndex;
  try {
    index = await getOrBuildRepoIndex(owner, repo, "HEAD", token);
  } catch (err: unknown) {
    yield {
      type: "error",
      code: "INDEX_FAILED",
      message: (err as Error).message,
    };
    return;
  }

  // 1. Structured intent: overview ("Summarize this repository")
  if (action === "overview") {
    yield {
      type: "status",
      stage: "reading",
      detail: "Building repository overview...",
    };

    const readmeContent = Object.entries(index.metaFiles).find(([k]) =>
      k.toLowerCase().startsWith("readme")
    )?.[1];

    const keyAreas = index.structure.slice(0, 6).map((s) => ({
      path: s.directory,
      description: `${s.moduleCount} modules / files`,
    }));

    yield {
      type: "block",
      block: {
        type: "overview",
        data: {
          summary: readmeContent
            ? readmeContent.slice(0, 300).replace(/[#*`]/g, "").trim()
            : `Repository ${owner}/${repo} containing ${index.tree.length} files.`,
          stars: 0,
          forks: 0,
          language: Object.keys(index.languages)[0] || "Unknown",
          defaultBranch: "main",
          keyAreas,
          explore: [
            "Explore repository architecture and key modules",
            "Browse beginner-friendly good first issues",
            "Generate contribution setup and test instructions",
          ],
        },
      },
    };

    yield { type: "done" };
    return;
  }

  // 2. Structured intent: good_first_issues
  if (action === "good_first_issues") {
    yield {
      type: "status",
      stage: "reading",
      detail: "Fetching and ranking good-first issues from GitHub...",
    };

    try {
      const issueRes = await listIssues(owner, repo, { state: "open" }, token);
      const ranked = rankGoodFirstIssues(issueRes.issues).slice(0, 5);

      yield {
        type: "block",
        block: {
          type: "issues_list",
          data: {
            issues: ranked.map((r) => ({
              number: r.issue.number,
              title: r.issue.title,
              score: r.score,
              labels: r.issue.labels.map((l) => l.name),
            })),
          },
        },
      };
      yield { type: "done" };
      return;
    } catch {
      // Fall through to regular LLM chat if issue fetching fails
    }
  }

  // 3. Regular question / code inquiry pipeline
  yield {
    type: "status",
    stage: "selecting",
    detail: "Selecting relevant repository files...",
  };

  const candidates = generateCandidates(message, index, pinnedFiles);
  const selectorResult = await selectFilesForQuery(message, candidates, index, 15);

  yield {
    type: "status",
    stage: "reading",
    detail: `Loading ${selectorResult.files.length} files...`,
  };

  // Load files content
  const loadedFiles: LoadedFileContext[] = [];
  const treeMap = new Map(index.tree.map((f) => [f.path, f.blobSha]));

  for (const filePath of selectorResult.files) {
    const blobSha = treeMap.get(filePath);
    if (!blobSha) continue;

    try {
      const content = await getBlobContent(owner, repo, blobSha, token);
      loadedFiles.push({
        path: filePath,
        blobSha,
        content,
        lineCount: content.split("\n").length,
      });
    } catch {
      // Skip if single blob fails
    }
  }

  yield {
    type: "files",
    files: loadedFiles.map((f) => ({ path: f.path, lines: f.lineCount })),
    mode: req.mode || "lite",
  };

  // Build context
  const metaBlocks: { title: string; content: string }[] = [];
  for (const [mPath, mContent] of Object.entries(index.metaFiles)) {
    metaBlocks.push({ title: mPath, content: mContent.slice(0, 2000) });
  }

  const { contextText, loadedFilesMap } = buildPromptContext(loadedFiles, metaBlocks);

  yield {
    type: "status",
    stage: "writing",
    detail: "Streaming verified answer...",
  };

  const userPrompt = `Repository: ${owner}/${repo}
User Question: "${message}"

${contextText}

Answer the user question following the strict citation rules: [[path:startLine-endLine]].`;

  let accumulatedText = "";
  try {
    const stream = llmRouter.streamText({
      system: CHAT_SYSTEM_PROMPT,
      user: userPrompt,
      model: req.mode === "deep" ? env.GEMINI_DEEP_MODEL : env.GEMINI_CHAT_MODEL,
      signal,
    });

    for await (const chunk of stream) {
      if ("text" in chunk) {
        accumulatedText += chunk.text;
        yield {
          type: "delta",
          text: chunk.text,
        };
      }
    }
  } catch (err: unknown) {
    yield {
      type: "error",
      code: "LLM_ERROR",
      message: (err as Error).message,
    };
    return;
  }

  // 4. Citation verification post-stream
  yield {
    type: "status",
    stage: "verifying",
    detail: "Validating citations against loaded files...",
  };

  const { citations } = extractAndValidateCitations(
    accumulatedText,
    owner,
    repo,
    index.commitSha,
    loadedFilesMap
  );

  yield {
    type: "citations",
    items: citations,
  };

  yield {
    type: "meta",
    messageId: `msg_${Date.now()}`,
    cached: false,
    provider: "gemini",
    model: env.GEMINI_CHAT_MODEL,
    commitSha: index.commitSha,
  };

  yield { type: "done" };
}
