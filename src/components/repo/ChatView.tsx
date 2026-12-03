"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import Link from "next/link";
import { toast } from "sonner";
import {
  AlertTriangle,
  Check,
  ChevronDown,
  Copy,
  FileCode2,
  FileText,
  Loader2,
  MessageSquare,
  MoreHorizontal,
  Plus,
  RotateCw,
  Send,
  Share2,
  Square,
  ThumbsDown,
  ThumbsUp,
  Trash2,
  X,
} from "lucide-react";

import type { ChatEvent } from "@/core/chat/events";
import { trimChatHistory } from "@/lib/chat-client";
import { requestChatStream } from "@/lib/chat-client";
import {
  type ChatMessage,
  type ChatSession,
  createNewSession,
  getChatSession,
  getLatestSessionForRepo,
  saveChatSession,
} from "@/lib/chat-store";
import { friendlyErrorMessage, formatResetTimeLocal } from "@/lib/error-messages";
import { repoPath } from "@/lib/repo-params";
import { QUOTA_UPDATED_EVENT } from "@/lib/recents";
import type { ResolvedCitation } from "@/lib/citation-tokens";
import { messageToMarkdown } from "@/lib/chat-markdown";
import { useRepoSession } from "@/components/repo/RepoSessionProvider";
import { useShellPageAction } from "@/components/app-shell/page-action";
import { AnswerBlocks, FilesUsed } from "@/components/chat/AnswerBlocks";
import { CitationMarkdown } from "@/components/chat/CitationMarkdown";
import { SourceDrawer } from "@/components/repo/SourceDrawer";
import { FilePickerDialog } from "@/components/repo/FilePickerDialog";
import { ProvenanceBadge } from "@/components/ui/ProvenanceBadge";
import { CHAT_ANSWER_PROVENANCE } from "@/lib/provenance";

interface QuotaSnapshot {
  repos: { used: number; limit: number; remaining: number };
  questions: { used: number; limit: number; remaining: number };
  aiExtras: { used: number; limit: number; remaining: number };
  digests: { used: number; limit: number; remaining: number };
  cacheBytes: { used: number; limit: number; remaining: number };
  resetAt: string;
}

interface StageChip {
  stage: string;
  label: string;
  done: boolean;
}

interface QuickChip {
  label: string;
  action: "overview" | "explain_file" | "start_reading" | null;
  /** Sent to the model instead of the label when the chip needs a fuller instruction. */
  prompt?: string;
}

const CHIPS: QuickChip[] = [
  { label: "Summarize this repository", action: "overview" },
  { label: "Explain this file", action: "explain_file" },
  { label: "Show architecture overview", action: null },
  { label: "Where should I start reading?", action: "start_reading" },
  {
    label: "Explain this like I am 5",
    action: null,
    prompt:
      "Explain this repository as if I am five years old. Use plain everyday analogies and short sentences, avoid jargon, say what the project does, describe the main parts and how they fit together, then give one tiny example of how someone would use it.",
  },
];

const STAGE_FALLBACK: Record<string, string> = {
  indexing: "Indexing repository…",
  selecting: "Selecting files…",
  reading: "Reading files…",
  writing: "Writing answer…",
  verifying: "Verifying citations…",
};

function makeId(prefix: string): string {
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
}

function historyContent(message: ChatMessage): string {
  if (message.text) return message.text;
  if (message.blocks && message.blocks.length > 0) {
    return message.blocks
      .map((block) => (block.type === "markdown" ? block.data.text : block.type.replace(/_/g, " ")))
      .join("\n");
  }
  return "";
}

function timeLabel(timestamp: number): string {
  return new Date(timestamp).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
}

export function ChatView({ owner, repo }: { owner: string; repo: string }) {
  const searchParams = useSearchParams();
  const chatId = searchParams.get("id");
  const sharedQuestion = searchParams.get("q");
  const pinnedParam = searchParams.get("pinned");
  const repoKey = `${owner}/${repo}`;

  const session = useRepoSession();
  const ready = session.status === "ready";

  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState("");
  const [pinnedFiles, setPinnedFiles] = useState<string[]>([]);
  const [streaming, setStreaming] = useState(false);
  const [stages, setStages] = useState<StageChip[]>([]);
  const [quota, setQuota] = useState<QuotaSnapshot | null>(null);
  const [quotaError, setQuotaError] = useState<{ code: string; message: string } | null>(null);
  const [sourceCitation, setSourceCitation] = useState<ResolvedCitation | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<Record<string, 1 | -1>>({});
  const [commentFor, setCommentFor] = useState<string | null>(null);
  const [comment, setComment] = useState("");
  const [shareFor, setShareFor] = useState<string | null>(null);
  const [menuFor, setMenuFor] = useState<string | null>(null);
  const [picker, setPicker] = useState<"explain" | "pin" | null>(null);
  const [plusOpen, setPlusOpen] = useState(false);
  const [filesOpen, setFilesOpen] = useState(false);

  const abortRef = useRef<AbortController | null>(null);
  const endRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const sessionIdRef = useRef<string | null>(null);
  const messagesRef = useRef<ChatMessage[]>([]);
  const [sessionId, setSessionId] = useState<string | null>(null);

  const commitSha = session.commitSha ?? messages.find((m) => m.meta?.commitSha)?.meta?.commitSha;

  useEffect(() => {
    messagesRef.current = messages;
  }, [messages]);

  useEffect(() => {
    sessionIdRef.current = sessionId;
  }, [sessionId]);

  // Restore the most recent conversation for this repository (last 20 messages).
  useEffect(() => {
    const stored: ChatSession | null = chatId
      ? getChatSession(chatId)
      : getLatestSessionForRepo(repoKey);
    const restored = stored?.messages.slice(-20) ?? [];
    messagesRef.current = restored;
    sessionIdRef.current = stored?.id ?? null;
    queueMicrotask(() => {
      setMessages(restored);
      setSessionId(stored?.id ?? null);
      if (sharedQuestion) setInput(sharedQuestion);
    });
  }, [chatId, repoKey, sharedQuestion]);

  // Files can hand a file to Chat through ?pinned=path.
  useEffect(() => {
    if (!pinnedParam) return;
    const paths = pinnedParam
      .split(",")
      .map((path) => path.trim())
      .filter(Boolean)
      .slice(0, 5);
    if (paths.length > 0) {
      queueMicrotask(() => setPinnedFiles(paths));
    }
  }, [pinnedParam]);

  // Read the live visitor quota.
  useEffect(() => {
    let ignore = false;
    fetch("/api/quota")
      .then(async (response) => {
        if (!response.ok) return null;
        return (await response.json()) as QuotaSnapshot;
      })
      .then((snapshot) => {
        if (!ignore && snapshot) setQuota(snapshot);
      })
      .catch(() => {});
    return () => {
      ignore = true;
    };
  }, []);

  useEffect(() => {
    const onQuota = (event: Event) => {
      const detail = (event as CustomEvent<QuotaSnapshot | undefined>).detail;
      if (detail?.questions) setQuota(detail);
    };
    window.addEventListener(QUOTA_UPDATED_EVENT, onQuota);
    return () => window.removeEventListener(QUOTA_UPDATED_EVENT, onQuota);
  }, []);

  useEffect(() => {
    const onCitation = (event: Event) => {
      setSourceCitation((event as CustomEvent<ResolvedCitation>).detail);
    };
    window.addEventListener("replore:open-citation", onCitation);
    return () => window.removeEventListener("replore:open-citation", onCitation);
  }, []);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [messages, stages]);

  useEffect(() => {
    if (!textareaRef.current) return;
    textareaRef.current.style.height = "auto";
    textareaRef.current.style.height = `${Math.min(textareaRef.current.scrollHeight, 160)}px`;
  }, [input, sharedQuestion]);

  const persist = useCallback(
    (next: ChatMessage[], title?: string) => {
      const trimmed = next.slice(-20);
      const id = sessionIdRef.current;
      if (!id) {
        if (trimmed.length === 0) return;
        const created = createNewSession(title ?? "New chat", repoKey, trimmed);
        sessionIdRef.current = created.id;
        setSessionId(created.id);
        if (typeof window !== "undefined") {
          window.history.replaceState(null, "", repoPath(owner, repo, "chat", { id: created.id }));
        }
        return;
      }
      const existing = getChatSession(id);
      const payload: ChatSession = existing
        ? { ...existing, messages: trimmed }
        : {
            id,
            title: title?.slice(0, 50) ?? "New chat",
            repo: repoKey,
            createdAt: Date.now(),
            updatedAt: Date.now(),
            messages: trimmed,
          };
      saveChatSession(payload);
    },
    [owner, repo, repoKey]
  );

  const updateAssistant = useCallback((id: string, updater: (message: ChatMessage) => ChatMessage) => {
    setMessages((current) => {
      const next = current.map((message) => (message.id === id ? updater(message) : message));
      messagesRef.current = next;
      return next;
    });
  }, []);

  const send = useCallback(
    async (
      rawText: string,
      options?: { action?: ChatMessage["requestAction"]; pinned?: string[]; displayText?: string }
    ) => {
      if (!ready || streaming) return;
      const text = rawText.trim().slice(0, 4000);
      if (!text && !options?.action) return;

      const pinned = (options?.pinned ?? pinnedFiles).slice(0, 5);
      const assistantId = makeId("asst");
      const questionText =
        options?.displayText ?? (text || CHIPS.find((chip) => chip.action === options?.action)?.label || "Repository summary");

      const userMessage: ChatMessage = {
        id: makeId("user"),
        role: "user",
        text: questionText,
        createdAt: Date.now(),
        status: "done",
      };
      const assistantMessage: ChatMessage = {
        id: assistantId,
        role: "assistant",
        text: "",
        blocks: [],
        createdAt: Date.now(),
        status: "streaming",
        question: questionText,
        requestText: text || questionText,
        requestAction: options?.action,
        pinnedFiles: pinned,
      };

      const history = trimChatHistory(
        messagesRef.current
          .filter((message) => message.status !== "error")
          .map((message) => ({ role: message.role, content: historyContent(message) }))
          .filter((turn) => turn.content.length > 0)
      );

      const nextMessages = [...messagesRef.current, userMessage, assistantMessage].slice(-20);
      messagesRef.current = nextMessages;
      setMessages(nextMessages);
      persist(nextMessages, questionText.slice(0, 50));
      setInput("");
      setPinnedFiles([]);
      setStreaming(true);
      setStages([]);
      setQuotaError(null);

      const controller = new AbortController();
      abortRef.current = controller;
      let sawMeta = false;
      let sawError = false;

      try {
        const apiKey =
          typeof window !== "undefined" ? localStorage.getItem("replore_gemini_api_key") : null;

        for await (const event of requestChatStream(
          {
            owner,
            repo,
            message: text || questionText,
            action: options?.action,
            pinnedFiles: pinned.length > 0 ? pinned : undefined,
            history: history.length > 0 ? history : undefined,
          },
          { apiKey, signal: controller.signal }
        )) {
          if (controller.signal.aborted) break;
          handleEvent(event);
        }

        if (!sawMeta && !sawError && !controller.signal.aborted) {
          updateAssistant(assistantId, (message) => ({ ...message, status: "done" }));
        }
      } catch (error: unknown) {
        if (controller.signal.aborted || (error as Error).name === "AbortError") {
          updateAssistant(assistantId, (message) => ({ ...message, status: "stopped" }));
        } else {
          const friendly = friendlyErrorMessage("INTERNAL");
          updateAssistant(assistantId, (message) => ({
            ...message,
            status: "error",
            error: { code: "INTERNAL", message: friendly, friendlyMessage: friendly },
          }));
        }
      } finally {
        abortRef.current = null;
        setStreaming(false);
        setStages((current) => current.map((stage) => ({ ...stage, done: true })));
        persist(messagesRef.current);
      }

      function handleEvent(event: ChatEvent) {
        if (event.type === "status") {
          const label =
            event.stage === "reading" && event.progress
              ? `Reading ${event.progress.total} files… (${event.progress.done}/${event.progress.total})`
              : (event.detail ?? STAGE_FALLBACK[event.stage] ?? "Working…");
          setStages((current) => {
            const last = current[current.length - 1];
            if (last?.stage === event.stage) {
              return current.map((stage, index) =>
                index === current.length - 1 ? { ...stage, label } : stage
              );
            }
            return [...current.map((stage) => ({ ...stage, done: true })), { stage: event.stage, label, done: false }];
          });
          return;
        }

        if (event.type === "files") {
          updateAssistant(assistantId, (message) => ({ ...message, filesUsed: event.files }));
          return;
        }

        if (event.type === "delta") {
          updateAssistant(assistantId, (message) => ({
            ...message,
            text: message.text + event.text,
          }));
          return;
        }

        if (event.type === "block") {
          updateAssistant(assistantId, (message) => ({
            ...message,
            blocks: [...(message.blocks ?? []), event.block],
          }));
          return;
        }

        if (event.type === "citations") {
          updateAssistant(assistantId, (message) => ({ ...message, citations: event.items }));
          return;
        }

        if (event.type === "meta") {
          sawMeta = true;
          updateAssistant(assistantId, (message) => ({
            ...message,
            meta: {
              messageId: event.messageId,
              cached: event.cached,
              provider: event.provider,
              model: event.model,
              commitSha: event.commitSha,
              suggestDiagram: event.suggestDiagram,
            },
          }));
          return;
        }

        if (event.type === "quota") {
          const snapshot = event.quota as QuotaSnapshot;
          if (snapshot?.questions) {
            setQuota(snapshot);
            if (typeof window !== "undefined") {
              window.dispatchEvent(new CustomEvent(QUOTA_UPDATED_EVENT, { detail: snapshot }));
            }
          }
          return;
        }

        if (event.type === "done") {
          setStages((current) => current.map((stage) => ({ ...stage, done: true })));
          updateAssistant(assistantId, (message) => ({ ...message, status: "done" }));
          return;
        }

        if (event.type === "error") {
          sawError = true;
          const friendly = friendlyErrorMessage(event.code, { resetAt: quota?.resetAt });
          updateAssistant(assistantId, (message) => ({
            ...message,
            status: "error",
            error: { code: event.code, message: event.message, friendlyMessage: friendly },
          }));
          if (event.code.startsWith("QUOTA_") || event.code === "BURST_LIMIT_EXCEEDED") {
            setQuotaError({ code: event.code, message: friendly });
          }
        }
      }
    },
    [owner, repo, ready, streaming, pinnedFiles, persist, quota?.resetAt, updateAssistant]
  );

  const stop = () => {
    abortRef.current?.abort();
  };

  const copy = async (message: ChatMessage) => {
    try {
      await navigator.clipboard.writeText(messageToMarkdown(message, owner, repo));
      setCopiedId(message.id);
      window.setTimeout(() => setCopiedId(null), 1600);
      toast.success("Copied answer");
    } catch {
      toast.error("The answer could not be copied.");
    }
  };

  const copyQuestionLink = async (message: ChatMessage) => {
    if (typeof window === "undefined") return;
    const url = `${window.location.origin}${repoPath(owner, repo, "chat", {
      q: message.question ?? message.text.slice(0, 160),
    })}`;
    try {
      await navigator.clipboard.writeText(url);
      toast.success("Question link copied");
      setShareFor(null);
    } catch {
      toast.error("The link could not be copied.");
    }
  };

  const sendFeedback = async (message: ChatMessage, rating: 1 | -1, text?: string) => {
    const sha = message.meta?.commitSha ?? commitSha;
    if (!sha) {
      toast.error("Feedback is available once the answer finishes.");
      return;
    }
    try {
      const response = await fetch("/api/feedback", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          owner,
          repo,
          commitSha: sha,
          rating,
          comment: text?.trim().slice(0, 500) || undefined,
        }),
      });
      if (!response.ok) throw new Error("Feedback could not be saved.");
      setFeedback((current) => ({ ...current, [message.id]: rating }));
      setCommentFor(null);
      setComment("");
      toast.success("Thanks for the feedback");
    } catch {
      toast.error("Feedback could not be saved.");
    }
  };

  const deleteMessage = (messageId: string) => {
    const next = messagesRef.current.filter((message) => message.id !== messageId);
    messagesRef.current = next;
    setMessages(next);
    persist(next);
    setMenuFor(null);
    toast.success("Message deleted from this browser");
  };

  const regenerate = (message: ChatMessage) => {
    setMenuFor(null);
    if (!message.question) return;
    void send(message.requestText ?? message.question, {
      action: message.requestAction,
      pinned: message.pinnedFiles,
      displayText: message.question,
    });
  };

  const handleChip = (chip: QuickChip) => {
    if (!ready || streaming) return;
    if (chip.action === "explain_file") {
      setPicker("explain");
      return;
    }
    if (chip.prompt) {
      void send(chip.prompt, { displayText: chip.label });
      return;
    }
    if (chip.action === null) {
      void send("Show architecture overview", { displayText: chip.label });
      return;
    }
    void send(chip.label, { action: chip.action, displayText: chip.label });
  };

  const questions = quota?.questions;
  const resetLabel = formatResetTimeLocal(quota?.resetAt);
  const hasConversation = messages.length > 0;

  const startNewChat = useCallback(() => {
    if (streaming) return;
    setMessages([]);
    messagesRef.current = [];
    setStages([]);
    setInput("");
    setPinnedFiles([]);
    setFeedback({});
    setCommentFor(null);
    setMenuFor(null);
    setShareFor(null);
    setSessionId(null);
    sessionIdRef.current = null;
    if (typeof window !== "undefined") {
      window.history.replaceState(null, "", repoPath(owner, repo, "chat"));
    }
  }, [owner, repo, streaming]);

  useShellPageAction(
    ready && hasConversation
      ? {
          label: "New chat",
          onClick: startNewChat,
          icon: "new",
          title: "Clear this conversation from view and ask a new question",
        }
      : null
  );

  return (
    <div className="shell-pane mx-auto flex w-full max-w-[880px] min-w-0 flex-col px-4 sm:px-6">
      <div className="min-h-0 flex-1 space-y-5 overflow-y-auto py-6 pr-1">
        <header className="space-y-1.5 pt-2">
          <p className="label">Ask the repository</p>
          <h1 className="text-xl font-semibold tracking-[-0.03em] text-[var(--text)]">
            Chat with your codebase
          </h1>
          <p className="max-w-lg text-xs text-[var(--text-muted)]">
            Answers cite the exact source lines they were verified against.
          </p>
        </header>

        <div className="flex flex-wrap items-center gap-1.5">
          {CHIPS.map((chip) => (
            <button
              key={chip.label}
              type="button"
              onClick={() => handleChip(chip)}
              disabled={!ready || streaming}
              className="rounded-[6px] border border-[var(--border)] bg-[var(--bg-card)] px-2.5 py-1 text-[11px] text-[var(--text-muted)] transition-colors hover:border-[var(--border-strong)] hover:text-[var(--text)] disabled:cursor-not-allowed disabled:opacity-50"
            >
              {chip.label}
            </button>
          ))}
        </div>

        {session.status === "opening" && (
          <div className="flex items-center gap-3 rounded-[var(--radius-md)] border border-[var(--border)] bg-[var(--bg-card)] px-4 py-3">
            <Loader2 className="h-4 w-4 animate-spin text-[var(--primary)]" />
            <div>
              <div className="text-xs font-medium text-[var(--text)]">
                {session.progressStage ?? "Preparing repository…"}
              </div>
              <div className="text-[11px] text-[var(--text-subtle)]">
                Answers unlock as soon as the index is ready.
              </div>
            </div>
          </div>
        )}

        {session.status === "failed" && session.error && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-[var(--radius-md)] border border-[var(--danger)]/30 bg-[var(--danger)]/10 px-4 py-3 text-xs text-[var(--danger)]">
            <div className="flex items-start gap-2">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{session.error.friendlyMessage}</span>
            </div>
            <button
              type="button"
              onClick={session.retry}
              className="rounded-[var(--radius-pill)] border border-[var(--danger)]/40 px-3 py-1 text-[11px] hover:bg-[var(--danger)]/10"
            >
              Try again
            </button>
          </div>
        )}

        {session.mode === "light" && (
          <div className="rounded-[var(--radius-md)] border border-[var(--warning)]/30 bg-[var(--warning)]/10 px-4 py-2.5 text-[11px] text-[var(--warning)]">
            Light mode: this repository is large, so files were indexed without full symbol parsing.
          </div>
        )}

        {!hasConversation && ready && (
          <div className="rounded-[var(--radius-card)] border border-dashed border-[var(--border-strong)] bg-[var(--bg-inset)] px-4 py-5">
            <div className="flex items-start gap-3">
              <MessageSquare className="mt-0.5 h-4 w-4 shrink-0 text-[var(--text-subtle)]" aria-hidden="true" />
              <div>
                <p className="text-xs font-medium text-[var(--text)]">No questions yet</p>
                <p className="mt-0.5 text-[11px] leading-relaxed text-[var(--text-subtle)]">
                  Ask about architecture, a specific file, or how to run the project.
                </p>
              </div>
            </div>
          </div>
        )}

        <div className="space-y-4">
          {messages.map((message) =>
            message.role === "user" ? (
              <div key={message.id} className="flex justify-end">
                <div className="max-w-[85%] rounded-[14px] rounded-tr-[4px] border border-[var(--border)] bg-[var(--bg-elevated)] px-3.5 py-2 text-[13px] leading-relaxed text-[var(--text)]">
                  <p className="whitespace-pre-wrap">{message.text}</p>
                  <div className="mt-1 text-right font-mono text-[9px] text-[var(--text-subtle)]">
                    {timeLabel(message.createdAt)}
                  </div>
                </div>
              </div>
            ) : (
              <AssistantCard
                key={message.id}
                message={message}
                owner={owner}
                repo={repo}
                sha={message.meta?.commitSha ?? commitSha}
                streaming={streaming && message.status === "streaming"}
                copied={copiedId === message.id}
                feedback={feedback[message.id]}
                commentOpen={commentFor === message.id}
                comment={comment}
                shareOpen={shareFor === message.id}
                menuOpen={menuFor === message.id}
                diagramAvailable
                onCopy={() => void copy(message)}
                onShare={() => setShareFor((current) => (current === message.id ? null : message.id))}
                onCopyQuestion={() => void copyQuestionLink(message)}
                onCopyMarkdown={() => void copy(message)}
                onThumbsUp={() => void sendFeedback(message, 1)}
                onThumbsDown={() => {
                  setFeedback((current) => ({ ...current, [message.id]: -1 }));
                  setCommentFor(message.id);
                  setComment("");
                }}
                onCommentChange={setComment}
                onCommentSubmit={() => void sendFeedback(message, -1, comment)}
                onMenu={() => setMenuFor((current) => (current === message.id ? null : message.id))}
                onRegenerate={() => regenerate(message)}
                onDelete={() => deleteMessage(message.id)}
                onReport={() =>
                  window.open("https://github.com/RAG-io/Replore/issues/new", "_blank", "noopener,noreferrer")
                }
              />
            )
          )}
        </div>

        {streaming && stages.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5">
            {stages.map((stage, index) => (
              <span
                key={`${stage.stage}-${index}`}
                className={`inline-flex items-center gap-1.5 rounded-[4px] border px-2 py-1 font-mono text-[10px] ${
                  stage.done
                    ? "border-[var(--border)] bg-[var(--bg-card)] text-[var(--text-subtle)]"
                    : "border-[var(--primary)]/35 bg-[var(--primary-soft)] text-[var(--primary-hover)]"
                }`}
              >
                {stage.done ? (
                  <Check className="h-3 w-3 text-[var(--success)]" />
                ) : (
                  <Loader2 className="h-3 w-3 animate-spin" />
                )}
                {stage.label}
              </span>
            ))}
          </div>
        )}

        <div ref={endRef} />
      </div>

      <div className="border-t border-[var(--border)] bg-[var(--bg)]/95 pb-[max(0.75rem,env(safe-area-inset-bottom,0px))] pt-3 backdrop-blur">
        <form
          onSubmit={(event) => {
            event.preventDefault();
            void send(input);
          }}
          className="rounded-[12px] border border-[var(--border)] bg-[var(--bg-inset)] p-2 transition-colors focus-within:border-[var(--primary)]/70 focus-within:ring-2 focus-within:ring-[var(--primary-soft)]"
        >
          <textarea
            ref={textareaRef}
            value={input}
            onChange={(event) => setInput(event.target.value.slice(0, 4000))}
            onKeyDown={(event) => {
              if (event.key === "Enter" && !event.shiftKey) {
                event.preventDefault();
                void send(input);
              }
            }}
            rows={1}
            maxLength={4000}
            disabled={!ready || streaming}
            placeholder="Ask anything about this repository..."
            className="max-h-40 w-full resize-none bg-transparent px-2 py-1.5 text-xs text-[var(--text)] outline-none placeholder:text-[var(--text-subtle)] disabled:opacity-60 sm:text-sm"
          />

          <div className="mt-1 flex items-center gap-1.5">
            <div className="relative">
              <button
                type="button"
                onClick={() => setPlusOpen((current) => !current)}
                disabled={!ready || streaming}
                aria-label="Add context"
                className="flex h-8 w-8 items-center justify-center rounded-full border border-[var(--border)] text-[var(--text-muted)] transition-colors hover:border-[var(--border-strong)] hover:text-[var(--text)] disabled:opacity-40"
              >
                <Plus className="h-4 w-4" />
              </button>
              {plusOpen && (
                <div className="absolute bottom-full left-0 z-20 mb-2 w-40 overflow-hidden rounded-[var(--radius-sm)] border border-[var(--border-strong)] bg-[var(--bg-elevated)] shadow-xl">
                  <button
                    type="button"
                    onClick={() => {
                      setPlusOpen(false);
                      setPicker("pin");
                    }}
                    className="flex w-full items-center gap-2 px-3 py-2 text-left text-[11px] text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text)]"
                  >
                    <FileCode2 className="h-3.5 w-3.5" />
                    Pin files…
                  </button>
                </div>
              )}
            </div>

            {pinnedFiles.length > 0 && (
              <div className="relative">
                <button
                  type="button"
                  onClick={() => setFilesOpen((current) => !current)}
                  className="inline-flex items-center gap-1 rounded-[4px] border border-[var(--primary)]/35 bg-[var(--primary-soft)] px-2 py-1 text-[10px] font-medium text-[var(--primary-hover)]"
                >
                  <FileText className="h-3 w-3" />
                  Files {pinnedFiles.length}
                  <ChevronDown className="h-3 w-3" />
                </button>
                {filesOpen && (
                  <div className="absolute bottom-full left-0 z-20 mb-2 w-64 rounded-[var(--radius-sm)] border border-[var(--border-strong)] bg-[var(--bg-elevated)] p-2 shadow-xl">
                    {pinnedFiles.map((path) => (
                      <div key={path} className="flex items-center justify-between gap-2 px-1 py-0.5">
                        <span className="truncate font-mono text-[10px] text-[var(--text-muted)]">{path}</span>
                        <button
                          type="button"
                          onClick={() =>
                            setPinnedFiles((current) => current.filter((item) => item !== path))
                          }
                          aria-label={`Remove ${path}`}
                          className="text-[var(--text-subtle)] hover:text-[var(--danger)]"
                        >
                          <X className="h-3 w-3" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            <span className="ml-auto font-mono text-[10px] text-[var(--text-subtle)]">
              {questions ? `Questions ${questions.used}/${questions.limit}` : "Questions —"}
            </span>
            {input.length > 3600 && (
              <span className="font-mono text-[10px] text-[var(--text-subtle)]">{input.length}/4000</span>
            )}

            {streaming ? (
              <button
                type="button"
                onClick={stop}
                aria-label="Stop generating"
                className="flex h-8 w-8 items-center justify-center rounded-full bg-[var(--danger)]/20 text-[var(--danger)] transition-colors hover:bg-[var(--danger)]/30"
              >
                <Square className="h-3.5 w-3.5 fill-current" />
              </button>
            ) : (
              <button
                type="submit"
                disabled={!ready || !input.trim()}
                aria-label="Send message"
                className="flex h-8 w-8 items-center justify-center rounded-[7px] bg-[var(--primary)] text-[var(--primary-ink)] transition-colors hover:bg-[var(--primary-hover)] disabled:opacity-40"
              >
                <Send className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
        </form>

        <p className="mt-2 text-center font-mono text-[9px] uppercase tracking-wider text-[var(--text-subtle)]">
          Answers are AI-generated. Verify important details. · Resets {resetLabel}
        </p>
      </div>

      <FilePickerDialog
        open={picker !== null}
        owner={owner}
        repo={repo}
        multiple={picker === "pin"}
        onClose={() => setPicker(null)}
        onPick={(paths) => {
          if (picker === "explain") {
            const path = paths[0];
            if (path) {
              void send(`Explain ${path}`, {
                action: "explain_file",
                pinned: [path],
                displayText: `Explain ${path}`,
              });
            }
            return;
          }
          setPinnedFiles(paths.slice(0, 5));
        }}
      />

      <SourceDrawer
        owner={owner}
        repo={repo}
        sha={commitSha}
        citation={sourceCitation}
        onClose={() => setSourceCitation(null)}
      />

      {quotaError && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Daily limit reached"
          className="fixed inset-0 z-[70] flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
        >
          <div className="w-full max-w-md rounded-[var(--radius-card)] border border-[var(--border-strong)] bg-[var(--bg-elevated)] p-6 shadow-2xl">
            <h3 className="text-base font-semibold text-[var(--text)]">Daily limit reached</h3>
            <p className="mt-2 text-xs leading-relaxed text-[var(--text-muted)]">
              {quotaError.message}
            </p>
            <div className="mt-3 rounded-[var(--radius-sm)] border border-[var(--border)] bg-[var(--bg-card)] px-3 py-2 font-mono text-[11px] text-[var(--text-subtle)]">
              Resets {resetLabel}
            </div>
            {quotaError.code === "QUOTA_QUESTIONS_EXHAUSTED" && (
              <Link
                href={repoPath(owner, repo, "digest")}
                className="btn-secondary-pill mt-4 w-full py-2 text-xs"
              >
                Generate a digest instead
              </Link>
            )}
            <div className="mt-2 flex items-center gap-2">
              <button
                type="button"
                onClick={() => setQuotaError(null)}
                className="btn-cta flex-1 py-2 text-xs"
              >
                Got it
              </button>
              <Link href="/pricing" className="btn-secondary-pill py-2 text-xs">
                View limits
              </Link>
            </div>
          </div>
        </div>
      )}

    </div>
  );
}

function AssistantCard({
  message,
  owner,
  repo,
  sha,
  streaming,
  copied,
  feedback,
  commentOpen,
  comment,
  shareOpen,
  menuOpen,
  diagramAvailable,
  onCopy,
  onShare,
  onCopyQuestion,
  onCopyMarkdown,
  onThumbsUp,
  onThumbsDown,
  onCommentChange,
  onCommentSubmit,
  onMenu,
  onRegenerate,
  onDelete,
  onReport,
}: {
  message: ChatMessage;
  owner: string;
  repo: string;
  sha?: string;
  streaming: boolean;
  copied: boolean;
  feedback?: 1 | -1;
  commentOpen: boolean;
  comment: string;
  shareOpen: boolean;
  menuOpen: boolean;
  diagramAvailable: boolean;
  onCopy: () => void;
  onShare: () => void;
  onCopyQuestion: () => void;
  onCopyMarkdown: () => void;
  onThumbsUp: () => void;
  onThumbsDown: () => void;
  onCommentChange: (value: string) => void;
  onCommentSubmit: () => void;
  onMenu: () => void;
  onRegenerate: () => void;
  onDelete: () => void;
  onReport: () => void;
}) {
  const verifiedCitations = message.citations?.filter((citation) => citation.valid).length ?? 0;
  const totalCitations = message.citations?.length ?? 0;

  return (
    <article className="flex gap-2.5">
      <div className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-[7px] border border-[var(--border)] bg-[var(--bg-elevated)] font-mono text-[11px] font-semibold text-[var(--text)]">
        R
      </div>
      <div className="min-w-0 flex-1 rounded-[var(--radius-card)] border border-[var(--border)] bg-[var(--bg-card)] p-4">
        <div className="mb-3 flex items-center gap-2">
          <span className="text-xs font-semibold text-[var(--text)]">Replore</span>
          <span className="rounded-[var(--radius-pill)] border border-[var(--border)] px-1.5 py-0.5 font-mono text-[9px] text-[var(--text-subtle)]">
            <ProvenanceBadge kind={CHAT_ANSWER_PROVENANCE} compact />
          </span>
          {message.meta?.cached && (
            <span className="font-mono text-[9px] text-[var(--text-subtle)]">cached</span>
          )}
        </div>

        {message.blocks && message.blocks.length > 0 && (
          <div className="mb-3">
            <AnswerBlocks blocks={message.blocks} owner={owner} repo={repo} sha={sha} />
          </div>
        )}

        {message.text && <CitationMarkdown text={message.text} citations={message.citations} />}

        {message.status === "streaming" && !message.text && (
          <div className="space-y-2 py-1" aria-label="Writing answer">
            <div className="h-2.5 w-4/5 animate-pulse rounded bg-[var(--bg-hover)]" />
            <div className="h-2.5 w-3/5 animate-pulse rounded bg-[var(--bg-hover)]" />
          </div>
        )}

        {message.error && (
          <div className="mt-3 flex items-start gap-2 rounded-[var(--radius-sm)] border border-[var(--danger)]/30 bg-[var(--danger)]/10 px-3 py-2 text-[11px] text-[var(--danger)]">
            <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
            <span>{message.error.friendlyMessage ?? message.error.message}</span>
          </div>
        )}

        {message.status === "stopped" && (
          <p className="mt-2 font-mono text-[10px] text-[var(--text-subtle)]">Stopped</p>
        )}

        {message.filesUsed && message.filesUsed.length > 0 && (
          <div className="mt-3">
            <FilesUsed files={message.filesUsed} owner={owner} repo={repo} sha={sha} />
          </div>
        )}

        {message.meta?.suggestDiagram && diagramAvailable && !streaming && (
          <Link
            href={repoPath(owner, repo, "diagram")}
            className="mt-3 inline-flex items-center gap-1.5 rounded-[5px] border border-[var(--primary)]/35 bg-[var(--primary-soft)] px-2.5 py-1 text-[11px] text-[var(--primary-hover)] transition-colors hover:border-[var(--primary)] hover:text-[var(--text)]"
          >
            Open diagram
          </Link>
        )}

        {!streaming && message.status !== "streaming" && (
          <p className="mt-3 flex flex-wrap items-center gap-x-2 font-mono text-[10px] text-[var(--text-subtle)]">
            <span>{message.meta?.model ?? "unknown model"}</span>
            <span aria-hidden="true">·</span>
            <span>
              {verifiedCitations} of {totalCitations} citations verified
            </span>
          </p>
        )}

        {!streaming && message.status !== "streaming" && (
          <div className="mt-2 flex items-center justify-between border-t border-[var(--border)] pt-2">
            <div className="relative flex items-center gap-0.5">
              <button
                type="button"
                onClick={onCopy}
                aria-label="Copy answer"
                className="rounded p-1.5 text-[var(--text-subtle)] hover:bg-[var(--bg-hover)] hover:text-[var(--text)]"
              >
                {copied ? <Check className="h-3.5 w-3.5 text-[var(--success)]" /> : <Copy className="h-3.5 w-3.5" />}
              </button>
              <button
                type="button"
                onClick={onShare}
                aria-label="Share answer"
                className="rounded p-1.5 text-[var(--text-subtle)] hover:bg-[var(--bg-hover)] hover:text-[var(--text)]"
              >
                <Share2 className="h-3.5 w-3.5" />
              </button>
              {shareOpen && (
                <div className="absolute bottom-full left-0 z-20 mb-1 w-56 overflow-hidden rounded-[var(--radius-sm)] border border-[var(--border-strong)] bg-[var(--bg-elevated)] shadow-xl">
                  <button
                    type="button"
                    onClick={onCopyQuestion}
                    className="block w-full px-3 py-2 text-left text-[11px] text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text)]"
                  >
                    Copy link to this question
                  </button>
                  <button
                    type="button"
                    onClick={onCopyMarkdown}
                    className="block w-full px-3 py-2 text-left text-[11px] text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text)]"
                  >
                    Copy as Markdown
                  </button>
                </div>
              )}
              <button
                type="button"
                onClick={onThumbsUp}
                aria-label="Helpful"
                className={`rounded p-1.5 hover:bg-[var(--bg-hover)] ${
                  feedback === 1 ? "text-[var(--success)]" : "text-[var(--text-subtle)] hover:text-[var(--text)]"
                }`}
              >
                <ThumbsUp className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={onThumbsDown}
                aria-label="Not helpful"
                className={`rounded p-1.5 hover:bg-[var(--bg-hover)] ${
                  feedback === -1 ? "text-[var(--danger)]" : "text-[var(--text-subtle)] hover:text-[var(--text)]"
                }`}
              >
                <ThumbsDown className="h-3.5 w-3.5" />
              </button>
            </div>

            <div className="relative flex items-center gap-2">
              <span className="font-mono text-[9px] text-[var(--text-subtle)]">
                {timeLabel(message.createdAt)}
              </span>
              <button
                type="button"
                onClick={onMenu}
                aria-label="Message actions"
                className="rounded p-1 text-[var(--text-subtle)] hover:bg-[var(--bg-hover)] hover:text-[var(--text)]"
              >
                <MoreHorizontal className="h-4 w-4" />
              </button>
              {menuOpen && (
                <div className="absolute bottom-full right-0 z-20 mb-1 w-52 overflow-hidden rounded-[var(--radius-sm)] border border-[var(--border-strong)] bg-[var(--bg-elevated)] shadow-xl">
                  <button
                    type="button"
                    onClick={onRegenerate}
                    className="flex w-full items-center gap-2 px-3 py-2 text-left text-[11px] text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text)]"
                  >
                    <RotateCw className="h-3.5 w-3.5" />
                    <span className="flex-1">Regenerate</span>
                    <span className="font-mono text-[9px] text-[var(--text-subtle)]">uses quota</span>
                  </button>
                  <button
                    type="button"
                    onClick={onDelete}
                    className="flex w-full items-center gap-2 px-3 py-2 text-left text-[11px] text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text)]"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    Delete message
                  </button>
                  <button
                    type="button"
                    onClick={onReport}
                    className="flex w-full items-center gap-2 px-3 py-2 text-left text-[11px] text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text)]"
                  >
                    <AlertTriangle className="h-3.5 w-3.5" />
                    Report a problem
                  </button>
                </div>
              )}
            </div>
          </div>
        )}

        {commentOpen && (
          <div className="mt-3 rounded-[var(--radius-sm)] border border-[var(--border)] bg-[var(--bg-elevated)] p-3">
            <label className="text-[10px] font-mono uppercase tracking-wider text-[var(--text-subtle)]">
              What was wrong? (optional)
            </label>
            <textarea
              value={comment}
              onChange={(event) => onCommentChange(event.target.value.slice(0, 500))}
              rows={3}
              className="mt-2 w-full resize-none rounded-[var(--radius-sm)] border border-[var(--border)] bg-[var(--bg-input)] px-3 py-2 text-xs text-[var(--text)] outline-none focus:border-[var(--primary)]"
              placeholder="A short note helps us improve answers."
            />
            <div className="mt-2 flex items-center justify-between">
              <span className="font-mono text-[9px] text-[var(--text-subtle)]">{comment.length}/500</span>
              <button type="button" onClick={onCommentSubmit} className="btn-cta px-3 py-1.5 text-[11px]">
                Send feedback
              </button>
            </div>
          </div>
        )}
      </div>
    </article>
  );
}
