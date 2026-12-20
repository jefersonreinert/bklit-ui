/**
 * Casa Brasa markets Worker: the symbol overview's Yahoo Finance calls
 * (price history and company fundamentals) in a tiny Worker of its own.
 * The dashboard Worker is a full Next.js app and takes 1–2 s to answer
 * from a cold start; this one starts in milliseconds. Same code as the
 * dashboard's /api/markets routes (apps/dashboard/lib/markets/yahoo-api.ts).
 *
 *   GET /history?symbol=AAPL&range=1D
 *   GET /summary?symbol=AAPL
 *   GET /news?symbol=AAPL      (Yahoo + Google News: Bloomberg, MarketWatch…)
 *   GET /dividends?symbol=KO   (dividend payments, 10 years)
 *   GET /quotes?symbols=A,B    (watchlist / Explore prices)
 *   GET /spark?symbols=A,B     (Explore intraday lines)
 *   GET /movers?kind=gainers   (Explore: US gainers / losers / active)
 *   GET /candles?symbol=A&tf=1h[&live=1]  (big chart OHLC)
 *   GET /search?q=apple        (symbol search)
 *   GET /calendar?from=YYYY-MM-DD&to=YYYY-MM-DD  (economic calendar)
 *
 * Only public market data; browsers are let in from the app's origins.
 */

import {
  type Answer,
  loadCalendar,
  loadCandles,
  loadDividends,
  loadHistory,
  loadMovers,
  loadNews,
  loadQuotes,
  loadSearch,
  loadSpark,
  loadSummary,
} from "../../../apps/dashboard/lib/markets/yahoo-api";

interface Env {
  /** Extra allowed origins, comma-separated */
  ALLOWED_ORIGINS?: string;
}

const APP_ORIGIN = /^https:\/\/([a-z0-9-]+\.)*casabrasa\.workers\.dev$/;
const LOCAL_ORIGIN = /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/;

function allowed(origin: string | null, env: Env) {
  if (!origin) {
    return false;
  }
  const extra = (env.ALLOWED_ORIGINS ?? "")
    .split(",")
    .map((o) => o.trim())
    .filter(Boolean);
  return (
    APP_ORIGIN.test(origin) ||
    LOCAL_ORIGIN.test(origin) ||
    extra.includes(origin)
  );
}

function cors(origin: string | null, env: Env): Record<string, string> {
  return allowed(origin, env)
    ? {
        "Access-Control-Allow-Origin": origin ?? "",
        "Access-Control-Allow-Methods": "GET, OPTIONS",
        "Access-Control-Max-Age": "86400",
        Vary: "Origin",
      }
    : { Vary: "Origin" };
}

function json(a: Answer, headers: Record<string, string>) {
  return new Response(JSON.stringify(a.body), {
    status: a.status,
    headers: {
      ...headers,
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": a.maxAge ? `public, max-age=${a.maxAge}` : "no-store",
    },
  });
}

/** Edge cache shared by everyone in the same Cloudflare location. */
// biome-ignore lint/suspicious/noExplicitAny: Workers runtime global
const edge = (): Cache | null => (globalThis as any).caches?.default ?? null;

function answer(url: URL): Promise<Answer> {
  const symbol = url.searchParams.get("symbol") ?? "";
  if (url.pathname === "/history") {
    return loadHistory(symbol, url.searchParams.get("range") ?? "1D");
  }
  if (url.pathname === "/search") {
    return loadSearch(url.searchParams.get("q") ?? "");
  }
  if (url.pathname === "/calendar") {
    const from = url.searchParams.get("from") ?? "";
    return loadCalendar(from, url.searchParams.get("to") ?? from);
  }
  if (url.pathname === "/candles") {
    return loadCandles(
      symbol,
      url.searchParams.get("tf") ?? "1h",
      url.searchParams.get("live") === "1"
    );
  }
  if (url.pathname === "/summary") {
    return loadSummary(symbol);
  }
  if (url.pathname === "/news") {
    return loadNews(symbol);
  }
  if (url.pathname === "/movers") {
    return loadMovers(url.searchParams.get("kind") ?? "");
  }
  if (url.pathname === "/dividends") {
    return loadDividends(symbol);
  }
  const symbols = url.searchParams.get("symbols") ?? "";
  if (url.pathname === "/quotes") {
    return loadQuotes(symbols);
  }
  if (url.pathname === "/spark") {
    return loadSpark(symbols);
  }
  return Promise.resolve({
    status: 404,
    body: { error: "not found" },
    maxAge: 0,
  });
}

export default {
  async fetch(
    request: Request,
    env: Env,
    ctx: { waitUntil: (p: Promise<unknown>) => void }
  ): Promise<Response> {
    const origin = request.headers.get("Origin");
    const headers = cors(origin, env);
    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers });
    }
    if (request.method !== "GET") {
      return new Response(null, { status: 405, headers });
    }
    const url = new URL(request.url);
    if (url.pathname === "/" || url.pathname === "/health") {
      return new Response("ok", { headers });
    }
    // Cache key without the origin-dependent headers
    const key = new Request(url.toString(), { method: "GET" });
    const cache = edge();
    const hit = await cache?.match(key).catch(() => undefined);
    if (hit) {
      const res = new Response(hit.body, hit);
      for (const [k, v] of Object.entries(headers)) {
        res.headers.set(k, v);
      }
      res.headers.set("X-Edge-Cache", "hit");
      return res;
    }
    const a = await answer(url);
    const res = json(a, headers);
    if (cache && a.status === 200 && a.maxAge) {
      ctx.waitUntil(cache.put(key, json(a, {})).catch(() => undefined));
    }
    return res;
  },
};
