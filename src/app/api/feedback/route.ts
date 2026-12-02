import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { resolveActor } from "@/core/quota/actor";
import { checkBurstLimit } from "@/core/quota/burst";
import { ANTI_ABUSE } from "@/core/config/limits";
import { db } from "@/core/db/client";
import { feedback } from "@/core/db/schema";
import { sameOriginError } from "@/core/http/origin";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const FeedbackBody = z.object({
  owner: z.string().min(1),
  repo: z.string().min(1),
  commitSha: z.string().min(1),
  rating: z.union([z.literal(1), z.literal(-1)]),
  comment: z.string().max(500).optional(),
});

/**
 * POST /api/feedback
 * Records thumbs-up (1) or thumbs-down (-1) feedback anonymously.
 * Follows Section 6.1 & 12: Anonymous, no question text, no user id.
 */
export async function POST(req: NextRequest) {
  const crossOrigin = sameOriginError(req);
  if (crossOrigin) return crossOrigin;

  const actor = await resolveActor(req.cookies, req.headers);

  const burst = await checkBurstLimit(actor.id, "feedback", ANTI_ABUSE.postBurstPerMinute);
  if (!burst.allowed) {
    const response = NextResponse.json(
      {
        error: {
          code: "BURST_LIMIT_EXCEEDED",
          message: "Too many feedback submissions. Wait a few seconds and try again.",
          retryAfterSec: burst.resetSec,
        },
      },
      { status: 429, headers: { "Retry-After": String(burst.resetSec) } }
    );
    if (actor.cookieToSet) response.headers.set("Set-Cookie", actor.cookieToSet);
    return response;
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json(
      { error: { code: "BAD_REQUEST", message: "Request body must be valid JSON." } },
      { status: 400 }
    );
  }

  const parsed = FeedbackBody.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: { code: "VALIDATION_ERROR", message: parsed.error.issues[0]?.message ?? "Invalid input." } },
      { status: 400 }
    );
  }

  const { owner, repo, commitSha, rating, comment } = parsed.data;

  const [row] = await db
    .insert(feedback)
    .values({
      owner,
      repo,
      commitSha,
      rating,
      comment: comment ?? null,
    })
    .returning({ id: feedback.id });

  const res = NextResponse.json({ ok: true, feedbackId: row?.id });
  if (actor.cookieToSet) {
    res.headers.set("Set-Cookie", actor.cookieToSet);
  }
  return res;
}
