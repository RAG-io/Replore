"use client";

import { useState, useRef, useEffect } from "react";
import Link from "next/link";
import { useActiveRepo } from "@/lib/repo-context";
import { Logo } from "@/components/brand/Logo";
import {
  Send,
  Square,
  Sparkles,
  ExternalLink,
  Copy,
  Check,
  FileCode,
  Folder,
  Star,
  GitFork,
  GitBranch,
  RefreshCw,
  X,
  ShieldAlert,
} from "lucide-react";

import { Block } from "@/core/chat/events";

interface Citation {
  path: string;
  start: number;
  end: number;
  valid: boolean;
  permalink: string;
}

interface Message {
  id: string;
  role: "user" | "assistant";
  text: string;
  stage?: string;
  filesUsed?: { path: string; lines: number }[];
  citations?: Citation[];
  block?: Block;
}

const CHIPS = [
  { label: "Summarize this repository", action: "overview" },
  { label: "Find good first issues", action: "good_first_issues" },
  { label: "How can I contribute?", action: "contribute" },
  { label: "Show architecture overview", action: "architecture" },
  { label: "Find potential bugs", action: "bugs" },
  { label: "Explain this file", action: "explain_file" },
] as const;

export default function ChatPage() {
  const { owner, repo } = useActiveRepo();
  const [messages, setMessages] = useState<Message[]>([]);
  const [input, setInput] = useState("");
  const [isStreaming, setIsStreaming] = useState(false);
  const [activeStage, setActiveStage] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [rateLimitError, setRateLimitError] = useState(false);

  // Source drawer for citations
  const [selectedCitation, setSelectedCitation] = useState<Citation | null>(null);

  const abortControllerRef = useRef<AbortController | null>(null);
  const messagesEndRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, activeStage]);

  const handleSend = async (messageText: string, action?: string) => {
    if ((!messageText.trim() && !action) || isStreaming) return;

    const userText = messageText || (action ? action.replace(/_/g, " ") : "");
    const userMsg: Message = {
      id: `user_${Date.now()}`,
      role: "user",
      text: userText,
    };

    const assistantMsgId = `asst_${Date.now()}`;
    const initialAssistantMsg: Message = {
      id: assistantMsgId,
      role: "assistant",
      text: "",
    };

    setMessages((prev) => [...prev, userMsg, initialAssistantMsg]);
    setInput("");
    setIsStreaming(true);
    setActiveStage("Indexing repository...");

    const controller = new AbortController();
    abortControllerRef.current = controller;

    try {
      const customApiKey =
        typeof window !== "undefined"
          ? localStorage.getItem("replore_gemini_api_key") || undefined
          : undefined;

      const response = await fetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          owner,
          repo,
          message: userText,
          action,
          apiKey: customApiKey,
        }),
        signal: controller.signal,
      });

      if (!response.ok) {
        if (response.status === 429) {
          setRateLimitError(true);
          setMessages((prev) => prev.filter((m) => m.id !== assistantMsgId));
          return;
        }
        throw new Error(`Server returned status ${response.status}`);
      }

      if (!response.body) {
        throw new Error("No response body stream received");
      }

      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";

      while (true) {
        const { value, done } = await reader.read();
        if (done) break;

        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split("\n");
        buffer = lines.pop() || "";

        for (const line of lines) {
          if (!line.trim()) continue;
          try {
            const event = JSON.parse(line);

            if (event.type === "status") {
              setActiveStage(event.detail || `${event.stage}...`);
            } else if (event.type === "files") {
              setMessages((prev) =>
                prev.map((m) =>
                  m.id === assistantMsgId ? { ...m, filesUsed: event.files } : m
                )
              );
            } else if (event.type === "delta") {
              setActiveStage(null);
              setMessages((prev) =>
                prev.map((m) =>
                  m.id === assistantMsgId ? { ...m, text: m.text + event.text } : m
                )
              );
            } else if (event.type === "block") {
              setActiveStage(null);
              setMessages((prev) =>
                prev.map((m) =>
                  m.id === assistantMsgId ? { ...m, block: event.block } : m
                )
              );
            } else if (event.type === "citations") {
              setMessages((prev) =>
                prev.map((m) =>
                  m.id === assistantMsgId ? { ...m, citations: event.items } : m
                )
              );
            } else if (event.type === "error") {
              setMessages((prev) =>
                prev.map((m) =>
                  m.id === assistantMsgId
                    ? { ...m, text: m.text + `\n\n**Error:** ${event.message}` }
                    : m
                )
              );
            }
          } catch {
            // ignore partial JSON parse error
          }
        }
      }
    } catch (err: unknown) {
      if ((err as Error).name !== "AbortError") {
        setMessages((prev) =>
          prev.map((m) =>
            m.id === assistantMsgId
              ? { ...m, text: m.text + `\n\n*Error streaming response: ${(err as Error).message}*` }
              : m
          )
        );
      }
    } finally {
      setIsStreaming(false);
      setActiveStage(null);
      abortControllerRef.current = null;
    }
  };

  const handleStop = () => {
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
      setIsStreaming(false);
      setActiveStage(null);
    }
  };

  const copyText = (id: string, text: string) => {
    navigator.clipboard.writeText(text);
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 2000);
  };

  return (
    <div className="flex flex-col h-[calc(100vh-56px)] max-w-5xl mx-auto px-4 relative">
      {/* Rate Limit Banner */}
      {rateLimitError && (
        <div className="mx-4 mt-4 p-4 rounded-2xl bg-amber-950/40 border border-amber-600/40 space-y-3">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-start gap-3">
              <div className="w-9 h-9 rounded-xl bg-amber-500/20 border border-amber-500/30 flex items-center justify-center flex-shrink-0">
                <ShieldAlert className="w-4 h-4 text-amber-400" />
              </div>
              <div className="space-y-1">
                <div className="text-sm font-semibold text-amber-200">GitHub API Rate Limit Reached</div>
                <p className="text-xs text-amber-300/80">
                  Unauthenticated API requests are limited to <strong>60 req/hr</strong>. Add a token for 5,000 req/hr.
                </p>
              </div>
            </div>
            <button
              onClick={() => setRateLimitError(false)}
              className="text-amber-500/60 hover:text-amber-300 flex-shrink-0"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
          <div className="font-mono text-xs text-amber-100 bg-black/30 rounded-lg p-3">
            <span className="text-amber-500/70"># Add to .env.local then restart pnpm dev{"\n"}</span>
            GITHUB_TOKEN=ghp_your_token_here
          </div>
          <a
            href="https://github.com/settings/tokens/new"
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1.5 text-xs text-amber-400 underline hover:text-amber-300"
          >
            <ExternalLink className="w-3 h-3" />
            Generate token (public_repo scope only)
          </a>
        </div>
      )}

      {/* Messages Scroll Area */}
      <div className="flex-1 overflow-y-auto py-6 space-y-6">
        {/* Welcome / Header Block */}
        <div className="text-center py-6 space-y-3">
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full text-xs font-mono tracking-wider text-[var(--primary)] bg-[var(--primary)]/10 border border-[var(--primary)]/20 uppercase">
            Feature F1 — Code Intelligence
          </div>
          <h1 className="text-3xl font-bold tracking-tight text-white">
            Chat with {owner}/{repo}
          </h1>
          <p className="text-xs text-[var(--text-muted)] max-w-md mx-auto">
            Ask any question about architecture, how features work, or request guided assistance with verifiable citations.
          </p>

          {/* Suggestion Chips */}
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 max-w-2xl mx-auto pt-4">
            {CHIPS.map((chip) => (
              <button
                key={chip.action}
                onClick={() => handleSend("", chip.action)}
                disabled={isStreaming}
                className="p-2.5 rounded-xl text-left bg-[var(--bg-elevated)] border border-[var(--border)] hover:border-[var(--primary)] text-xs font-medium text-[var(--text)] hover:text-white transition-all disabled:opacity-50"
              >
                <Sparkles className="w-3.5 h-3.5 text-[var(--primary)] mb-1" />
                <div>{chip.label}</div>
              </button>
            ))}
          </div>
        </div>

        {/* Message Thread */}
        {messages.map((msg) => (
          <div
            key={msg.id}
            className={`flex gap-3 ${msg.role === "user" ? "justify-end" : "justify-start"}`}
          >
            {msg.role === "assistant" && (
              <div className="w-8 h-8 rounded-xl bg-[var(--primary)]/20 border border-[var(--primary)]/30 flex items-center justify-center flex-shrink-0 mt-1">
                <Logo size="sm" showText={false} />
              </div>
            )}

            <div
              className={`max-w-[85%] rounded-2xl p-4 space-y-3 ${
                msg.role === "user"
                  ? "bg-[var(--primary)] text-white"
                  : "bg-[var(--bg-elevated)] border border-[var(--border)] text-[var(--text)]"
              }`}
            >
              {/* Structured Overview Block */}
              {msg.block?.type === "overview" && (
                <div className="space-y-4">
                  <div className="text-sm font-semibold text-white">
                    Here&apos;s an overview of the <span className="text-cyan-400 font-mono">{owner}/{repo}</span> repository:
                  </div>

                  <div className="p-3 rounded-xl bg-[var(--bg-card)] border border-[var(--border)] text-xs text-[var(--text)] leading-relaxed">
                    {msg.block.data.summary}
                  </div>

                  {/* Facts Grid */}
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs font-mono">
                    <div className="p-2.5 rounded-lg bg-[var(--bg-input)] border border-[var(--border)] flex items-center gap-2">
                      <span className="w-2 h-2 rounded-full bg-cyan-400" />
                      <span>{msg.block.data.language || "TypeScript"}</span>
                    </div>
                    <div className="p-2.5 rounded-lg bg-[var(--bg-input)] border border-[var(--border)] flex items-center gap-2">
                      <Star className="w-3.5 h-3.5 text-amber-400" />
                      <span>{msg.block.data.stars || "Public"}</span>
                    </div>
                    <div className="p-2.5 rounded-lg bg-[var(--bg-input)] border border-[var(--border)] flex items-center gap-2">
                      <GitFork className="w-3.5 h-3.5 text-blue-400" />
                      <span>{msg.block.data.forks || "Public"}</span>
                    </div>
                    <div className="p-2.5 rounded-lg bg-[var(--bg-input)] border border-[var(--border)] flex items-center gap-2">
                      <GitBranch className="w-3.5 h-3.5 text-emerald-400" />
                      <span>{msg.block.data.defaultBranch || "main"}</span>
                    </div>
                  </div>

                  {/* Key Areas */}
                  {msg.block.data.keyAreas && (
                    <div className="space-y-1.5 pt-2">
                      <div className="text-xs font-mono text-[var(--text-muted)] uppercase">Key Modules</div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        {msg.block.data.keyAreas.map((area: { path: string; description: string }, idx: number) => (
                          <div
                            key={idx}
                            className="p-2.5 rounded-lg bg-[var(--bg-input)] border border-[var(--border)] flex items-center justify-between text-xs"
                          >
                            <span className="font-mono text-cyan-300 flex items-center gap-1.5">
                              <Folder className="w-3.5 h-3.5 text-[var(--primary)]" />
                              {area.path}
                            </span>
                            <span className="text-[var(--text-subtle)] text-[11px]">{area.description}</span>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* Structured Issues List Block */}
              {msg.block?.type === "issues_list" && (
                <div className="space-y-3">
                  <div className="text-sm font-semibold text-white">
                    Top Ranked Good First Issues for <span className="text-cyan-400 font-mono">{owner}/{repo}</span>:
                  </div>
                  <div className="space-y-2">
                    {msg.block.data.issues.map((iss: { number: number; title: string; score: number; labels: string[] }) => (
                      <Link
                        key={iss.number}
                        href="/app/issues?preset=good_first"
                        className="p-3 rounded-xl bg-[var(--bg-input)] border border-[var(--border)] hover:border-[var(--primary)] flex items-center justify-between gap-3 block transition-colors"
                      >
                        <div className="space-y-1">
                          <div className="text-xs font-semibold text-white">
                            <span className="text-cyan-400 font-mono mr-1.5">#{iss.number}</span>
                            {iss.title}
                          </div>
                          <div className="flex items-center gap-1.5">
                            {iss.labels.map((l: string, i: number) => (
                              <span key={i} className="text-[10px] font-mono px-1.5 py-0.2 rounded bg-[var(--bg-active)] text-cyan-300">
                                {l}
                              </span>
                            ))}
                          </div>
                        </div>
                        <span className="text-[10px] font-mono px-2 py-1 rounded bg-emerald-950/40 text-emerald-400 border border-emerald-800/40 whitespace-nowrap">
                          Score +{iss.score}
                        </span>
                      </Link>
                    ))}
                  </div>
                </div>
              )}

              {/* Text content */}
              {msg.text && (
                <div className="text-xs sm:text-sm leading-relaxed whitespace-pre-wrap font-sans">
                  {msg.text}
                </div>
              )}

              {/* Verifiable Citations */}
              {msg.citations && msg.citations.length > 0 && (
                <div className="pt-3 border-t border-[var(--border)] space-y-1.5">
                  <div className="text-[11px] font-mono text-[var(--text-muted)] uppercase tracking-wide flex items-center gap-1.5">
                    <FileCode className="w-3.5 h-3.5 text-[var(--primary)]" />
                    <span>Verified Citations ({msg.citations.filter((c) => c.valid).length} valid)</span>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {msg.citations.map((c, idx) => (
                      <button
                        key={idx}
                        onClick={() => setSelectedCitation(c)}
                        className={`text-[11px] font-mono px-2 py-0.5 rounded border transition-all ${
                          c.valid
                            ? "bg-cyan-950/40 border-cyan-800/50 text-cyan-300 hover:border-cyan-400 cursor-pointer"
                            : "bg-red-950/30 border-red-800/40 text-red-300 opacity-60 cursor-not-allowed"
                        }`}
                        title={c.valid ? "Click to view source lines" : "Citation could not be verified"}
                      >
                        {c.path}:{c.start}-{c.end} {!c.valid && "(unverified)"}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {/* Actions row */}
              {msg.role === "assistant" && (
                <div className="flex items-center justify-between pt-2 border-t border-[var(--border)] text-[11px] text-[var(--text-subtle)]">
                  <button
                    onClick={() => copyText(msg.id, msg.text)}
                    className="flex items-center gap-1 hover:text-white transition-colors"
                  >
                    {copiedId === msg.id ? (
                      <>
                        <Check className="w-3 h-3 text-emerald-400" />
                        <span>Copied</span>
                      </>
                    ) : (
                      <>
                        <Copy className="w-3 h-3" />
                        <span>Copy</span>
                      </>
                    )}
                  </button>
                  <span className="font-mono">Replore AI</span>
                </div>
              )}
            </div>
          </div>
        ))}

        {/* Live Stage Progress Indicator */}
        {activeStage && (
          <div className="flex items-center gap-2 px-4 py-2 rounded-xl bg-[var(--bg-elevated)] border border-[var(--primary)]/30 text-xs text-[var(--primary)] font-mono animate-pulse max-w-sm">
            <RefreshCw className="w-3.5 h-3.5 animate-spin" />
            <span>{activeStage}</span>
          </div>
        )}

        <div ref={messagesEndRef} />
      </div>

      {/* Composer Input */}
      <div className="py-4 border-t border-[var(--border)] bg-[var(--bg)]">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            handleSend(input);
          }}
          className="p-2 rounded-2xl bg-[var(--bg-elevated)] border border-[var(--border)] focus-within:border-[var(--primary)] transition-all flex items-center gap-2"
        >
          <input
            type="text"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder={`Ask anything about ${owner}/${repo} (e.g. "How does reconciliation work?")...`}
            disabled={isStreaming}
            className="flex-1 bg-transparent px-3 py-2 text-xs sm:text-sm text-white placeholder-[var(--text-subtle)] focus:outline-none"
          />

          {isStreaming ? (
            <button
              type="button"
              onClick={handleStop}
              className="p-2 rounded-xl bg-red-600 hover:bg-red-700 text-white transition-colors"
              title="Stop streaming"
            >
              <Square className="w-4 h-4 fill-current" />
            </button>
          ) : (
            <button
              type="submit"
              disabled={!input.trim()}
              className="p-2 rounded-xl bg-[var(--primary)] hover:bg-[var(--primary-hover)] text-white disabled:opacity-50 transition-colors shadow-sm"
              title="Send message"
            >
              <Send className="w-4 h-4" />
            </button>
          )}
        </form>
      </div>

      {/* Source Drawer for Citations */}
      {selectedCitation && (
        <div className="fixed inset-y-0 right-0 z-50 w-full max-w-md bg-[var(--bg-elevated)] border-l border-[var(--border)] p-6 shadow-2xl space-y-4 flex flex-col">
          <div className="flex items-center justify-between pb-3 border-b border-[var(--border)]">
            <div className="flex items-center gap-2">
              <FileCode className="w-4 h-4 text-[var(--primary)]" />
              <div className="text-xs font-mono font-bold text-white truncate max-w-[260px]">
                {selectedCitation.path}
              </div>
            </div>
            <button
              onClick={() => setSelectedCitation(null)}
              className="text-[var(--text-muted)] hover:text-white"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          <div className="text-xs text-[var(--text-muted)] font-mono">
            Highlighted lines: {selectedCitation.start} – {selectedCitation.end}
          </div>

          <div className="flex-1 p-3 rounded-xl bg-[var(--bg-input)] border border-[var(--border)] overflow-y-auto font-mono text-xs text-white">
            <div className="text-cyan-400 font-semibold mb-2">Verified Citation Target:</div>
            <div className="text-[var(--text-muted)] text-[11px] leading-relaxed">
              Lines {selectedCitation.start} to {selectedCitation.end} in {selectedCitation.path} were loaded into the context window and verified against the actual repository tree.
            </div>
          </div>

          {selectedCitation.permalink && (
            <Link
              href={selectedCitation.permalink}
              target="_blank"
              rel="noopener noreferrer"
              className="flex items-center justify-center gap-2 w-full py-2.5 rounded-xl bg-[var(--primary)] hover:bg-[var(--primary-hover)] text-xs font-semibold text-white transition-all shadow-sm"
            >
              <span>View Lines on GitHub</span>
              <ExternalLink className="w-3.5 h-3.5" />
            </Link>
          )}
        </div>
      )}
    </div>
  );
}
