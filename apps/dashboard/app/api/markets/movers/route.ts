import { type NextRequest, NextResponse } from "next/server";
import { loadMovers } from "@/lib/markets/yahoo-api";

export const dynamic = "force-dynamic";

/** Explore → Mercados: US gainers, losers, most active (lib/markets/yahoo-api.ts). */
export async function GET(request: NextRequest) {
  const a = await loadMovers(request.nextUrl.searchParams.get("kind") ?? "");
  return NextResponse.json(a.body, {
    status: a.status,
    headers: a.maxAge
      ? { "Cache-Control": `private, max-age=${a.maxAge}` }
      : {},
  });
}
