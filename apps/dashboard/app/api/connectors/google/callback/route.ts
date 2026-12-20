import { type NextRequest, NextResponse } from "next/server";
import {
  finishGoogleAuthorization,
  GOOGLE_COOKIE,
  GOOGLE_PENDING_COOKIE,
  sealGoogleConnection,
} from "@/lib/server/google-connector";
import { putHandoff } from "@/lib/server/google-handoff";
import { basePath, cookieOptions } from "@/lib/server/notion-connector";

export const dynamic = "force-dynamic";

/** OAuth redirect target: exchanges the code and stores the sealed tokens. */
export async function GET(request: NextRequest) {
  const fallback = `${basePath()}/conectores/`;
  try {
    const { connection, returnTo, handoff } = await finishGoogleAuthorization(request);
    if (handoff) {
      // Login done in the system browser for the desktop app: the app
      // picks the connection up with its one-time code
      putHandoff(handoff, await sealGoogleConnection(connection));
      const page = new NextResponse(DONE_PAGE, {
        headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" },
      });
      page.cookies.delete(GOOGLE_PENDING_COOKIE);
      return page;
    }
    const url = new URL(returnTo || fallback, request.nextUrl.origin);
    url.searchParams.set("connected", "google");
    const res = NextResponse.redirect(url);
    const sealed = await sealGoogleConnection(connection);
    res.cookies.set(
      GOOGLE_COOKIE,
      sealed.value,
      cookieOptions(request, sealed.maxAge)
    );
    res.cookies.delete(GOOGLE_PENDING_COOKIE);
    return res;
  } catch (error) {
    const url = new URL(fallback, request.nextUrl.origin);
    url.searchParams.set(
      "error",
      error instanceof Error ? error.message : "failed"
    );
    const res = NextResponse.redirect(url);
    res.cookies.delete(GOOGLE_PENDING_COOKIE);
    return res;
  }
}

const DONE_PAGE = `<!doctype html><html lang="pt-BR"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Google conectado</title>
<body style="margin:0;display:grid;place-items:center;min-height:100vh;font:16px system-ui,sans-serif;background:#f0eee6;color:#141413">
<div style="text-align:center;max-width:360px;padding:24px"><div style="font-size:40px">✓</div><h1 style="font-size:20px;margin:8px 0">Google conectado</h1>
<p style="color:#6b675c;line-height:1.5">Pode fechar esta aba e voltar para o app Casa Brasa: ele termina a conexão sozinho.</p></div></body></html>`;