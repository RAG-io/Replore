import { NextRequest, NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { resolveActor } from "@/core/auth/actor";
import { resolveNeonUserId } from "@/core/auth/user";
import { db } from "@/core/db/client";
import { feedback, messages } from "@/core/db/schema";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const FeedbackBody = z.object({
  messageId: z.string().uuid("messageId must be a valid UUID"),
  rating: z.union([z.literal(1), z.literal(-1)]),
  comment: z.string().max(1000).optional(),
});

/**
 * POST /api/feedback
 * Records thumbs-up (1) or thumbs-down (-1) feedback on an assistant message.
 * Available to any actor (anon or signed-in).
 * Requires the messageId to exist in the messages table.
 */
export async function POST(req: NextRequest) {
  const actor = await resolveActor(req.cookies, req.headers);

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

  const { messageId, rating, comment } = parsed.data;

  // Verify the message exists
  const [msg] = await db
    .select({ id: messages.id })
    .from(messages)
    .where(eq(messages.id, messageId))
    .limit(1);

  if (!msg) {
    return NextResponse.json(
      { error: { code: "NOT_FOUND", message: "Message not found." } },
      { status: 404 }
    );
  }

  // Resolve Neon userId (null for anon actors — allowed by schema)
  const neonUserId = actor.kind === "user" ? await resolveNeonUserId(actor) : null;

  const [row] = await db
    .insert(feedback)
    .values({
      messageId,
      userId: neonUserId ?? undefined,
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
