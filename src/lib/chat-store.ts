"use client";

import type { Block, CitationItem } from "@/core/chat/events";

export const MAX_STORED_MESSAGES = 20;

export interface ChatMessage {
  id: string;
  role: "user" | "assistant";
  text: string;
  blocks?: Block[];
  stage?: string;
  filesUsed?: { path: string; lines: number }[];
  citations?: CitationItem[];
  meta?: {
    messageId: string;
    cached: boolean;
    provider: string;
    model: string;
    commitSha: string;
    suggestDiagram?: boolean;
  };
  question?: string;
  /** Full instruction sent to the model when the visible question is a short label. */
  requestText?: string;
  requestAction?: "overview" | "explain_file" | "start_reading" | "how_to_run" | "explain_simple";
  pinnedFiles?: string[];
  createdAt: number;
  status?: "streaming" | "done" | "stopped" | "error";
  error?: { code: string; message: string; friendlyMessage?: string };
}

export interface ChatSession {
  id: string;
  title: string;
  repo: string; // e.g. "facebook/react"
  createdAt: number;
  updatedAt: number;
  messages: ChatMessage[];
}

const STORAGE_KEY = "replore_chat_sessions";
export const CHAT_UPDATED_EVENT = "replore-chat-updated";

function notifyChange() {
  if (typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent(CHAT_UPDATED_EVENT));
  }
}

export function loadChatSessions(): ChatSession[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return (parsed as ChatSession[])
      .filter((session) => session && typeof session.id === "string")
      .map((session) => ({
        ...session,
        messages: Array.isArray(session.messages)
          ? session.messages.slice(-MAX_STORED_MESSAGES)
          : [],
      }))
      .sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
  } catch {
    return [];
  }
}

export function getChatSession(id: string): ChatSession | null {
  if (!id) return null;
  return loadChatSessions().find((session) => session.id === id) ?? null;
}

export function getLatestSessionForRepo(repo: string): ChatSession | null {
  return loadChatSessions().find((session) => session.repo === repo) ?? null;
}

export function saveChatSession(session: ChatSession): void {
  if (typeof window === "undefined") return;
  try {
    const sessions = loadChatSessions();
    const trimmedMessages = session.messages.slice(-MAX_STORED_MESSAGES);
    const next: ChatSession = {
      ...session,
      messages: trimmedMessages,
      updatedAt: Date.now(),
    };
    const existingIndex = sessions.findIndex((item) => item.id === session.id);
    if (existingIndex >= 0) {
      sessions[existingIndex] = next;
    } else {
      sessions.unshift(next);
    }
    localStorage.setItem(STORAGE_KEY, JSON.stringify(sessions.slice(0, 30)));
    notifyChange();
  } catch {
    // Local storage can be unavailable; chat still works for this session.
  }
}

export function deleteChatSession(id: string): void {
  if (typeof window === "undefined") return;
  try {
    const sessions = loadChatSessions().filter((session) => session.id !== id);
    localStorage.setItem(STORAGE_KEY, JSON.stringify(sessions));
    notifyChange();
  } catch {
    // ignore
  }
}

export function clearAllSessions(): void {
  if (typeof window === "undefined") return;
  try {
    localStorage.removeItem(STORAGE_KEY);
    notifyChange();
  } catch {
    // ignore
  }
}

export function createNewSession(
  initialTitle: string,
  repo: string,
  messages: ChatMessage[] = []
): ChatSession {
  const session: ChatSession = {
    id: `chat_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    title: initialTitle.trim().slice(0, 50) || "New Chat",
    repo,
    createdAt: Date.now(),
    updatedAt: Date.now(),
    messages: messages.slice(-MAX_STORED_MESSAGES),
  };
  saveChatSession(session);
  return session;
}
