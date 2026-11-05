import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { env } from "@/core/config/env";
import { redis } from "@/core/redis/client";
import { isTrendingLanguage, type TrendingLanguageFilter } from "@/core/trending/languages";
import { trendingSnapshotKey, trendingSnapshotSchema } from "@/core/trending/snapshot";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const periodSchema = z.enum(["week", "month", "popular"]);

export async function GET(request: NextRequest) {
  const periodResult = periodSchema.safeParse(request.nextUrl.searchParams.get("period") ?? "week");
  const language = request.nextUrl.searchParams.get("language") ?? "All";
  if (!periodResult.success || !isTrendingLanguage(language)) {
    return NextResponse.json({ error: { code: "INVALID_INPUT", message: "Invalid ranking period or language." } }, { status: 400 });
  }
  try {
    const snapshot = trendingSnapshotSchema.nullable().parse(await redis.get(trendingSnapshotKey(periodResult.data, language as TrendingLanguageFilter)));
    if (!snapshot) return NextResponse.json({ error: { code: "TRENDING_UNAVAILABLE", message: "Trending is refreshed once a day and is not available yet." } }, { status: 503 });
    const stale = Date.now() - new Date(snapshot.fetchedAt).getTime() > env.TRENDING_STALE_AFTER_HOURS * 3600 * 1000;
    return NextResponse.json({ items: snapshot.items.slice(0, 30), fetchedAt: snapshot.fetchedAt, source: "github-search", stale }, { headers: { "Cache-Control": "public, s-maxage=3600, stale-while-revalidate=86400" } });
  } catch {
    return NextResponse.json({ error: { code: "TRENDING_UNAVAILABLE", message: "Trending is refreshed once a day and is not available yet." } }, { status: 503 });
  }
}
