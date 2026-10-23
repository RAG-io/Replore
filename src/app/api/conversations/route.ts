import { NextRequest, NextResponse } from "next/server";
import { eq, desc, count as countFn } from "drizzle-orm";
import { resolveActor } from "@/core/auth/actor";
import { resolveNeonUserId } from "@/core/auth/user";
import { db } from "@/core/db/client";
import { conversations, messages } from "@/core/db/schema";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * GET /api/conversations
 * Returns the signed-in user's conversations ordered by updatedAt desc.
 * Each entry includes owner, repo, title, mode, messageCount, and updatedAt.
 */
export async function GET(req: NextRequest) {
  const actor = await resolveActor(req.cookies, req.headers);

  if (actor.kind !== "user") {
    return NextResponse.json(
      { error: { code: "AUTH_REQUIRED", message: "Sign in to view conversation history." } },
      { status: 401 }
    );
  }

  const neonUserId = await resolveNeonUserId(actor);
  if (!neonUserId) {
    return NextResponse.json({ conversations: [] });
  }

  // Conversations with message counts via subquery join
  const rows = await db
    .select({
      id: conversations.id,
      owner: conversations.owner,
      repo: conversations.repo,
      branch: conversations.branch,
      title: conversations.title,
      mode: conversations.mode,
      createdAt: conversations.createdAt,
      updatedAt: conversations.updatedAt,
      messageCount: countFn(messages.id),
    })
    .from(conversations)
    .leftJoin(messages, eq(messages.conversationId, conversations.id))
    .where(eq(conversations.userId, neonUserId))
    .groupBy(conversations.id)
    .orderBy(desc(conversations.updatedAt))
    .limit(100);

  return NextResponse.json({ conversations: rows });
}
