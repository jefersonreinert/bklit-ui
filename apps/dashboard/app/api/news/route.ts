import { type NextRequest, NextResponse } from "next/server";
import { parseFeed } from "@/lib/markets/rss";
import { fetchPublic, publicUrl } from "@/lib/server/web-fetch";
import { hasAccess } from "@/lib/server/whatsapp";

export const dynamic = "force-dynamic";

/** Headlines from RSS/Atom feeds, newest first. */

const MAX_FEEDS = 12;

export async function GET(request: NextRequest) {
  if (!(await hasAccess(request))) {
    return NextResponse.json({ error: "locked" }, { status: 401 });
  }
  const feeds = (request.nextUrl.searchParams.get("feeds") ?? "")
    .split("|")
    .map((f) => publicUrl(f))
    .filter((u): u is URL => Boolean(u))
    .slice(0, MAX_FEEDS);
  const results = await Promise.allSettled(
    feeds.map(async (u) => {
      const res = await fetchPublic(u, 7000);
      return parseFeed(await res.text(), u.toString());
    })
  );
  const items = results
    .flatMap((r) => (r.status === "fulfilled" ? r.value : []))
    .sort((a, b) => b.date - a.date)
    .slice(0, 150);
  return NextResponse.json(
    { items, failed: results.filter((r) => r.status === "rejected").length },
    { headers: { "Cache-Control": "private, max-age=300" } }
  );
}
