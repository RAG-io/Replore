"use client";

import React, { useState, useRef, useEffect } from "react";
import { useSearchParams } from "next/navigation";
import { repoPath } from "@/lib/repo-params";
import {
  Send,
  Square,
  ExternalLink,
  Copy,
  Check,
  FileCode2,
  RotateCw,
  X,
  AlertTriangle,
} from "lucide-react";

import {
  ChatMessage,
  Citation,
  getChatSession,
  saveChatSession,
  createNewSession,
} from "@/lib/chat-store";

const CHIPS = [
  { label: "Summarize this repository", action: "overview" },
  { label: "Explain this file", action: "explain_file" },
  { label: "Show architecture overview", action: "architecture" },
  { label: "Where should I start reading?", action: "start_reading" },
  { label: "How do I run this project?", action: "how_to_run" },
] as const;

export function ChatView({ owner, repo }: { owner: string; repo: string }) {
  const searchParams = useSearchParams();
  const chatId = searchParams.get("id");

  const [activeSessionId, setActiveSessionId] = useState<string | null>(chatId);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState("");
  const [isStreaming, setIsStreaming] = useState(false);
  const [activeStage, setActiveStage] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [rateLimitError, setRateLimitError] = useState(false);

  // Citation drawer
  const [selectedCitation, setSelectedCitation] = useState<Citation | null>(null);

  const abortControllerRef = useRef<AbortController | null>(null);
  const messagesEndRef = useRef<HTMLDivElement>(null);

  // Load chat session if ?id= is present in URL
  useEffect(() => {
    let ignore = false;
    queueMicrotask(() => {
      if (ignore) return;
      if (chatId) {
        const session = getChatSession(chatId);
        if (session) {
          setMessages(session.messages || []);
          setActiveSessionId(session.id);
          return;
        }
      }
      setMessages([]);
      setActiveSessionId(null);
    });
    return () => {
      ignore = true;
    };
  }, [chatId]);

  // Sync latest messages to chat store
  useEffect(() => {
    if (activeSessionId && messages.length > 0) {
      const session = getChatSession(activeSessionId);
      if (session) {
        saveChatSession({
          ...session,
          messages,
        });
      }
    }
  }, [messages, activeSessionId]);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, activeStage]);

  const handleSend = React.useCallback(
    async (messageText: string, action?: string) => {
      if ((!messageText.trim() && !action) || isStreaming) return;

      const userText = messageText || (action ? action.replace(/_/g, " ") : "");
      const now = Date.now();
      const userMsg: ChatMessage = {
        id: `user_${now}`,
        role: "user",
        text: userText,
      };

      const assistantMsgId = `asst_${now}`;
      const initialAssistantMsg: ChatMessage = {
        id: assistantMsgId,
        role: "assistant",
        text: "",
      };

      let currentSessionId = activeSessionId;
      if (!currentSessionId) {
        const newSession = createNewSession(userText, `${owner}/${repo}`, [
          userMsg,
          initialAssistantMsg,
        ]);
        currentSessionId = newSession.id;
        setActiveSessionId(currentSessionId);
        if (typeof window !== "undefined") {
          window.history.replaceState(null, "", repoPath(owner, repo, "chat", { id: currentSessionId }));
        }
      }

    setMessages((prev) => [...prev, userMsg, initialAssistantMsg]);
    setInput("");
    setIsStreaming(true);
    setActiveStage("Indexing repository…");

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
          repo: `${owner}/${repo}`,
          question: userText,
          action,
          apiKey: customApiKey,
        }),
        signal: controller.signal,
      });

      if (!response.ok) {
        if (response.status === 429) {
          setRateLimitError(true);
          throw new Error("Quota or rate limit reached");
        }
        throw new Error("Failed to get chat response");
      }

      if (!response.body) throw new Error("No response body");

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

            if (event.type === "stage") {
              setActiveStage(event.data.message);
            } else if (event.type === "chunk") {
              setMessages((prev) =>
                prev.map((m) =>
                  m.id === assistantMsgId
                    ? { ...m, text: (m.text || "") + event.data.text }
                    : m
                )
              );
            } else if (event.type === "block" && event.data.blockType === "overview") {
              setMessages((prev) =>
                prev.map((m) =>
                  m.id === assistantMsgId
                    ? { ...m, structuredOverview: event.data.content }
                    : m
                )
              );
            } else if (event.type === "citations") {
              setMessages((prev) =>
                prev.map((m) =>
                  m.id === assistantMsgId
                    ? { ...m, citations: event.data.citations }
                    : m
                )
              );
            } else if (event.type === "error") {
              setMessages((prev) =>
                prev.map((m) =>
                  m.id === assistantMsgId
                    ? {
                        ...m,
                        text: (m.text || "") + `\n\n⚠️ Error: ${event.data.message}`,
                      }
                    : m
                )
              );
            }
          } catch {
            // Ignore partial lines
          }
        }
      }
    } catch (err: unknown) {
      if ((err as Error).name !== "AbortError") {
        setMessages((prev) =>
          prev.map((m) =>
            m.id === assistantMsgId
              ? {
                  ...m,
                  text:
                    (m.text || "") +
                    "\n\n[Generation stopped or an error occurred while streaming.]",
                }
              : m
          )
        );
      }
    } finally {
      setIsStreaming(false);
      setActiveStage(null);
      abortControllerRef.current = null;
    }
  }, [isStreaming, activeSessionId, owner, repo]);

  const handleStop = () => {
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
    }
  };

  const copyText = (id: string, text?: string) => {
    if (!text) return;
    navigator.clipboard.writeText(text);
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 2000);
  };

  return (
    <div className="max-w-[880px] mx-auto px-6 py-8 flex flex-col h-[calc(100vh-64px)] justify-between">
      {/* Header and Thread */}
      <div className="flex-1 overflow-y-auto space-y-6 pr-1 pb-4">
        {/* Header Block */}
        {messages.length === 0 && (
          <div className="text-center py-8 space-y-3">
            <h1 className="text-2xl font-bold tracking-tight text-[var(--text)]">
              Chat with your codebase
            </h1>
            <p className="text-xs sm:text-sm text-[var(--text-muted)] max-w-md mx-auto">
                  Ask questions about <span className="font-mono text-[var(--text)]">{owner}/{repo}</span> and get answers with citations checked against the source lines read.
            </p>
          </div>
        )}

        {/* Rate limit warning banner */}
        {rateLimitError && (
          <div className="p-3.5 rounded-[var(--radius-sm)] bg-[var(--danger)]/10 border border-[var(--danger)]/30 text-xs text-[var(--danger)] flex items-center justify-between">
            <div className="flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0" />
              <span>Daily question limit reached. You can add a Gemini API key in Settings or try again tomorrow at UTC midnight.</span>
            </div>
            <button
              type="button"
              onClick={() => setRateLimitError(false)}
              className="text-[var(--danger)] hover:text-white p-1"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {/* Five Chips */}
        {messages.length === 0 && (
          <div className="flex flex-wrap items-center justify-center gap-2 max-w-xl mx-auto pb-4">
            {CHIPS.map((chip) => (
              <button
                key={chip.action}
                type="button"
                onClick={() => handleSend("", chip.action)}
                className="px-3 py-1.5 rounded-[var(--radius-pill)] bg-[var(--bg-card)] border border-[var(--border)] hover:border-[var(--primary)] text-xs text-[var(--text-muted)] hover:text-[var(--text)] transition-colors cursor-pointer"
              >
                {chip.label}
              </button>
            ))}
          </div>
        )}

        {/* Message Thread */}
        {messages.map((msg) => (
          <div
            key={msg.id}
            className={`flex ${msg.role === "user" ? "justify-end" : "justify-start"}`}
          >
            {msg.role === "user" ? (
              <div className="max-w-[85%] p-3.5 px-4 rounded-[16px] rounded-tr-sm bg-[var(--bg-elevated)] border border-[var(--border)] text-xs sm:text-sm text-[var(--text)] leading-relaxed">
                {msg.text}
              </div>
            ) : (
              <div className="max-w-[95%] p-5 rounded-[var(--radius-card)] bg-[var(--bg-card)] border border-[var(--border)] space-y-4">
                {/* Assistant avatar & name */}
                <div className="flex items-center gap-2">
                  <div className="w-5 h-5 rounded-md bg-[var(--primary)] flex items-center justify-center text-[10px] font-bold text-white shrink-0">
                    R
                  </div>
                  <span className="text-xs font-semibold text-[var(--text)]">Replore</span>
                  {msg.citations && msg.citations.length > 0 && (
                    <span className="text-[10px] font-mono text-[var(--success)] ml-auto flex items-center gap-1">
                      <span className="w-1.5 h-1.5 rounded-full bg-[var(--success)]" />
                      Verified
                    </span>
                  )}
                </div>

                {/* Structured Overview Block */}
                {msg.structuredOverview && (
                  <div className="p-4 rounded-[var(--radius-sm)] bg-[var(--bg-elevated)] border border-[var(--border)] space-y-3">
                    <h4 className="text-xs font-bold text-[var(--text)]">Repository Overview</h4>
                    <p className="text-xs text-[var(--text-muted)] leading-relaxed">
                      {msg.structuredOverview.summary}
                    </p>
                    {/* Facts Grid */}
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-1 font-mono text-[11px]">
                      <div className="p-2 rounded bg-[var(--bg-card)] border border-[var(--border)]">
                        <span className="text-[var(--text-subtle)] block">Language</span>
                        <span className="text-[var(--text)] font-semibold">{msg.structuredOverview.language || "Unknown"}</span>
                      </div>
                      <div className="p-2 rounded bg-[var(--bg-card)] border border-[var(--border)]">
                        <span className="text-[var(--text-subtle)] block">Stars</span>
                        <span className="text-[var(--text)] font-semibold">{msg.structuredOverview.stars?.toLocaleString() || "—"}</span>
                      </div>
                      <div className="p-2 rounded bg-[var(--bg-card)] border border-[var(--border)]">
                        <span className="text-[var(--text-subtle)] block">Forks</span>
                        <span className="text-[var(--text)] font-semibold">{msg.structuredOverview.forks?.toLocaleString() || "—"}</span>
                      </div>
                      <div className="p-2 rounded bg-[var(--bg-card)] border border-[var(--border)]">
                        <span className="text-[var(--text-subtle)] block">Default Branch</span>
                        <span className="text-[var(--text)] font-semibold">{msg.structuredOverview.defaultBranch || "main"}</span>
                      </div>
                    </div>
                  </div>
                )}

                {/* Plain Text Message */}
                {msg.text && (
                  <div className="text-xs sm:text-sm leading-relaxed whitespace-pre-wrap text-[var(--text)] font-sans">
                    {msg.text}
                  </div>
                )}

                {/* Verified Citations Chips */}
                {msg.citations && msg.citations.length > 0 && (
                  <div className="pt-3 border-t border-[var(--border)] space-y-2">
                    <div className="text-[10px] font-mono text-[var(--text-subtle)] uppercase tracking-wider flex items-center gap-1">
                      <FileCode2 className="w-3 h-3 text-[var(--primary)]" />
                      <span>Verified Citations:</span>
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {msg.citations.map((cit, idx) => (
                        <button
                          key={idx}
                          type="button"
                          onClick={() => setSelectedCitation(cit)}
                          className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-[var(--radius-pill)] text-xs font-mono border transition-all cursor-pointer ${
                            cit.valid
                              ? "bg-[var(--primary-soft)] text-[var(--primary-hover)] border-[var(--primary)]/30 hover:border-[var(--primary)]"
                              : "bg-[var(--danger)]/10 text-[var(--danger)] border-[var(--danger)]/30"
                          }`}
                          title="Click to view verified code"
                        >
                          <span className="truncate max-w-[200px]">{cit.path}</span>
                          <span className="text-[10px] opacity-80">
                            :{cit.start}-{cit.end}
                          </span>
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {/* Footer / Copy */}
                {msg.text && (
                  <div className="flex items-center justify-end pt-1 border-t border-[var(--border)]">
                    <button
                      type="button"
                      onClick={() => copyText(msg.id, msg.text)}
                      className="p-1 rounded text-[var(--text-subtle)] hover:text-[var(--text)] transition-colors"
                      title="Copy response"
                    >
                      {copiedId === msg.id ? (
                        <Check className="w-3.5 h-3.5 text-[var(--success)]" />
                      ) : (
                        <Copy className="w-3.5 h-3.5" />
                      )}
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>
        ))}

        {/* Live streaming status pill */}
        {isStreaming && activeStage && (
          <div className="flex items-center gap-2 px-3 py-1.5 rounded-[var(--radius-pill)] bg-[var(--bg-elevated)] border border-[var(--primary)]/30 text-xs font-mono text-[var(--primary-hover)] w-fit animate-pulse">
            <RotateCw className="w-3 h-3 animate-spin text-[var(--primary)]" />
            <span>{activeStage}</span>
          </div>
        )}

        <div ref={messagesEndRef} />
      </div>

      {/* Composer (Large Pill Input with Round Send Button) */}
      <div className="pt-4">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            handleSend(input);
          }}
          className="relative flex items-center p-1.5 rounded-[var(--radius-pill)] bg-[var(--bg-input)] border border-[var(--border)] focus-within:border-[var(--primary)] transition-colors shadow-xl"
        >
          <input
            type="text"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder={`Ask anything about ${owner}/${repo}...`}
            disabled={isStreaming}
            className="w-full bg-transparent text-xs sm:text-sm text-[var(--text)] placeholder-[var(--text-subtle)] outline-none py-2 pl-4 pr-3"
            autoFocus
          />

          {isStreaming ? (
            <button
              type="button"
              onClick={handleStop}
              className="w-8 h-8 rounded-full bg-[var(--danger)]/20 text-[var(--danger)] hover:bg-[var(--danger)]/30 flex items-center justify-center transition-colors cursor-pointer shrink-0 mr-1"
              title="Stop generating"
            >
              <Square className="w-3.5 h-3.5 fill-current" />
            </button>
          ) : (
            <button
              type="submit"
              disabled={!input.trim()}
              className="w-8 h-8 rounded-full bg-[var(--cta-bg)] text-[var(--cta-text)] disabled:opacity-40 flex items-center justify-center transition-all cursor-pointer shrink-0 mr-1 shadow-sm"
              title="Send message"
            >
              <Send className="w-3.5 h-3.5" />
            </button>
          )}
        </form>
      </div>

      {/* Source Drawer for Citations */}
      {selectedCitation && (
        <div className="fixed inset-y-0 right-0 z-50 w-full max-w-md bg-[var(--bg-elevated)] border-l border-[var(--border-strong)] p-6 shadow-2xl space-y-4 flex flex-col animate-fade-in">
          <div className="flex items-center justify-between pb-3 border-b border-[var(--border)]">
            <div className="flex items-center gap-2 truncate">
              <FileCode2 className="w-4 h-4 text-[var(--primary)] shrink-0" />
              <div className="text-xs font-mono font-bold text-[var(--text)] truncate">
                {selectedCitation.path}
              </div>
            </div>
            <button
              type="button"
              onClick={() => setSelectedCitation(null)}
              className="text-[var(--text-subtle)] hover:text-[var(--text)] p-1 rounded-full"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="text-xs text-[var(--text-muted)] font-mono">
            Highlighted lines: {selectedCitation.start} – {selectedCitation.end}
          </div>

          <div className="flex-1 p-3.5 rounded-[var(--radius-sm)] bg-[var(--bg-card)] border border-[var(--border)] overflow-y-auto font-mono text-xs text-[var(--text)]">
            <div className="text-[var(--primary)] font-semibold mb-2">Source-line checked citation:</div>
            <div className="text-[var(--text-muted)] text-[11px] leading-relaxed">
              Lines {selectedCitation.start} to {selectedCitation.end} in <code className="text-[var(--text)]">{selectedCitation.path}</code> were retrieved from repository context and checked against the source lines read.
            </div>
          </div>

          {selectedCitation.permalink && (
            <a
              href={selectedCitation.permalink}
              target="_blank"
              rel="noopener noreferrer"
              className="btn-cta text-xs py-2.5 w-full text-center flex items-center justify-center gap-2"
            >
              <span>View Lines on GitHub</span>
              <ExternalLink className="w-3.5 h-3.5" />
            </a>
          )}
        </div>
      )}
    </div>
  );
}
