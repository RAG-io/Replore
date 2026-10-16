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
  apiKey?: string;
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
      apiKey: req.apiKey,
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
    const errMsg = (err as Error).message || "";
    if (errMsg.includes("LLM_UNAVAILABLE") || errMsg.includes("GEMINI_API_KEY")) {
      // Deterministic AST synthesis fallback
      const fallbackText = generateDeterministicAstAnswer(message, owner, repo, index, loadedFiles);
      accumulatedText = fallbackText;

      const chunkSize = 50;
      for (let i = 0; i < fallbackText.length; i += chunkSize) {
        if (signal?.aborted) break;
        const slice = fallbackText.slice(i, i + chunkSize);
        yield {
          type: "delta",
          text: slice,
        };
        await new Promise((resolve) => setTimeout(resolve, 10));
      }
    } else {
      yield {
        type: "error",
        code: "LLM_ERROR",
        message: errMsg,
      };
      return;
    }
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

function generateDeterministicAstAnswer(
  message: string,
  owner: string,
  repo: string,
  index: RepoIndex,
  loadedFiles: LoadedFileContext[]
): string {
  const queryLower = message.toLowerCase();
  const isArchitectureQuery =
    queryLower.includes("architecture") ||
    queryLower.includes("structure") ||
    queryLower.includes("design") ||
    queryLower.includes("overview") ||
    queryLower.includes("component") ||
    queryLower.includes("module");

  let text = "";

  if (isArchitectureQuery) {
    text += `### 🏛️ Architecture & Component Overview: ${owner}/${repo}\n\n`;

    const readme = Object.entries(index.metaFiles).find(([k]) =>
      k.toLowerCase().startsWith("readme")
    )?.[1];

    if (readme) {
      const summarySnippet = readme
        .split("\n")
        .filter((l) => l.trim() && !l.startsWith("#") && !l.startsWith("!") && !l.startsWith("["))
        .slice(0, 3)
        .join(" ")
        .slice(0, 300);
      if (summarySnippet) {
        text += `${summarySnippet}...\n\n`;
      }
    }

    text += `#### 📁 Core System Modules & Directory Breakdown\n`;
    text += `The repository is organized into **${index.structure.length} primary directories**:\n\n`;
    for (const mod of index.structure.slice(0, 8)) {
      text += `- **\`${mod.directory}\`** (${mod.moduleCount} modules/files): Core subsystem for \`${mod.directory}\`.\n`;
    }
    text += `\n`;

    if (loadedFiles.length > 0) {
      text += `#### 🔍 Key Entry Points & Identified AST Symbols\n`;
      for (const file of loadedFiles.slice(0, 6)) {
        const parsed = index.fileMap.get(file.path);
        const topSymbols = parsed?.symbols.slice(0, 4) || [];
        const symStr =
          topSymbols.length > 0
            ? topSymbols.map((s) => `\`${s.name}\` (${s.kind})`).join(", ")
            : "Module exports & utilities";

        text += `- **[[${file.path}:1-${Math.min(file.lineCount, 35)}]]**: Contains ${symStr}.\n`;
      }
      text += `\n`;
    }

    const topLangs = Object.entries(index.languages)
      .slice(0, 4)
      .map(([l]) => l)
      .join(", ");
    text += `#### ⚡ Technology Stack\n`;
    text += `- **Primary Languages**: ${topLangs || "TypeScript / JavaScript / Python"}\n`;

    if (index.metaFiles["package.json"]) {
      try {
        const pkg = JSON.parse(index.metaFiles["package.json"]);
        const deps = Object.keys(pkg.dependencies || {}).slice(0, 6).join(", ");
        if (deps) text += `- **Dependencies**: \`${deps}\`\n`;
      } catch {
        // ignore
      }
    } else if (index.metaFiles["requirements.txt"]) {
      const deps = index.metaFiles["requirements.txt"]
        .split("\n")
        .map((l) => (l.trim().split("=")[0] || "").split("<")[0] || "")
        .filter((l) => l && !l.startsWith("#"))
        .slice(0, 6)
        .join(", ");
      if (deps) text += `- **Python Dependencies**: \`${deps}\`\n`;
    }
    text += `\n`;
  } else {
    text += `### 🔎 AST Code Analysis for: "${message}" in \`${owner}/${repo}\`\n\n`;

    if (loadedFiles.length > 0) {
      text += `Matched **${loadedFiles.length} relevant files** across the repository index:\n\n`;
      for (const file of loadedFiles) {
        const parsed = index.fileMap.get(file.path);
        const symList = parsed?.symbols.slice(0, 5) || [];
        text += `#### 📄 [[${file.path}:1-${Math.min(file.lineCount, 40)}]]\n`;
        text += `- **Size / Lines**: ${file.lineCount} lines (${parsed?.language || "Source code"})\n`;
        if (symList.length > 0) {
          text += `- **Key Symbols**: ${symList.map((s) => `\`${s.name}\` (${s.kind}, lines ${s.startLine}-${s.endLine})`).join(", ")}\n`;
        }
        if (parsed?.imports && parsed.imports.length > 0) {
          text += `- **Imports**: \`${parsed.imports.slice(0, 4).join("`, `")}\`\n`;
        }
        text += `\n`;
      }
    } else {
      text += `No direct file matches found for "${message}". You can browse the full file tree in the **Codebase** section or try queries like *"architecture"*, *"good first issues"*, or a specific directory name.\n\n`;
    }
  }

  text += `\n---\n`;
  text += `> 💡 **Deterministic Code Analysis Mode Active**\n`;
  text += `> This answer was generated deterministically from Replore's local Tree-sitter AST parser and codebase indexing because no \`GEMINI_API_KEY\` is currently configured.\n`;
  text += `> To enable full natural-language conversational reasoning with Google Gemini, add your \`GEMINI_API_KEY\` in \`.env.local\` or in [Settings](/app/settings).\n`;

  return text;
}
