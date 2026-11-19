import {
  ChatEventSchema,
  ChatRequestSchema,
  type ChatEvent,
  type ChatRequest,
} from "@/core/chat/events";

export const MAX_MESSAGE_CHARS = 4000;
export const MAX_HISTORY_MESSAGES = 6;
export const MAX_HISTORY_CHARS = 6000;
export const MAX_PINNED_FILES = 5;

export interface ChatTurn {
  role: "user" | "assistant";
  content: string;
}

export interface ChatRequestBodyInput {
  owner: string;
  repo: string;
  message: string;
  action?: ChatRequest["action"];
  pinnedFiles?: string[];
  history?: ChatTurn[];
}

/**
 * Keeps the newest turns that fit the request budget. The newest turn is
 * truncated rather than dropped when it alone exceeds the character limit.
 */
export function trimChatHistory<T extends ChatTurn>(messages: T[]): T[] {
  const recent = messages.filter((m) => m.content.length > 0).slice(-MAX_HISTORY_MESSAGES);
  const total = recent.reduce((sum, m) => sum + m.content.length, 0);
  if (total <= MAX_HISTORY_CHARS) return recent;

  const kept: T[] = [];
  let remaining = MAX_HISTORY_CHARS;
  for (let i = recent.length - 1; i >= 0; i -= 1) {
    const message = recent[i];
    if (!message || remaining <= 0) break;
    if (message.content.length <= remaining) {
      kept.unshift(message);
      remaining -= message.content.length;
      continue;
    }
    const truncated = { ...message, content: message.content.slice(0, remaining) };
    kept.unshift(truncated);
    remaining = 0;
  }
  return kept;
}

/** Builds a protocol-valid request. API keys never belong in this body. */
export function buildChatRequest(input: ChatRequestBodyInput): ChatRequest {
  return ChatRequestSchema.parse({
    owner: input.owner,
    repo: input.repo,
    message: input.message.slice(0, MAX_MESSAGE_CHARS),
    action: input.action,
    pinnedFiles: input.pinnedFiles?.slice(0, MAX_PINNED_FILES),
    history: input.history && input.history.length > 0 ? trimChatHistory(input.history) : undefined,
  });
}

export function buildChatHeaders(apiKey?: string | null): Record<string, string> {
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  const trimmed = apiKey?.trim();
  if (trimmed) headers["x-replore-gemini-key"] = trimmed;
  return headers;
}

/** Incremental NDJSON reader shared by the UI and protocol tests. */
export class NdjsonEventParser {
  private buffer = "";

  push(chunk: string): ChatEvent[] {
    this.buffer += chunk;
    const lines = this.buffer.split("\n");
    this.buffer = lines.pop() ?? "";
    return parseLines(lines);
  }

  flush(): ChatEvent[] {
    const remaining = this.buffer;
    this.buffer = "";
    return parseLines([remaining]);
  }
}

function parseLines(lines: string[]): ChatEvent[] {
  const events: ChatEvent[] = [];
  for (const line of lines) {
    const parsed = parseChatEventLine(line);
    if (parsed) events.push(parsed);
  }
  return events;
}

export function parseChatEventLine(line: string): ChatEvent | null {
  const trimmed = line.trim();
  if (!trimmed) return null;
  let json: unknown;
  try {
    json = JSON.parse(trimmed);
  } catch {
    return null;
  }
  const result = ChatEventSchema.safeParse(json);
  return result.success ? result.data : null;
}

export async function* parseNdjsonChunks(
  chunks: AsyncIterable<string> | Iterable<string>
): AsyncGenerator<ChatEvent> {
  const parser = new NdjsonEventParser();
  for await (const chunk of chunks) {
    for (const event of parser.push(chunk)) yield event;
  }
  for (const event of parser.flush()) yield event;
}

export async function* readChatEvents(
  stream: ReadableStream<Uint8Array>,
  signal?: AbortSignal
): AsyncGenerator<ChatEvent> {
  const reader = stream.getReader();
  const decoder = new TextDecoder();
  const parser = new NdjsonEventParser();

  try {
    while (true) {
      if (signal?.aborted) throw new DOMException("The request was aborted.", "AbortError");
      const { value, done } = await reader.read();
      if (done) break;
      for (const event of parser.push(decoder.decode(value, { stream: true }))) {
        yield event;
      }
    }
    for (const event of parser.flush()) yield event;
  } finally {
    reader.releaseLock();
  }
}

export interface ChatStreamOptions {
  apiKey?: string | null;
  signal?: AbortSignal;
  fetchImpl?: typeof fetch;
}

/** POSTs a chat request and yields validated protocol events. */
export async function* requestChatStream(
  input: ChatRequestBodyInput,
  options: ChatStreamOptions = {}
): AsyncGenerator<ChatEvent> {
  const body = buildChatRequest(input);
  const response = await (options.fetchImpl ?? fetch)("/api/chat", {
    method: "POST",
    headers: buildChatHeaders(options.apiKey),
    body: JSON.stringify(body),
    signal: options.signal,
  });

  if (!response.ok) {
    const payload = (await response.json().catch(() => null)) as
      | { error?: { code?: string; message?: string } }
      | null;
    yield {
      type: "error",
      code: payload?.error?.code ?? "INTERNAL",
      message: payload?.error?.message ?? "The answer could not be started.",
    };
    return;
  }

  if (!response.body) {
    yield { type: "error", code: "INTERNAL", message: "The answer stream was empty." };
    return;
  }

  yield* readChatEvents(response.body, options.signal);
}
