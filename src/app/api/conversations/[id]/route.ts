import { NextRequest, NextResponse } from "next/server";
import { and, eq, asc } from "drizzle-orm";
import { resolveActor } from "@/core/auth/actor";
import { resolveNeonUserId } from "@/core/auth/user";
import { db } from "@/core/db/client";
import { conversations, messages } from "@/core/db/schema";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string }> };

/**
 * GET /api/conversations/[id]
 * Returns a single conversation with all its messages.
 * Requires the signed-in user to own the conversation.
 */
export async function GET(req: NextRequest, { params }: Params) {
  const { id } = await params;
  const actor = await resolveActor(req.cookies, req.headers);

  if (actor.kind !== "user") {
    return NextResponse.json(
      { error: { code: "AUTH_REQUIRED", message: "Sign in to view conversation history." } },
      { status: 401 }
    );
  }

  const neonUserId = await resolveNeonUserId(actor);
  if (!neonUserId) {
    return NextResponse.json(
      { error: { code: "USER_NOT_FOUND", message: "User not found." } },
      { status: 404 }
    );
  }

  // Fetch the conversation (ownership check via userId)
  const [conv] = await db
    .select()
    .from(conversations)
    .where(and(eq(conversations.id, id), eq(conversations.userId, neonUserId)))
    .limit(1);

  if (!conv) {
    return NextResponse.json(
      { error: { code: "NOT_FOUND", message: "Conversation not found." } },
      { status: 404 }
    );
  }

  // Fetch all messages in chronological order
  const msgs = await db
    .select()
    .from(messages)
    .where(eq(messages.conversationId, id))
    .orderBy(asc(messages.createdAt));

  return NextResponse.json({ conversation: conv, messages: msgs });
}

/**
 * DELETE /api/conversations/[id]
 * Deletes a conversation (cascades to messages and feedback).
 * Requires the signed-in user to own the conversation.
 */
export async function DELETE(req: NextRequest, { params }: Params) {
  const { id } = await params;
  const actor = await resolveActor(req.cookies, req.headers);

  if (actor.kind !== "user") {
    return NextResponse.json(
      { error: { code: "AUTH_REQUIRED", message: "Sign in to delete a conversation." } },
      { status: 401 }
    );
  }

  const neonUserId = await resolveNeonUserId(actor);
  if (!neonUserId) {
    return NextResponse.json(
      { error: { code: "USER_NOT_FOUND", message: "User not found." } },
      { status: 404 }
    );
  }

  // Only delete if the user owns this conversation
  const result = await db
    .delete(conversations)
    .where(and(eq(conversations.id, id), eq(conversations.userId, neonUserId)))
    .returning({ id: conversations.id });

  if (!result.length) {
    return NextResponse.json(
      { error: { code: "NOT_FOUND", message: "Conversation not found or not owned by you." } },
      { status: 404 }
    );
  }

  return NextResponse.json({ ok: true, deleted: id });
}
