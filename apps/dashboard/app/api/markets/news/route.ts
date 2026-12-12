import { type NextRequest, NextResponse } from "next/server";
import { loadNews } from "@/lib/markets/yahoo-api";
import { hasAccess } from "@/lib/server/whatsapp";

export const dynamic = "force-dynamic";

/**
 * Headlines of one symbol for the overview's News tab (fallback of the
 * markets Worker; see lib/markets/yahoo-api.ts).
 */
export async function GET(request: NextRequest) {
  if (!(await hasAccess(request))) {
    return NextResponse.json({ error: "locked" }, { status: 401 });
  }
  const a = await loadNews(request.nextUrl.searchParams.get("symbol") ?? "");
  return NextResponse.json(a.body, {
    status: a.status,
    headers: a.maxAge
      ? { "Cache-Control": `private, max-age=${a.maxAge}` }
      : {},
  });
}
