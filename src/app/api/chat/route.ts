import { NextRequest } from "next/server";
import { runChatPipeline, ChatPipelineRequest } from "@/core/chat/pipeline";
import { ChatRequestSchema } from "@/core/chat/events";
import { resolveActor } from "@/core/quota/actor";
import { checkBurstLimit } from "@/core/quota/burst";
import { reserveQuestionQuota, refundCounter, getActorQuotaUsage } from "@/core/quota/quota";
import { getGeminiByokKey } from "@/core/github/byok";
import { sanitizeErrorMessage } from "@/core/llm/redact";
import { env } from "@/core/config/env";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

function checkOrigin(req: NextRequest): boolean {
  const origin = req.headers.get("origin");
  if (!origin) return true; // Non-browser clients (CLI, curl, tests)
  try {
    const originHost = new URL(origin).host;
    const appUrl = env.NEXT_PUBLIC_APP_URL || "http://localhost:3000";
    const appHost = new URL(appUrl).host;
    const hostHeader = req.headers.get("host");
    return originHost === appHost || (hostHeader ? originHost === hostHeader : false);
  } catch {
    return false;
  }
}

export async function POST(req: NextRequest) {
  // 1. Origin check
  if (!checkOrigin(req)) {
    return new Response(
      JSON.stringify({ error: { code: "FORBIDDEN", message: "Cross-origin requests are blocked." } }),
      { status: 403, headers: { "Content-Type": "application/json" } }
    );
  }

  // 2. Parse JSON
  let rawBody: unknown;
  try {
    rawBody = await req.json();
  } catch {
    return new Response(
      JSON.stringify({ error: { code: "INVALID_JSON", message: "Malformed JSON body" } }),
      { status: 400, headers: { "Content-Type": "application/json" } }
    );
  }

  // 3. Schema validation
  const parseResult = ChatRequestSchema.safeParse(rawBody);
  if (!parseResult.success) {
    return new Response(
      JSON.stringify({
        error: {
          code: "INVALID_INPUT",
          message: "Invalid chat request format",
          details: parseResult.error.flatten(),
        },
      }),
      { status: 400, headers: { "Content-Type": "application/json" } }
    );
  }

  const { owner, repo, message, action, pinnedFiles, history } = parseResult.data;

  // 4. Resolve visitor identity
  const actor = await resolveActor(req.cookies, req.headers);

  // 5. Burst limiter (30/min on chat POSTs)
  const burst = await checkBurstLimit(actor.id, "chat", 30);
  if (!burst.allowed) {
    return new Response(
      JSON.stringify({
        error: {
          code: "BURST_LIMIT_EXCEEDED",
          message: "Too many chat requests. Please slow down.",
          retryAfterSec: burst.resetSec,
        },
      }),
      {
        status: 429,
        headers: {
          "Content-Type": "application/json",
          "Retry-After": String(burst.resetSec),
        },
      }
    );
  }

  // 6. Quota check
  const byokKey = getGeminiByokKey(req.headers);
  const isZeroChargeAction = action === "start_reading" || action === "how_to_run" || action === "overview";
  const shouldReserveQuestionQuota = !byokKey && !isZeroChargeAction;
  let didReserveQuestionQuota = false;

  if (shouldReserveQuestionQuota) {
    let reservation;
    try {
      reservation = await reserveQuestionQuota(actor.id, actor.ipHash, 1);
    } catch (err: unknown) {
      return new Response(
        JSON.stringify({
          error: { code: "QUOTA_BACKEND_DOWN", message: (err as Error).message },
        }),
        { status: 503, headers: { "Content-Type": "application/json" } }
      );
    }

    if (!reservation.allowed) {
      const usage = await getActorQuotaUsage(actor.id);
      return new Response(
        JSON.stringify({
          error: {
            code: "QUOTA_QUESTIONS_EXHAUSTED",
            message: "You have reached your daily question quota. Quota resets at UTC midnight.",
            resetAt: usage.resetAt,
          },
        }),
        { status: 429, headers: { "Content-Type": "application/json" } }
      );
    }
    didReserveQuestionQuota = true;
  }

  // 7. Pipeline Request
  const pipelineReq: ChatPipelineRequest = {
    owner,
    repo,
    message: message || (action ? `Execute action: ${action}` : "Summarize this repository"),
    action,
    pinnedFiles,
    history,
    apiKey: byokKey,
    actorId: actor.id,
    ipHash: actor.ipHash,
    signal: req.signal,
  };

  const stream = new ReadableStream({
    async start(controller) {
      const encoder = new TextEncoder();
      const safeEnqueue = (chunk: Uint8Array): void => {
        try {
          controller.enqueue(chunk);
        } catch {
          // The client may have disconnected; cancellation is handled by the signal.
        }
      };
      let emittedAnyDelta = false;
      let wasCached = false;
      let hadStreamError = false;
      let terminalQuotaSent = false;

      try {
        for await (const event of runChatPipeline(pipelineReq)) {
          if (req.signal.aborted) {
            break;
          }

          if (event.type === "delta") {
            emittedAnyDelta = true;
          }
          if (event.type === "meta" && event.cached) {
            wasCached = true;
          }

          // The route owns the terminal sequence so the quota snapshot always
          // arrives before `done`, including for cache replays.
          if (event.type === "done") {
            const snapshot = await getActorQuotaUsage(actor.id).catch(() => null);
            if (snapshot) {
              safeEnqueue(
                encoder.encode(JSON.stringify({ type: "quota", quota: snapshot }) + "\n")
              );
              terminalQuotaSent = true;
            }
          }

          const line = JSON.stringify(event) + "\n";
          safeEnqueue(encoder.encode(line));
        }
      } catch (err: unknown) {
        hadStreamError = true;
        const errorLine =
          JSON.stringify({
            type: "error",
            code: "INTERNAL_ERROR",
            message: sanitizeErrorMessage(err, byokKey),
          }) + "\n";
        safeEnqueue(encoder.encode(errorLine));
      } finally {
        // Refund question unit on: cache hit, early error before first delta, or abort before output
        if (didReserveQuestionQuota) {
          if (wasCached || !emittedAnyDelta || req.signal.aborted || hadStreamError) {
            await refundCounter(actor.id, "questions", 1, actor.ipHash).catch(() => {});
          }
        }

        if (!terminalQuotaSent && !req.signal.aborted) {
          const snapshot = await getActorQuotaUsage(actor.id).catch(() => null);
          if (snapshot) {
            safeEnqueue(
              encoder.encode(JSON.stringify({ type: "quota", quota: snapshot }) + "\n")
            );
          }
        }

        try {
          controller.close();
        } catch {
          // Already closed by cancellation.
        }
      }
    },
  });

  const headers: Record<string, string> = {
    "Content-Type": "application/x-ndjson; charset=utf-8",
    "Cache-Control": "no-store",
    "X-Accel-Buffering": "no",
  };

  if (actor.cookieToSet) {
    headers["Set-Cookie"] = actor.cookieToSet;
  }

  return new Response(stream, { headers });
}
