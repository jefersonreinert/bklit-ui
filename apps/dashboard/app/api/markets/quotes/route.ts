import { type NextRequest, NextResponse } from "next/server";
import { loadQuotes } from "@/lib/markets/yahoo-api";

export const dynamic = "force-dynamic";

/** Last price and day change for the watchlist (see lib/markets/yahoo-api.ts). */
export async function GET(request: NextRequest) {
  const a = await loadQuotes(request.nextUrl.searchParams.get("symbols") ?? "");
  return NextResponse.json(a.body, {
    status: a.status,
    headers: a.maxAge
      ? { "Cache-Control": `private, max-age=${a.maxAge}` }
      : {},
  });
}
