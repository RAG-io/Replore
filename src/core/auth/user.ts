import { eq } from "drizzle-orm";
import { db } from "@/core/db/client";
import { users } from "@/core/db/schema";
import type { Actor } from "./actor";

/**
 * Resolves the Neon Postgres users.id UUID for a signed-in actor.
 * Returns null if the actor is anonymous or the user row doesn't exist.
 */
export async function resolveNeonUserId(actor: Actor): Promise<string | null> {
  if (actor.kind !== "user") return null;
  const githubId = parseInt(actor.id, 10);
  if (isNaN(githubId)) return null;

  const rows = await db
    .select({ id: users.id })
    .from(users)
    .where(eq(users.githubId, githubId))
    .limit(1);

  return rows[0]?.id ?? null;
}
