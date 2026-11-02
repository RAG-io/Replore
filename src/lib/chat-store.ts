"use client";

import { Block } from "@/core/chat/events";

export interface Citation {
  path: string;
  start: number;
  end: number;
  valid: boolean;
  permalink: string;
}

export interface ChatMessage {
  id: string;
  role: "user" | "assistant";
  text: string;
  stage?: string;
  filesUsed?: { path: string; lines: number }[];
  citations?: Citation[];
  block?: Block;
  structuredOverview?: {
    summary: string;
    language?: string;
    stars?: number;
    forks?: number;
    defaultBranch?: string;
  };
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
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
  } catch {
    return [];
  }
}

export function getChatSession(id: string): ChatSession | null {
  if (!id) return null;
  const sessions = loadChatSessions();
  return sessions.find((s) => s.id === id) || null;
}

export function saveChatSession(session: ChatSession): void {
  if (typeof window === "undefined") return;
  try {
    const sessions = loadChatSessions();
    const existingIndex = sessions.findIndex((s) => s.id === session.id);
    if (existingIndex >= 0) {
      sessions[existingIndex] = { ...session, updatedAt: Date.now() };
    } else {
      sessions.unshift({ ...session, updatedAt: Date.now() });
    }
    // Keep max 30 sessions in storage
    const trimmed = sessions.slice(0, 30);
    localStorage.setItem(STORAGE_KEY, JSON.stringify(trimmed));
    notifyChange();
  } catch (err) {
    console.error("Failed to save chat session", err);
  }
}

export function deleteChatSession(id: string): void {
  if (typeof window === "undefined") return;
  try {
    const sessions = loadChatSessions().filter((s) => s.id !== id);
    localStorage.setItem(STORAGE_KEY, JSON.stringify(sessions));
    notifyChange();
  } catch (err) {
    console.error("Failed to delete chat session", err);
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

export function createNewSession(initialTitle: string, repo: string, messages: ChatMessage[] = []): ChatSession {
  const session: ChatSession = {
    id: `chat_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    title: initialTitle.trim().slice(0, 50) || "New Chat",
    repo,
    createdAt: Date.now(),
    updatedAt: Date.now(),
    messages,
  };
  saveChatSession(session);
  return session;
}
