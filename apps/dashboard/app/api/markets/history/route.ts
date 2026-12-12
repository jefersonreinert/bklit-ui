import { type NextRequest, NextResponse } from "next/server";
import { loadHistory } from "@/lib/markets/yahoo-api";

export const dynamic = "force-dynamic";

/** Price history for one range of the symbol overview (Yahoo Finance). */
export async function GET(request: NextRequest) {
  const p = request.nextUrl.searchParams;
  const a = await loadHistory(p.get("symbol") ?? "", p.get("range") ?? "1D");
  return NextResponse.json(a.body, {
    status: a.status,
    headers: a.maxAge
      ? { "Cache-Control": `private, max-age=${a.maxAge}` }
      : {},
  });
}
