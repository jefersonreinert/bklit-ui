import { type NextRequest, NextResponse } from "next/server";
import { loadSearch } from "@/lib/markets/yahoo-api";

export const dynamic = "force-dynamic";

/** Symbol search (see lib/markets/yahoo-api.ts). */
export async function GET(request: NextRequest) {
  const a = await loadSearch(request.nextUrl.searchParams.get("q") ?? "");
  return NextResponse.json(a.body, {
    status: a.status,
    headers: a.maxAge
      ? { "Cache-Control": `private, max-age=${a.maxAge}` }
      : {},
  });
}
