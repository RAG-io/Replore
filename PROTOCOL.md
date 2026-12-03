# Replore Chat Pipeline Protocol (NDJSON)

This document specifies the exact NDJSON streaming protocol for the chat pipeline (`POST /api/chat` and `scripts/cli-ask.ts`).

---

## 1. Transport & Stream Format

- **HTTP Method:** `POST`
- **Route:** `/api/chat`
- **Content-Type:** `application/x-ndjson; charset=utf-8`
- **Cache-Control:** `no-store`
- **X-Accel-Buffering:** `no`
- **Framing:** Line-delimited JSON. Every frame is a single valid JSON object terminated by `\n`.
- **Stream Termination:** The route emits `quota` immediately before `done`, then closes the stream. `error` may end a stream early; a final `quota` snapshot is still attempted unless the client aborted.

---

## 2. Request Schema

```ts
export interface ChatRequest {
  owner: string;
  repo: string;
  message: string; // max 4,000 characters
  action?: "overview" | "explain_file" | "start_reading" | "how_to_run" | "explain_simple";
  pinnedFiles?: string[]; // max 5 files
  history?: Array<{
    role: "user" | "assistant";
    content: string;
  }>; // max 6 messages, max 6,000 characters combined
}
```

### Constraints & Guards
1. **Origin Header:** Must match application origin (`NEXT_PUBLIC_APP_URL` or same-origin host).
2. **Burst Limiter:** 30 expensive POSTs per minute per visitor.
3. **Repository Format:** Strict `{owner}/{repo}` with reserved-word validation.
4. **History Scope:** Chat history exists strictly in client browser memory (never persisted to database).
5. **Quota Reservation:**
   - Free-text questions reserve 1 question unit (`q:questions:{actorId}:{day}`).
   - Deterministic chips (`action="start_reading"` and `action="how_to_run"`) charge **0 units**.
   - `action="overview"` reuses cached summary (0 units) or consumes 1 `ai_extras` unit on miss.
   - `action="explain_simple"` is a free-text question with a plain-language answer: no citations, no file paths, no code, and no "Files used" footer.
   - BYOK requests (`x-replore-gemini-key`) bypass question and AI-extras quotas.

---

## 3. Streaming Event Types

The stream emits a sequence of typed events conforming to the discriminated union `ChatEvent`:

### 3.1 Status Event (`type: "status"`)
Emitted as the pipeline advances through stages:
```json
{
  "type": "status",
  "stage": "indexing" | "selecting" | "reading" | "writing" | "verifying",
  "detail": "Loading 8 selected repository files...",
  "progress": { "done": 4, "total": 8 }
}
```

### 3.2 Files Event (`type: "files"`)
Emitted after candidate selection and loading into prompt context:
```json
{
  "type": "files",
  "files": [
    { "path": "src/index.ts", "lines": 142 }
  ],
  "mode": "full" | "lite"
}
```

### 3.3 Delta Event (`type: "delta"`)
Emitted repeatedly as answer tokens stream from the LLM:
```json
{
  "type": "delta",
  "text": "The router dispatches requests..."
}
```

### 3.4 Block Event (`type: "block"`)
Emitted for rich structured responses:
- **`overview`**: Repository summary, star/fork counts, language breakdown, key areas, explore suggestions.
- **`start_reading`**: Deterministic reading list ordered from README, entry points, and high-in-degree modules.
- **`how_to_run`**: Verbatim build and run commands extracted from manifests and README code blocks.
- **`markdown`**: Standalone formatted markdown block.

### 3.5 Citations Event (`type: "citations"`)
Emitted during the post-stream verification stage. Every citation has been strictly validated against the loaded line numbers:
```json
{
  "type": "citations",
  "items": [
    {
      "path": "src/router.ts",
      "start": 12,
      "end": 28,
      "valid": true,
      "permalink": "https://github.com/owner/repo/blob/abcdef123/src/router.ts#L12-L28"
    }
  ]
}
```
*Rule:* Citations that fail verification (`valid: false`) are sanitized into plain text with a marker and never rendered as links.

### 3.6 Meta Event (`type: "meta"`)
Emitted upon answer completion with execution metadata:
```json
{
  "type": "meta",
  "messageId": "msg_1730000000000",
  "cached": false,
  "provider": "gemini",
  "model": "gemini-flash-lite-latest",
  "commitSha": "abcdef1234567890",
  "suggestDiagram": true
}
```
`suggestDiagram: true` is emitted when the question expressed architecture intent. Deterministic chip responses use `provider: "deterministic"` and `model: "none"`; cache replays use `provider: "cache"` and `model: "cache"`.

### 3.7 Quota Event (`type: "quota"`)
Emitted immediately before `done` (the route owns terminal ordering, including cache replays) with the visitor's updated quota usage:
```json
{
  "type": "quota",
  "quota": {
    "tier": "visitor",
    "repos": { "used": 1, "limit": 3, "remaining": 2 },
    "questions": { "used": 4, "limit": 15, "remaining": 11 },
    "aiExtras": { "used": 0, "limit": 6, "remaining": 6 },
    "cacheBytes": { "used": 204800, "limit": 10485760, "remaining": 10280960 },
    "resetAt": "2026-11-16T00:01:00.000Z"
  }
}
```

### 3.8 Done Event (`type: "done"`)
Indicates successful end of stream:
```json
{ "type": "done" }
```

### 3.9 Error Event (`type: "error"`)
Emitted when execution halts with a failure:
```json
{
  "type": "error",
  "code": "QUOTA_QUESTIONS_EXHAUSTED",
  "message": "Daily question quota reached. Resets at UTC midnight.",
  "retryAfterSec": 3600
}
```

---

## 4. Error Codes & Quota Effects

| Error Code | HTTP Status | Description | Quota Effect |
|---|---|---|---|
| `INVALID_INPUT` | 400 | Request validation failure (body, bounds, types, empty message without action) | No quota charged |
| `INVALID_JSON` | 400 | Malformed JSON body | No quota charged |
| `FORBIDDEN` | 403 | Origin check failed | No quota charged |
| `BURST_LIMIT_EXCEEDED` | 429 | Burst rate limiter triggered (> 30/min) | No quota charged |
| `QUOTA_QUESTIONS_EXHAUSTED` | 429 | Visitor daily question allowance reached | No quota charged |
| `QUOTA_BACKEND_DOWN` | 503 | Quota storage unavailable (fail closed) | No quota charged |
| `INDEX_FAILED` | 500 / 503 | Repository indexing encountered an error | Unit refunded |
| `GLOBAL_LLM_BUSY` | 503 | Upstream provider daily cap reached or circuit broken | Unit refunded |
| `LLM_TIMEOUT` | 504 | Upstream LLM call or time-to-first-token exceeded | Unit refunded |
| `LLM_ERROR` | - | Provider failed before the first token | Unit refunded |
| `LLM_STREAM_ERROR` | - | Provider stream failed after partial output | Unit refunded |
| `INTERNAL_ERROR` | - | Route caught an unexpected pipeline failure | Unit refunded |
| `CLIENT_ABORTED` | - | Client cancelled before first delta chunk was yielded | Unit refunded |
| `CACHE_HIT` | - | Replayed from answer cache | Unit refunded |

