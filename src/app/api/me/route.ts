import { NextRequest, NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { resolveActor } from "@/core/auth/actor";
import { resolveNeonUserId } from "@/core/auth/user";
import { db } from "@/core/db/client";
import { users } from "@/core/db/schema";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * DELETE /api/me
 * Purges all data for the signed-in user:
 * - conversations (cascades → messages, feedback set null)
 * - user_repos (cascade)
 * - users row
 * Then clears the session cookie.
 */
export async function DELETE(req: NextRequest) {
  const actor = await resolveActor(req.cookies, req.headers);

  if (actor.kind !== "user") {
    return NextResponse.json(
      { error: { code: "AUTH_REQUIRED", message: "Sign in to delete your account." } },
      { status: 401 }
    );
  }

  const neonUserId = await resolveNeonUserId(actor);
  if (!neonUserId) {
    return NextResponse.json(
      { error: { code: "USER_NOT_FOUND", message: "User record not found." } },
      { status: 404 }
    );
  }

  // Delete user — cascades to user_repos, conversations → messages; feedback nullifies userId
  await db.delete(users).where(eq(users.id, neonUserId));

  // Clear session cookie
  const res = NextResponse.json({ ok: true });
  res.headers.set(
    "Set-Cookie",
    "replore_session=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0"
  );
  return res;
}
