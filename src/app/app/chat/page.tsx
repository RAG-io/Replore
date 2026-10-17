"use client";

import { useState, useRef, useEffect, Suspense } from "react";
import Link from "next/link";
import { useSearchParams, useRouter } from "next/navigation";
import { useActiveRepo } from "@/lib/repo-context";
import { Logo } from "@/components/brand/Logo";
import {
  Send,
  Square,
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
  Plus,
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
  { label: "Find potential bugs", action: "bugs" },
  { label: "Explain this file", action: "explain_file" },
  { label: "Show architecture overview", action: "architecture" },
  { label: "Find good first issues", action: "good_first_issues" },
  { label: "How can I contribute?", action: "contribute" },
] as const;

function ChatPageInner() {
  const { owner, repo } = useActiveRepo();
  const searchParams = useSearchParams();
  const router = useRouter();
  const chatId = searchParams.get("id");

  const [activeSessionId, setActiveSessionId] = useState<string | null>(chatId);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState("");
  const [isStreaming, setIsStreaming] = useState(false);
  const [activeStage, setActiveStage] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [rateLimitError, setRateLimitError] = useState(false);

  // Source drawer for citations
  const [selectedCitation, setSelectedCitation] = useState<Citation | null>(null);

  const abortControllerRef = useRef<AbortController | null>(null);
  const messagesEndRef = useRef<HTMLDivElement>(null);

  // Load chat session if ?id= is present in URL
  useEffect(() => {
    if (chatId) {
      const session = getChatSession(chatId);
      if (session) {
        setMessages(session.messages || []);
        setActiveSessionId(session.id);
        return;
      }
    }
    // New chat / fresh view
    setMessages([]);
    setActiveSessionId(null);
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

  const handleStartNewChat = () => {
    if (isStreaming && abortControllerRef.current) {
      abortControllerRef.current.abort();
      setIsStreaming(false);
    }
    setMessages([]);
    setActiveSessionId(null);
    router.push("/app/chat");
  };

  const handleSend = async (messageText: string, action?: string) => {
    if ((!messageText.trim() && !action) || isStreaming) return;

    const userText = messageText || (action ? action.replace(/_/g, " ") : "");
    const userMsg: ChatMessage = {
      id: `user_${Date.now()}`,
      role: "user",
      text: userText,
    };

    const assistantMsgId = `asst_${Date.now()}`;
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
        window.history.replaceState(null, "", `/app/chat?id=${currentSessionId}`);
      }
    }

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
      {/* Top Action Bar when inside an active conversation */}
      {messages.length > 0 && (
        <div className="flex items-center justify-between pt-3 pb-1 px-1 border-b border-white/[0.04]">
          <div className="text-xs text-slate-400 font-medium truncate flex items-center gap-2">
            <span className="w-2 h-2 rounded-full bg-cyan-400 inline-block animate-pulse" />
            <span>Chatting with <strong className="text-white">{owner}/{repo}</strong></span>
          </div>
          <button
            type="button"
            onClick={handleStartNewChat}
            className="flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-medium text-slate-300 hover:text-white bg-[#0b1325] border border-white/[0.08] hover:border-cyan-500/40 transition-colors shadow-sm"
            title="Start new conversation"
          >
            <Plus className="w-3.5 h-3.5 text-cyan-400" />
            <span>New Chat</span>
          </button>
        </div>
      )}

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
        {/* Welcome / Header Block (Reference ui.png) */}
        {messages.length === 0 && (
          <div className="text-center py-8 space-y-4">
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full text-xs font-mono tracking-wider text-cyan-400 bg-cyan-500/10 border border-cyan-500/20 uppercase">
              Code Intelligence
            </div>
            <h1 className="text-3xl font-bold tracking-tight text-white">
              Chat with your codebase
            </h1>
            <p className="text-xs sm:text-sm text-slate-400 max-w-md mx-auto leading-relaxed">
              Ask questions, analyze issues, explore architecture, and get guidance for contributions on <span className="text-cyan-400 font-semibold">{owner}/{repo}</span>.
            </p>

            {/* Suggestion Chips */}
            <div className="flex flex-wrap items-center justify-center gap-2.5 max-w-2xl mx-auto pt-4">
              {CHIPS.map((chip) => (
                <button
                  key={chip.action}
                  onClick={() => handleSend("", chip.action)}
                  disabled={isStreaming}
                  className="px-4 py-2 rounded-xl bg-[#0b1325] border border-white/[0.08] hover:border-cyan-400/50 hover:bg-[#101c36] text-slate-300 hover:text-white text-xs sm:text-sm font-medium transition-all shadow-sm cursor-pointer disabled:opacity-50"
                >
                  {chip.label}
                </button>
              ))}
            </div>
          </div>
        )}

        {/* Message Thread */}
        {messages.map((msg) => (
          <div
            key={msg.id}
            className={`flex gap-3 ${msg.role === "user" ? "justify-end" : "justify-start"}`}
          >
            {msg.role === "assistant" && (
              <div className="w-8 h-8 rounded-xl bg-gradient-to-br from-[#00b4d8] to-[#0077b6] flex items-center justify-center text-white flex-shrink-0 mt-1 shadow-md shadow-cyan-500/20">
                <Logo size="sm" showText={false} />
              </div>
            )}

            <div
              className={`max-w-[85%] rounded-2xl p-4 space-y-3 ${
                msg.role === "user"
                  ? "bg-[#0d2040] border border-cyan-500/30 text-white rounded-br-none"
                  : "bg-[#0b1325]/90 border border-white/[0.08] text-slate-200 rounded-bl-none shadow-lg"
              }`}
            >
              {/* Files loaded indicator pill */}
              {msg.filesUsed && msg.filesUsed.length > 0 && (
                <div className="flex flex-wrap gap-1.5 pb-2 border-b border-white/[0.06]">
                  {msg.filesUsed.map((f, i) => (
                    <span
                      key={i}
                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-[#070c18] border border-white/[0.08] text-[10px] font-mono text-cyan-300"
                    >
                      <FileCode className="w-3 h-3 text-[#00b4d8]" />
                      <span className="truncate max-w-[150px]">{f.path}</span>
                      <span className="text-slate-500">({f.lines}L)</span>
                    </span>
                  ))}
                </div>
              )}

              {/* Structured Overview Block */}
              {msg.block?.type === "overview" && (
                <div className="space-y-4">
                  <div className="text-sm font-semibold text-white">
                    Here&apos;s an overview of the <span className="text-cyan-400 font-mono">{owner}/{repo}</span> repository:
                  </div>

                  <div className="p-3.5 rounded-xl bg-[#080d1c] border border-white/[0.06] text-xs text-slate-300 leading-relaxed">
                    {msg.block.data.summary}
                  </div>

                  {/* Facts Grid */}
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs font-mono">
                    <div className="p-2.5 rounded-lg bg-[#070c18] border border-white/[0.06] flex items-center gap-2 text-slate-300">
                      <span className="w-2 h-2 rounded-full bg-cyan-400" />
                      <span>{msg.block.data.language || "TypeScript"}</span>
                    </div>
                    <div className="p-2.5 rounded-lg bg-[#070c18] border border-white/[0.06] flex items-center gap-2 text-slate-300">
                      <Star className="w-3.5 h-3.5 text-amber-400" />
                      <span>{msg.block.data.stars || "Public"}</span>
                    </div>
                    <div className="p-2.5 rounded-lg bg-[#070c18] border border-white/[0.06] flex items-center gap-2 text-slate-300">
                      <GitFork className="w-3.5 h-3.5 text-blue-400" />
                      <span>{msg.block.data.forks || "Public"}</span>
                    </div>
                    <div className="p-2.5 rounded-lg bg-[#070c18] border border-white/[0.06] flex items-center gap-2 text-slate-300">
                      <GitBranch className="w-3.5 h-3.5 text-emerald-400" />
                      <span>{msg.block.data.defaultBranch || "main"}</span>
                    </div>
                  </div>

                  {/* Key Areas */}
                  {msg.block.data.keyAreas && (
                    <div className="space-y-1.5 pt-2">
                      <div className="text-xs font-mono text-slate-400 uppercase">Key Modules</div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        {msg.block.data.keyAreas.map((area: { path: string; description: string }, idx: number) => (
                          <div
                            key={idx}
                            className="p-2.5 rounded-lg bg-[#070c18] border border-white/[0.06] flex items-center justify-between text-xs"
                          >
                            <span className="font-mono text-cyan-300 flex items-center gap-1.5">
                              <Folder className="w-3.5 h-3.5 text-[#00b4d8]" />
                              {area.path}
                            </span>
                            <span className="text-slate-500 text-[11px]">{area.description}</span>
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
                        className="p-3 rounded-xl bg-[#080d1c] border border-white/[0.06] hover:border-cyan-500/40 flex items-center justify-between gap-3 block transition-colors"
                      >
                        <div className="space-y-1">
                          <div className="text-xs font-semibold text-white">
                            <span className="text-cyan-400 font-mono mr-1.5">#{iss.number}</span>
                            {iss.title}
                          </div>
                          <div className="flex items-center gap-1.5">
                            {iss.labels.map((l: string, i: number) => (
                              <span key={i} className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-cyan-500/10 text-cyan-300 border border-cyan-500/20">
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

              {/* Message text */}
              {msg.text && (
                <div className="text-xs sm:text-sm leading-relaxed whitespace-pre-wrap font-sans text-slate-200">
                  {msg.text}
                </div>
              )}

              {/* Citations Badges */}
              {msg.citations && msg.citations.length > 0 && (
                <div className="pt-2 border-t border-white/[0.06] space-y-1.5">
                  <div className="text-[10px] font-mono text-slate-400 uppercase tracking-wider flex items-center gap-1">
                    <FileCode className="w-3 h-3 text-[#00b4d8]" />
                    <span>Verified Citations:</span>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {msg.citations.map((cit, idx) => (
                      <button
                        key={idx}
                        onClick={() => setSelectedCitation(cit)}
                        className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-mono border transition-all cursor-pointer ${
                          cit.valid
                            ? "bg-cyan-950/40 text-cyan-300 border-cyan-500/30 hover:border-cyan-400"
                            : "bg-red-950/40 text-red-300 border-red-500/30"
                        }`}
                        title="Click to view verified code"
                      >
                        <span className="truncate max-w-[200px]">{cit.path}</span>
                        <span className="text-[10px] text-cyan-400/80">
                          L{cit.start}-{cit.end}
                        </span>
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {/* Message Footer / Copy button */}
              {msg.role === "assistant" && msg.text && (
                <div className="flex items-center justify-end gap-2 pt-1 border-t border-white/[0.04]">
                  <button
                    onClick={() => copyText(msg.id, msg.text)}
                    className="p-1 rounded text-slate-500 hover:text-slate-300 transition-colors"
                    title="Copy message"
                  >
                    {copiedId === msg.id ? (
                      <Check className="w-3.5 h-3.5 text-emerald-400" />
                    ) : (
                      <Copy className="w-3.5 h-3.5" />
                    )}
                  </button>
                </div>
              )}
            </div>
          </div>
        ))}

        {/* Live streaming status pill */}
        {isStreaming && activeStage && (
          <div className="flex items-center gap-2 px-3 py-1.5 rounded-full bg-[#0b1325] border border-cyan-500/30 text-xs font-mono text-cyan-300 w-fit animate-pulse">
            <RefreshCw className="w-3 h-3 animate-spin text-[#00b4d8]" />
            <span>{activeStage}</span>
          </div>
        )}

        <div ref={messagesEndRef} />
      </div>

      {/* Input Form at Bottom */}
      <div className="py-4">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            handleSend(input);
          }}
          className="flex items-center gap-2 p-2 rounded-2xl bg-[#0b1325] border border-white/[0.08] focus-within:border-cyan-500/50 focus-within:shadow-[0_0_20px_rgba(0,180,216,0.15)] transition-all shadow-xl"
        >
          <input
            type="text"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder={`Ask anything about ${owner}/${repo} (e.g. "How does reconciliation work?")...`}
            disabled={isStreaming}
            className="flex-1 bg-transparent border-none outline-none text-xs sm:text-sm text-white placeholder-slate-500 px-3 py-1 font-sans"
          />

          {isStreaming ? (
            <button
              type="button"
              onClick={handleStop}
              className="p-2.5 rounded-xl bg-red-500/20 text-red-400 hover:bg-red-500/30 transition-colors cursor-pointer"
              title="Stop generating"
            >
              <Square className="w-4 h-4 fill-current" />
            </button>
          ) : (
            <button
              type="submit"
              disabled={!input.trim()}
              className="p-2.5 rounded-xl bg-gradient-to-r from-[#00b4d8] to-[#0077b6] hover:from-[#48cae4] hover:to-[#0096c7] text-white disabled:opacity-50 transition-all shadow-md shadow-cyan-500/25 cursor-pointer"
              title="Send message"
            >
              <Send className="w-4 h-4" />
            </button>
          )}
        </form>
      </div>

      {/* Source Drawer for Citations */}
      {selectedCitation && (
        <div className="fixed inset-y-0 right-0 z-50 w-full max-w-md bg-[#0a1122] border-l border-white/[0.08] p-6 shadow-2xl space-y-4 flex flex-col">
          <div className="flex items-center justify-between pb-3 border-b border-white/[0.08]">
            <div className="flex items-center gap-2">
              <FileCode className="w-4 h-4 text-[#00b4d8]" />
              <div className="text-xs font-mono font-bold text-white truncate max-w-[260px]">
                {selectedCitation.path}
              </div>
            </div>
            <button
              onClick={() => setSelectedCitation(null)}
              className="text-slate-400 hover:text-white"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          <div className="text-xs text-slate-400 font-mono">
            Highlighted lines: {selectedCitation.start} – {selectedCitation.end}
          </div>

          <div className="flex-1 p-3 rounded-xl bg-[#070c18] border border-white/[0.06] overflow-y-auto font-mono text-xs text-white">
            <div className="text-cyan-400 font-semibold mb-2">Verified Citation Target:</div>
            <div className="text-slate-400 text-[11px] leading-relaxed">
              Lines {selectedCitation.start} to {selectedCitation.end} in {selectedCitation.path} were loaded into the context window and verified against the actual repository tree.
            </div>
          </div>

          {selectedCitation.permalink && (
            <Link
              href={selectedCitation.permalink}
              target="_blank"
              rel="noopener noreferrer"
              className="flex items-center justify-center gap-2 w-full py-2.5 rounded-xl bg-gradient-to-r from-[#00b4d8] to-[#0077b6] hover:from-[#48cae4] hover:to-[#0096c7] text-xs font-semibold text-white transition-all shadow-md shadow-cyan-500/20"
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

export default function ChatPage() {
  return (
    <Suspense
      fallback={
        <div className="flex items-center justify-center h-[calc(100vh-56px)] text-xs text-slate-500 font-mono">
          Loading conversation...
        </div>
      }
    >
      <ChatPageInner />
    </Suspense>
  );
}
