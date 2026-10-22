import { NextRequest } from "next/server";
import { runChatPipeline, ChatPipelineRequest } from "@/core/chat/pipeline";
import { resolveActor } from "@/core/auth/actor";
import { reserveQuestionQuota, refundCounter, getActorQuotaUsage } from "@/core/quota/quota";
import { db } from "@/core/db/client";
import { conversations, messages } from "@/core/db/schema";
import { eq } from "drizzle-orm";
import { randomUUID } from "node:crypto";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

export async function POST(req: NextRequest) {
  let body: {
    conversationId?: string;
    owner?: string;
    repo?: string;
    message?: string;
    action?: "overview" | "bugs" | "explain_file" | "architecture" | "good_first_issues" | "contribute";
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

  const { conversationId: clientConvId, owner, repo, message, action, pinnedFiles, mode, apiKey } = body;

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

  // Deep mode requires signed-in user per Section 3.2
  if (isDeep && actor.kind === "anon") {
    return new Response(
      JSON.stringify({
        error: {
          code: "LOGIN_REQUIRED_DEEP_MODE",
          message: "Deep mode with 50 files and deeper reasoning requires signing in with GitHub.",
        },
      }),
      {
        status: 401,
        headers: { "Content-Type": "application/json" },
      }
    );
  }

  // Reserve question units (Lite = 1, Deep = 2)
  const units = isDeep ? 2 : 1;
  let reservation;
  try {
    reservation = await reserveQuestionQuota(actor.id, actor.kind === "anon", isDeep);
  } catch (err: unknown) {
    return new Response(
      JSON.stringify({
        error: { code: "QUOTA_BACKEND_DOWN", message: (err as Error).message },
      }),
      { status: 503, headers: { "Content-Type": "application/json" } }
    );
  }

  if (!reservation.allowed) {
    const usage = await getActorQuotaUsage(actor.id, actor.kind === "anon");
    return new Response(
      JSON.stringify({
        error: {
          code: "QUOTA_QUESTIONS_EXHAUSTED",
          message:
            actor.kind === "anon"
              ? "You have reached your limit of 10 questions per day. Sign in with GitHub for 60 questions/day."
              : "You have reached your daily question quota of 60. Quota resets at UTC midnight.",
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
      let assistantText = "";
      const blocks: unknown[] = [];
      let citationsList: unknown[] = [];
      let filesUsedList: unknown[] = [];
      let metaInfo: { provider?: string; model?: string; commitSha?: string } = {};
      let hadError = false;

      try {
        for await (const event of runChatPipeline(pipelineReq)) {
          if (req.signal.aborted) {
            break;
          }

          if (event.type === "delta" && typeof event.text === "string") {
            assistantText += event.text;
          } else if (event.type === "block" && event.block) {
            blocks.push(event.block);
          } else if (event.type === "citations" && event.items) {
            citationsList = event.items;
          } else if (event.type === "files" && event.files) {
            filesUsedList = event.files;
          } else if (event.type === "meta") {
            metaInfo = { provider: event.provider, model: event.model, commitSha: event.commitSha };
          }

          const line = JSON.stringify(event) + "\n";
          controller.enqueue(encoder.encode(line));
        }

        // Emit quota snapshot on completion
        const snapshot = await getActorQuotaUsage(actor.id, actor.kind === "anon").catch(() => null);
        if (snapshot) {
          controller.enqueue(encoder.encode(JSON.stringify({ type: "quota", quota: snapshot }) + "\n"));
        }

        // Persist conversation and messages in Neon Postgres for signed-in users
        if (actor.kind === "user" && !req.signal.aborted) {
          try {
            const convId = clientConvId || randomUUID();
            const title = (message || action || "Repo Chat").slice(0, 80);

            // Upsert conversation
            const [existingConv] = await db
              .select({ id: conversations.id })
              .from(conversations)
              .where(eq(conversations.id, convId))
              .limit(1);

            if (!existingConv) {
              await db.insert(conversations).values({
                id: convId,
                userId: actor.id,
                owner,
                repo,
                branch: "main",
                title,
                mode: mode || "lite",
                createdAt: new Date(),
                updatedAt: new Date(),
              });
            } else {
              await db
                .update(conversations)
                .set({ updatedAt: new Date() })
                .where(eq(conversations.id, convId));
            }

            // Insert user message
            await db.insert(messages).values({
              conversationId: convId,
              role: "user",
              content: message || action || "Summarize this repository",
              provider: "user",
              model: "user",
              createdAt: new Date(),
            });

            // Insert assistant message
            await db.insert(messages).values({
              conversationId: convId,
              role: "assistant",
              content: assistantText,
              blocks: blocks.length > 0 ? blocks : null,
              citations: citationsList.length > 0 ? citationsList : null,
              filesUsed: filesUsedList.length > 0 ? filesUsedList : null,
              provider: metaInfo.provider || "gemini",
              model: metaInfo.model || "gemini-2.0-flash",
              createdAt: new Date(),
            });
          } catch (persistErr) {
            console.warn("Chat persistence skipped:", (persistErr as Error).message);
          }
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
