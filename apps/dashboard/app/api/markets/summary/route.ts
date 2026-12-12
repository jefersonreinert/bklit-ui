import { type NextRequest, NextResponse } from "next/server";
import { loadSummary } from "@/lib/markets/yahoo-api";

export const dynamic = "force-dynamic";

/** Fundamentals of one stock (see lib/markets/yahoo-api.ts). */
export async function GET(request: NextRequest) {
  const a = await loadSummary(request.nextUrl.searchParams.get("symbol") ?? "");
  return NextResponse.json(a.body, {
    status: a.status,
    headers: a.maxAge
      ? { "Cache-Control": `private, max-age=${a.maxAge}` }
      : {},
  });
}
