import { type NextRequest, NextResponse } from "next/server";
import { GOOGLE_COOKIE } from "@/lib/server/google-connector";
import { HANDOFF_CODE, takeHandoff } from "@/lib/server/google-handoff";
import { cookieOptions } from "@/lib/server/notion-connector";
import { isCrossSite } from "@/lib/server/same-site";

export const dynamic = "force-dynamic";

/**
 * The desktop app picks up a Google login finished in the system browser
 * (see lib/server/google-handoff.ts). POST { code } → { ok } or { pending }.
 */
export async function POST(request: NextRequest) {
  if (isCrossSite(request)) {
    return NextResponse.json({ error: "forbidden" }, { status: 403 });
  }
  const body = (await request.json().catch(() => ({}))) as { code?: string };
  const code = body.code ?? "";
  if (!HANDOFF_CODE.test(code)) {
    return NextResponse.json({ error: "bad_code" }, { status: 400 });
  }
  const entry = takeHandoff(code);
  if (!entry) {
    return NextResponse.json({ pending: true }, { headers: { "Cache-Control": "no-store" } });
  }
  const res = NextResponse.json({ ok: true });
  res.cookies.set(GOOGLE_COOKIE, entry.value, cookieOptions(request, entry.maxAge));
  return res;
}
