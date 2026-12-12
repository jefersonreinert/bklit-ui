import { type NextRequest, NextResponse } from "next/server";
import { loadDividends } from "@/lib/markets/yahoo-api";

export const dynamic = "force-dynamic";

/** Dividend payments of one symbol, 10 years (see lib/markets/yahoo-api.ts). */
export async function GET(request: NextRequest) {
  const a = await loadDividends(
    request.nextUrl.searchParams.get("symbol") ?? ""
  );
  return NextResponse.json(a.body, {
    status: a.status,
    headers: a.maxAge
      ? { "Cache-Control": `private, max-age=${a.maxAge}` }
      : {},
  });
}
