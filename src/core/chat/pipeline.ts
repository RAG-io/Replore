import crypto from "crypto";
import { eq } from "drizzle-orm";
import { db } from "../db/client";
import { fileBlobCache } from "../db/schema";
import { redis } from "../redis/client";
import { reserveCacheBytes } from "../quota/quota";
import { env } from "../config/env";
import { ANSWER_SYSTEM_PROMPT, ANSWER_PROMPT_VERSION } from "../llm/prompts/answer";
import { SIMPLE_EXPLAIN_SYSTEM_PROMPT } from "../llm/prompts/simple";
import { getOrGenerateOverviewAi } from "../analysis/overview-ai";
import { fetchHistoryMeta, isHistoryIntent } from "./history-meta";
import { generateCandidates } from "./candidates";
import { selectFilesForQuery } from "./select-files";
import { buildPromptContext, LoadedFileContext } from "./context-builder";
import { extractAndValidateCitations } from "./citations";
import { llmRouter } from "../llm/router";
import { getBlobContent } from "../github/tree";
import { getRepo, resolveCommitSha } from "../github/repo";
import { reserveGitHubOperation } from "../github/budget";
import { getOrBuildRepoIndex, RepoIndex } from "../indexer/index-repo";
import { ChatEvent, CitationItem } from "./events";

export type PipelineStage =
  | "index_lookup"
  | "cache_lookup"
  | "candidate_generation"
  | "file_selection"
  | "history_meta"
  | "file_loading"
  | "llm_first_token"
  | "llm_generation"
  | "verification";

export interface StageTimingDetail {
  files?: number;
  blobCacheHits?: number;
  githubFetches?: number;
  githubDenied?: number;
  [key: string]: number | string | boolean | undefined;
}

export interface ChatPipelineRequest {
  owner: string;
  repo: string;
  message: string;
  action?: "overview" | "explain_file" | "start_reading" | "how_to_run" | "explain_simple";
  pinnedFiles?: string[];
  history?: { role: "user" | "assistant"; content: string }[];
  mode?: "full" | "lite" | "deep";
  token?: string;
  apiKey?: string;
  actorId?: string;
  ipHash?: string;
  signal?: AbortSignal;
  /** Optional observer used by CLI tooling to report per-stage timings. */
  onStageTiming?: (stage: PipelineStage, ms: number, detail?: StageTimingDetail) => void;
}

/** Phrases that indicate the answer says the required evidence was unavailable. */
export function reportsMissingEvidence(text: string): boolean {
  const lower = text.toLowerCase();
  return [
    "missing evidence",
    "evidence is missing",
    "evidence was not provided",
    "not enough evidence",
    "insufficient evidence",
    "not enough information",
    "not present in the provided",
    "not included in the provided",
    "missing from the provided",
    "does not contain",
    "do not contain",
    "could not find",
    "couldn't find",
    "unable to find",
    "no matching",
    "not found in the repository",
    "not available in the repository",
    "not mentioned in the provided",
    "cannot be determined from",
    "cannot determine from",
    "no evidence",
  ].some((phrase) => lower.includes(phrase));
}

const BLOB_LOAD_CONCURRENCY = 6;

interface CachedAnswerPayload {
  files: { path: string; lines: number }[];
  text: string;
  citations: CitationItem[];
  suggestDiagram?: boolean;
}

export async function* runChatPipeline(
  req: ChatPipelineRequest
): AsyncIterable<ChatEvent> {
  const {
    owner,
    repo,
    message,
    action,
    pinnedFiles = [],
    history = [],
    token,
    apiKey,
    actorId,
    ipHash,
    signal,
    onStageTiming,
  } = req;

  const reportStage = (
    stage: PipelineStage,
    startedAt: number,
    detail?: StageTimingDetail
  ): void => {
    try {
      onStageTiming?.(stage, Date.now() - startedAt, detail);
    } catch {
      // Timing observers must never affect the pipeline.
    }
  };

  // 1. Stage: Indexing
  yield {
    type: "status",
    stage: "indexing",
    detail: `Opening and resolving ${owner}/${repo}...`,
  };

  const indexStartedAt = Date.now();
  let index: RepoIndex;
  let repoMeta: Awaited<ReturnType<typeof getRepo>> | null = null;
  try {
    repoMeta = await getRepo(owner, repo, token);
    const commitSha = await resolveCommitSha(owner, repo, repoMeta.defaultBranch, token);
    index = await getOrBuildRepoIndex(owner, repo, commitSha, token);
  } catch (err: unknown) {
    const message = (err as Error).message || "Failed to index repository";
    const code = message.includes("REPO_NOT_FOUND")
      ? "REPO_NOT_FOUND"
      : message.includes("REPO_PRIVATE_UNSUPPORTED")
        ? "REPO_PRIVATE_UNSUPPORTED"
        : message.includes("GITHUB_RATE_LIMITED") || message.includes("rate limit")
          ? "GITHUB_RATE_LIMITED"
          : "INDEX_FAILED";
    yield {
      type: "error",
      code,
      message,
    };
    return;
  }
  reportStage("index_lookup", indexStartedAt, { mode: index.mode });

  // 2. Structured chips (Deterministic, zero question units)
  if (action === "start_reading") {
    yield {
      type: "status",
      stage: "reading",
      detail: "Resolving where to start reading...",
    };

    const ep = index.entryPoints as {
      startReading?: { path: string; kind: string; reason: string }[];
    } | null;

    const items = (ep?.startReading || []).map((it) => ({
      path: it.path,
      kind: it.kind,
      reason: it.reason,
    }));

    yield {
      type: "block",
      block: {
        type: "start_reading",
        data: { items },
      },
    };

    yield {
      type: "meta",
      messageId: `msg_${Date.now()}`,
      cached: false,
      provider: "deterministic",
      model: "none",
      commitSha: index.commitSha,
    };

    yield { type: "done" };
    return;
  }

  if (action === "how_to_run") {
    yield {
      type: "status",
      stage: "reading",
      detail: "Resolving run and build instructions...",
    };

    const ep = index.entryPoints as {
      howToRun?: {
        sections: {
          title: string;
          items: {
            kind: string;
            command: string;
            description?: string;
            source?: { path: string; hint?: string };
          }[];
        }[];
      };
    } | null;

    const sections = (ep?.howToRun?.sections || []).map((sec) => ({
      title: sec.title,
      items: sec.items.map((it) => ({
        kind: it.kind,
        command: it.command,
        description: it.description,
        source: it.source ? { path: it.source.path } : undefined,
      })),
    }));

    yield {
      type: "block",
      block: {
        type: "how_to_run",
        data: { sections },
      },
    };

    yield {
      type: "meta",
      messageId: `msg_${Date.now()}`,
      cached: false,
      provider: "deterministic",
      model: "none",
      commitSha: index.commitSha,
    };

    yield { type: "done" };
    return;
  }

  if (action === "overview") {
    yield {
      type: "status",
      stage: "reading",
      detail: "Building repository overview...",
    };

    const overviewAi = await getOrGenerateOverviewAi({
      owner,
      repo,
      commitSha: index.commitSha,
      index,
      actorId,
      ipHash,
      apiKey,
      signal,
    });

    const language = Object.keys(index.languages)[0] || null;

    yield {
      type: "block",
      block: {
        type: "overview",
        data: {
          summary: overviewAi.summary,
          stars: repoMeta?.stars ?? 0,
          forks: repoMeta?.forks ?? 0,
          language,
          defaultBranch: repoMeta?.defaultBranch ?? "main",
          keyAreas: overviewAi.keyAreas.map((k) => ({
            path: k.path,
            description: k.description,
          })),
          explore: [
            "Explore repository architecture and key modules",
            "Explore repository files and symbols",
          ],
        },
      },
    };

    yield {
      type: "meta",
      messageId: `msg_${Date.now()}`,
      cached: false,
      provider: "gemini",
      model: env.GEMINI_MODEL,
      commitSha: index.commitSha,
    };

    yield { type: "done" };
    return;
  }

  // 3. Explain file action validation
  if (action === "explain_file") {
    if (pinnedFiles.length === 0) {
      yield {
        type: "error",
        code: "INVALID_REQUEST",
        message: "Explain file requires exactly one pinned file.",
      };
      return;
    }
  }

  // 4. Answer Cache check (only when history empty, nothing pinned, and no action)
  const isCacheEligible =
    (!history || history.length === 0) &&
    (!pinnedFiles || pinnedFiles.length === 0) &&
    !action;

  const normalizedQ = message.trim().toLowerCase();
  const qHash = crypto.createHash("sha256").update(normalizedQ).digest("hex").slice(0, 16);
  const cacheKey = `cache:ans:${ANSWER_PROMPT_VERSION}:${index.commitSha}:${qHash}`;

  if (isCacheEligible) {
    const cacheStartedAt = Date.now();
    try {
      const cached = await redis.get<CachedAnswerPayload>(cacheKey);
      reportStage("cache_lookup", cacheStartedAt, { hit: !!cached });
      if (cached && cached.text) {
        yield {
          type: "files",
          files: cached.files,
          mode: index.mode === "light" ? "lite" : "full",
        };

        const chunkSize = 40;
        for (let i = 0; i < cached.text.length; i += chunkSize) {
          if (signal?.aborted) return;
          yield {
            type: "delta",
            text: cached.text.slice(i, i + chunkSize),
          };
        }

        yield {
          type: "citations",
          items: cached.citations,
        };

        yield {
          type: "meta",
          messageId: `msg_${Date.now()}`,
          cached: true,
          provider: "cache",
          model: "cache",
          commitSha: index.commitSha,
          suggestDiagram: cached.suggestDiagram,
        };

        yield { type: "done" };
        return;
      }
    } catch {
      reportStage("cache_lookup", cacheStartedAt, { hit: false, error: true });
      // Redis cache check fail-soft
    }
  }

  // 5. Candidate Generation
  yield {
    type: "status",
    stage: "selecting",
    detail: "Selecting relevant repository files...",
  };

  const candidateStartedAt = Date.now();
  const candidates = generateCandidates(message, index, pinnedFiles);
  reportStage("candidate_generation", candidateStartedAt, { files: candidates.length });

  const selectionStartedAt = Date.now();
  const selectorResult = await selectFilesForQuery(message, candidates, index, 25);
  const intent = selectorResult.intent;
  reportStage("file_selection", selectionStartedAt, { files: selectorResult.files.length });

  // 6. History Meta facts
  let historyMetaBlocks: { title: string; content: string }[] = [];
  if (intent === "history_meta" || isHistoryIntent(message)) {
    const historyStartedAt = Date.now();
    historyMetaBlocks = await fetchHistoryMeta(owner, repo, message, index.tree, token);
    reportStage("history_meta", historyStartedAt, { blocks: historyMetaBlocks.length });
  }

  // 7. File Loading + Cache Bytes Budget
  yield {
    type: "status",
    stage: "reading",
    detail: `Loading ${selectorResult.files.length} files...`,
  };

  const loadStartedAt = Date.now();
  const treeMap = new Map(index.tree.map((f) => [f.path, f.blobSha]));
  const maxFileBytes = env.MAX_FILE_KB * 1024;
  const results: Array<LoadedFileContext | null> = new Array(selectorResult.files.length).fill(null);
  let blobCacheHits = 0;
  let githubFetches = 0;
  let githubDenied = 0;
  let nextFileIndex = 0;

  const loadFile = async (filePath: string): Promise<LoadedFileContext | null> => {
    const blobSha = treeMap.get(filePath);
    if (!blobSha) return null;

    let content: string | null = null;

    // Check DB fileBlobCache first.
    try {
      const [row] = await db
        .select()
        .from(fileBlobCache)
        .where(eq(fileBlobCache.blobSha, blobSha))
        .limit(1);

      if (row?.content) {
        content = row.content;
        blobCacheHits++;
      }
    } catch {
      // DB cache fail-soft
    }

    if (!content) {
      try {
        // Every GitHub blob read counts against the shared hourly budget.
        const budget = await reserveGitHubOperation(1, token);
        try {
          content = await getBlobContent(owner, repo, blobSha, token);
        } catch (err) {
          await budget.refundUnused(0).catch(() => {});
          throw err;
        }
        githubFetches++;

        // Reserve cache bytes quota if actorId and not BYOK.
        if (actorId && !apiKey) {
          const res = await reserveCacheBytes(actorId, content.length).catch(() => ({ allowed: false }));
          if (res.allowed) {
            await db
              .insert(fileBlobCache)
              .values({
                blobSha,
                size: content.length,
                content,
                lastUsedAt: new Date(),
              })
              .onConflictDoNothing()
              .catch(() => {});
          }
        }
      } catch (err: unknown) {
        if ((err as Error).message.includes("GITHUB_BUSY")) {
          githubDenied++;
        }
        return null;
      }
    }

    if (!content) return null;

    // Skip binary files.
    if (content.includes("\0")) return null;

    // Files > MAX_FILE_KB -> outline only.
    if (content.length > maxFileBytes) {
      const parsed = index.fileMap?.get(filePath);
      const symbolRanges = (parsed?.symbols || []).map((s) => ({
        start: s.startLine,
        end: s.endLine,
      }));

      let outlineContent = `// File exceeds size limit (${Math.round(content.length / 1024)} KB > ${env.MAX_FILE_KB} KB). Outline only.\n`;
      if (parsed && parsed.symbols.length > 0) {
        for (const sym of parsed.symbols) {
          outlineContent += `// Lines ${sym.startLine}-${sym.endLine}: ${sym.kind} ${sym.name}\n`;
        }
      } else {
        outlineContent += `// Symbol outline unavailable\n`;
      }

      return {
        path: filePath,
        blobSha,
        content: outlineContent,
        lineCount: outlineContent.split("\n").length,
        isOutlineOnly: true,
        symbolRanges,
      };
    }

    return {
      path: filePath,
      blobSha,
      content,
      lineCount: content.split("\n").length,
      isOutlineOnly: false,
    };
  };

  const loadWorker = async (): Promise<void> => {
    while (true) {
      const current = nextFileIndex++;
      if (current >= selectorResult.files.length) return;
      results[current] = await loadFile(selectorResult.files[current]!);
    }
  };

  const workerCount = Math.min(BLOB_LOAD_CONCURRENCY, selectorResult.files.length);
  await Promise.all(Array.from({ length: workerCount }, () => loadWorker()));

  const loadedFiles = results.filter((f): f is LoadedFileContext => f !== null);
  reportStage("file_loading", loadStartedAt, {
    files: loadedFiles.length,
    blobCacheHits,
    githubFetches,
    githubDenied,
  });

  yield {
    type: "files",
    files: loadedFiles.map((f) => ({ path: f.path, lines: f.lineCount })),
    mode: index.mode === "light" ? "lite" : "full",
  };

  // 8. Evidence-missing and Context Building
  let evidenceNote: string | undefined;
  if (loadedFiles.length === 0) {
    evidenceNote =
      "No matching code implementation files were found or loaded for this query. If specific implementation details are needed, explicitly state what is missing and which files/directories would be required rather than guessing.";
  } else if (index.mode === "light") {
    evidenceNote =
      "The repository is indexed in light mode (no AST symbol maps). Only file paths and repository metadata are available. State clearly what is missing rather than guessing.";
  }

  const metaBlocks: { title: string; content: string }[] = [];
  for (const [mPath, mContent] of Object.entries(index.metaFiles)) {
    metaBlocks.push({ title: mPath, content: mContent.slice(0, 2000) });
  }
  for (const hBlock of historyMetaBlocks) {
    metaBlocks.push(hBlock);
  }

  // History questions answer from deterministic meta facts; keep the prompt
  // small so the fallback provider's per-minute token limit is not exceeded.
  const contextMaxChars =
    intent === "history_meta"
      ? Math.min(env.CONTEXT_CHAR_BUDGET, 30000)
      : env.CONTEXT_CHAR_BUDGET;

  const { contextText, loadedFilesMap } = buildPromptContext(
    loadedFiles,
    metaBlocks,
    evidenceNote,
    contextMaxChars
  );

  // 9. Answer Generation (Streamed)
  yield {
    type: "status",
    stage: "writing",
    detail: "Streaming verified answer...",
  };

  // Build history context if present
  let conversationHistory = "";
  if (history && history.length > 0) {
    conversationHistory =
      "Previous Conversation:\n" +
      history
        .map((h) => `${h.role === "user" ? "User" : "Assistant"}: ${h.content}`)
        .join("\n") +
      "\n\n";
  }

  const simpleExplanation = action === "explain_simple";

  const userPrompt = `${conversationHistory}Repository: ${owner}/${repo}
User Question: "${message}"

${contextText}

${
  simpleExplanation
    ? "Answer in plain language following the rules. Do not include citations, file paths or code."
    : "Answer the user question following the strict citation rules: [[path:startLine-endLine]]."
}`;

  let accumulatedText = "";
  let streamFailedBeforeFirstToken = true;
  let usedDeterministicFallback = false;
  let firstTokenReported = false;
  const llmStartedAt = Date.now();

  try {
    const stream = llmRouter.streamText({
      system: simpleExplanation ? SIMPLE_EXPLAIN_SYSTEM_PROMPT : ANSWER_SYSTEM_PROMPT,
      user: userPrompt,
      model: env.GEMINI_MODEL,
      apiKey,
      signal,
    });

    for await (const chunk of stream) {
      if ("text" in chunk) {
        if (!firstTokenReported) {
          firstTokenReported = true;
          reportStage("llm_first_token", llmStartedAt);
        }
        streamFailedBeforeFirstToken = false;
        accumulatedText += chunk.text;
        yield {
          type: "delta",
          text: chunk.text,
        };
      }
    }
    reportStage("llm_generation", llmStartedAt);
  } catch (err: unknown) {
    const errMsg = (err as Error).message || "";
    if (streamFailedBeforeFirstToken) {
      // Deterministic fallback only when no provider is configured. Global caps
      // surface GLOBAL_LLM_BUSY so callers can back off instead of receiving a
      // synthesised answer.
      if (
        errMsg.includes("LLM_UNAVAILABLE") ||
        errMsg.includes("GEMINI_API_KEY")
      ) {
        usedDeterministicFallback = true;
        const fallbackText = generateDeterministicAstAnswer(
          message,
          owner,
          repo,
          index,
          loadedFiles
        );
        accumulatedText = fallbackText;

        const chunkSize = 50;
        for (let i = 0; i < fallbackText.length; i += chunkSize) {
          if (signal?.aborted) break;
          yield {
            type: "delta",
            text: fallbackText.slice(i, i + chunkSize),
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
    } else {
      // Failed mid-stream: do not switch provider, terminate gracefully
      yield {
        type: "error",
        code: "LLM_STREAM_ERROR",
        message: "Stream interrupted before completion.",
      };
      return;
    }
  }

  // 10. Citation Verification
  yield {
    type: "status",
    stage: "verifying",
    detail: "Validating citations against loaded files...",
  };

  const verificationStartedAt = Date.now();
  const { citations } = extractAndValidateCitations(
    accumulatedText,
    owner,
    repo,
    index.commitSha,
    loadedFilesMap
  );
  reportStage("verification", verificationStartedAt, { citations: citations.length });

  yield {
    type: "citations",
    items: citations,
  };

  const suggestDiagram = intent === "architecture" && !simpleExplanation;
  const missingEvidence = !!evidenceNote || reportsMissingEvidence(accumulatedText);

  // 11. Answer Cache Write (only if eligible, evidence is present and all citations verify)
  if (
    isCacheEligible &&
    !missingEvidence &&
    (citations.length === 0 || citations.every((c) => c.valid)) &&
    accumulatedText.length > 0
  ) {
    try {
      const payload: CachedAnswerPayload = {
        files: loadedFiles.map((f) => ({ path: f.path, lines: f.lineCount })),
        text: accumulatedText,
        citations,
        suggestDiagram,
      };
      await redis.set(cacheKey, payload, { ex: 24 * 3600 });
    } catch {
      // Redis write fail-soft
    }
  }

  yield {
    type: "meta",
    messageId: `msg_${Date.now()}`,
    cached: false,
    provider: usedDeterministicFallback ? "deterministic" : "gemini",
    model: usedDeterministicFallback ? "none" : env.GEMINI_MODEL,
    commitSha: index.commitSha,
    suggestDiagram,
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
    text += `### Architecture & Component Overview: ${owner}/${repo}\n\n`;

    const readme = Object.entries(index.metaFiles).find(([k]) =>
      /^readme/i.test(k)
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

    text += `#### Core System Modules & Directory Breakdown\n`;
    text += `The repository is organized into **${index.structure.length} primary directories**:\n\n`;
    for (const mod of index.structure.slice(0, 8)) {
      text += `- **\`${mod.directory}\`** (${mod.moduleCount} modules/files): Core subsystem for \`${mod.directory}\`.\n`;
    }
    text += `\n`;

    if (loadedFiles.length > 0) {
      text += `#### Key Entry Points & Identified AST Symbols\n`;
      for (const file of loadedFiles.slice(0, 6)) {
        const parsed = index.fileMap?.get(file.path);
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
    text += `#### Technology Stack\n`;
    text += `- **Primary Languages**: ${topLangs || "TypeScript / JavaScript / Python"}\n`;
  } else {
    text += `### Code Analysis for: "${message}" in \`${owner}/${repo}\`\n\n`;

    if (loadedFiles.length > 0) {
      text += `Matched **${loadedFiles.length} relevant files** across the repository index:\n\n`;
      for (const file of loadedFiles) {
        const parsed = index.fileMap?.get(file.path);
        const symList = parsed?.symbols.slice(0, 5) || [];
        text += `#### [[${file.path}:1-${Math.min(file.lineCount, 40)}]]\n`;
        text += `- **Size / Lines**: ${file.lineCount} lines\n`;
        if (symList.length > 0) {
          text += `- **Key Symbols**: ${symList.map((s) => `\`${s.name}\` (${s.kind}, lines ${s.startLine}-${s.endLine})`).join(", ")}\n`;
        }
        if (parsed?.imports && parsed.imports.length > 0) {
          text += `- **Imports**: \`${parsed.imports.slice(0, 4).join("`, `")}\`\n`;
        }
        text += `\n`;
      }
    } else {
      text += `No direct file matches found for "${message}". You can browse the full file tree or try queries like *"architecture"*, *"dependencies"*, or a specific directory name.\n\n`;
    }
  }

  text += `\n---\n`;
  text += `> **Deterministic Code Analysis Mode Active**\n`;
  text += `> Generated deterministically from repository structure and local syntax parsing.\n`;

  return text;
}
