import { type NextRequest, NextResponse } from "next/server";
import { loadSpark } from "@/lib/markets/yahoo-api";

export const dynamic = "force-dynamic";

/** Intraday lines for the Explore cards (see lib/markets/yahoo-api.ts). */
export async function GET(request: NextRequest) {
  const a = await loadSpark(request.nextUrl.searchParams.get("symbols") ?? "");
  return NextResponse.json(a.body, {
    status: a.status,
    headers: a.maxAge
      ? { "Cache-Control": `private, max-age=${a.maxAge}` }
      : {},
  });
}
