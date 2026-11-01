import { NextRequest } from "next/server";
import { runChatPipeline, ChatPipelineRequest } from "@/core/chat/pipeline";
import { resolveActor } from "@/core/quota/actor";
import { reserveQuestionQuota, refundCounter, getActorQuotaUsage } from "@/core/quota/quota";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

export async function POST(req: NextRequest) {
  let body: {
    owner?: string;
    repo?: string;
    message?: string;
    action?: "overview" | "bugs" | "explain_file" | "architecture" | "contribute";
    pinnedFiles?: string[];
    mode?: "lite" | "deep";
    apiKey?: string;
  };

  try {
    body = await req.json();
  } catch {
    return new Response(
      JSON.stringify({ error: { code: "INVALID_JSON", message: "Malformed JSON body" } }),
      {
        status: 400,
        headers: { "Content-Type": "application/json" },
      }
    );
  }

  const { owner, repo, message, action, pinnedFiles, mode, apiKey } = body;

  if (!owner || !repo) {
    return new Response(
      JSON.stringify({ error: { code: "INVALID_INPUT", message: "owner and repo are required" } }),
      {
        status: 400,
        headers: { "Content-Type": "application/json" },
      }
    );
  }

  const actor = await resolveActor(req.cookies, req.headers);
  const isDeep = mode === "deep";

  // Reserve question units (Lite = 1, Deep = 2)
  const units = isDeep ? 2 : 1;
  let reservation;
  try {
    reservation = await reserveQuestionQuota(actor.id, true, isDeep);
  } catch (err: unknown) {
    return new Response(
      JSON.stringify({
        error: { code: "QUOTA_BACKEND_DOWN", message: (err as Error).message },
      }),
      { status: 503, headers: { "Content-Type": "application/json" } }
    );
  }

  if (!reservation.allowed) {
    const usage = await getActorQuotaUsage(actor.id, true);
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

  const pipelineReq: ChatPipelineRequest = {
    owner,
    repo,
    message: message || (action ? `Execute action: ${action}` : "Summarize this repository"),
    action,
    pinnedFiles,
    mode: mode || "lite",
    apiKey,
    signal: req.signal,
  };

  const stream = new ReadableStream({
    async start(controller) {
      const encoder = new TextEncoder();
      let hadError = false;

      try {
        for await (const event of runChatPipeline(pipelineReq)) {
          if (req.signal.aborted) {
            break;
          }

          const line = JSON.stringify(event) + "\n";
          controller.enqueue(encoder.encode(line));
        }

        // Emit quota snapshot on completion
        const snapshot = await getActorQuotaUsage(actor.id, true).catch(() => null);
        if (snapshot) {
          controller.enqueue(encoder.encode(JSON.stringify({ type: "quota", quota: snapshot }) + "\n"));
        }
      } catch (err: unknown) {
        hadError = true;
        await refundCounter(actor.id, "questions", units).catch(() => {});

        const errorLine =
          JSON.stringify({
            type: "error",
            code: "INTERNAL_ERROR",
            message: (err as Error).message,
          }) + "\n";
        controller.enqueue(encoder.encode(errorLine));
      } finally {
        if (req.signal.aborted && !hadError) {
          // If aborted early before full generation, refund partial units if applicable
          await refundCounter(actor.id, "questions", units).catch(() => {});
        }
        controller.close();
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
