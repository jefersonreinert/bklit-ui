import { type NextRequest, NextResponse } from "next/server";
import { loadCalendar } from "@/lib/markets/yahoo-api";

export const dynamic = "force-dynamic";

/** Economic calendar for a date range (see lib/markets/yahoo-api.ts). */
export async function GET(request: NextRequest) {
  const p = request.nextUrl.searchParams;
  const from = p.get("from") ?? "";
  const a = await loadCalendar(from, p.get("to") ?? from);
  return NextResponse.json(a.body, {
    status: a.status,
    headers: a.maxAge
      ? { "Cache-Control": `private, max-age=${a.maxAge}` }
      : {},
  });
}
