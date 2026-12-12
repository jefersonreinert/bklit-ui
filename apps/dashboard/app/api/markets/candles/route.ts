import { type NextRequest, NextResponse } from "next/server";
import { loadCandles } from "@/lib/markets/yahoo-api";

export const dynamic = "force-dynamic";

/** OHLC candles from Yahoo Finance (see lib/markets/yahoo-api.ts). */
export async function GET(request: NextRequest) {
  const p = request.nextUrl.searchParams;
  const a = await loadCandles(
    p.get("symbol") ?? "",
    p.get("tf") ?? "1h",
    p.get("live") === "1"
  );
  return NextResponse.json(a.body, {
    status: a.status,
    headers: a.maxAge
      ? { "Cache-Control": `private, max-age=${a.maxAge}` }
      : {},
  });
}
