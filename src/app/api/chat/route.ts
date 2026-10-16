import { NextRequest } from "next/server";
import { runChatPipeline, ChatPipelineRequest } from "@/core/chat/pipeline";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

export async function POST(req: NextRequest) {
  let body: {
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
    return new Response(JSON.stringify({ error: { code: "INVALID_JSON", message: "Malformed JSON body" } }), {
      status: 400,
      headers: { "Content-Type": "application/json" },
    });
  }

  const { owner, repo, message, action, pinnedFiles, mode, apiKey } = body;

  if (!owner || !repo) {
    return new Response(JSON.stringify({ error: { code: "INVALID_INPUT", message: "owner and repo are required" } }), {
      status: 400,
      headers: { "Content-Type": "application/json" },
    });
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

      try {
        for await (const event of runChatPipeline(pipelineReq)) {
          if (req.signal.aborted) {
            break;
          }
          const line = JSON.stringify(event) + "\n";
          controller.enqueue(encoder.encode(line));
        }
      } catch (err: unknown) {
        const errorLine =
          JSON.stringify({
            type: "error",
            code: "INTERNAL_ERROR",
            message: (err as Error).message,
          }) + "\n";
        controller.enqueue(encoder.encode(errorLine));
      } finally {
        controller.close();
      }
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "application/x-ndjson; charset=utf-8",
      "Cache-Control": "no-store",
      "X-Accel-Buffering": "no",
    },
  });
}
