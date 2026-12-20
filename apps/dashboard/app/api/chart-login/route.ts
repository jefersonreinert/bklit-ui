import { createHmac, timingSafeEqual } from "node:crypto";
import { type NextRequest, NextResponse } from "next/server";

export const dynamic = "force-dynamic";

/**
 * Login of the Gráficos tab. The user and password live only on the server
 * (CHART_LOGIN_USER / CHART_LOGIN_PASSWORD), never in the page's code.
 * A right login returns a token (HMAC of the user, keyed by the password):
 * the browser keeps it for "Entrar automaticamente" instead of the
 * password, and it stops working as soon as the password changes.
 *
 * GET  → { configured, user? }   (user only as a hint to prefill the field)
 * POST { user, password } | { user, token } → { ok, token } or 401
 */

const userEnv = () => process.env.CHART_LOGIN_USER?.trim() || "";
const passEnv = () => process.env.CHART_LOGIN_PASSWORD || "";

function same(a: string, b: string) {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

const tokenFor = (user: string) =>
  createHmac("sha256", passEnv()).update(`charts:${user}`).digest("base64url");

export function GET() {
  const user = userEnv();
  return NextResponse.json(
    { configured: Boolean(user && passEnv()), user: user || undefined },
    { headers: { "Cache-Control": "no-store" } }
  );
}

export async function POST(request: NextRequest) {
  const user = userEnv();
  if (!(user && passEnv())) {
    return NextResponse.json({ error: "not-configured" }, { status: 503 });
  }
  const body = (await request.json().catch(() => ({}))) as {
    user?: unknown;
    password?: unknown;
    token?: unknown;
  };
  const typed = typeof body.user === "string" ? body.user.trim() : "";
  const ok =
    same(typed.toLowerCase(), user.toLowerCase()) &&
    (typeof body.password === "string"
      ? same(body.password, passEnv())
      : typeof body.token === "string" && same(body.token, tokenFor(user)));
  if (!ok) {
    // slow down guessing
    await new Promise((r) => setTimeout(r, 700));
    return NextResponse.json({ error: "invalid" }, { status: 401 });
  }
  return NextResponse.json(
    { ok: true, token: tokenFor(user) },
    { headers: { "Cache-Control": "no-store" } }
  );
}
