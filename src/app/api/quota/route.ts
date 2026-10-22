import { NextRequest, NextResponse } from "next/server";
import { resolveActor } from "@/core/auth/actor";
import { getActorQuotaUsage } from "@/core/quota/quota";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  try {
    const actor = await resolveActor(req.cookies, req.headers);
    const snapshot = await getActorQuotaUsage(actor.id, actor.kind === "anon");

    const res = NextResponse.json(snapshot);
    if (actor.cookieToSet) {
      res.headers.set("Set-Cookie", actor.cookieToSet);
    }
    return res;
  } catch (err: unknown) {
    return NextResponse.json(
      {
        error: {
          code: "QUOTA_BACKEND_DOWN",
          message: (err as Error).message || "Quota service is currently unavailable",
        },
      },
      { status: 503 }
    );
  }
}
