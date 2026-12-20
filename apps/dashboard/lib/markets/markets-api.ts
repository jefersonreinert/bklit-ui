"use client";

/**
 * Separate markets Worker (services/markets-worker): answers history and
 * company data without the dashboard Worker's cold start. Unset = the
 * app's own /api/markets routes.
 */
const MARKETS = (process.env.NEXT_PUBLIC_MARKETS_API ?? "").replace(/\/$/, "");
const ROUTED =
  /\/api\/markets\/(history|summary|news|dividends|spark|quotes|candles|search|calendar|movers)\/\?(.*)$/;

/** The markets Worker URL for an /api/markets route, if there is one. */
function workerUrl(url: string) {
  const m = MARKETS ? ROUTED.exec(url) : null;
  return m ? `${MARKETS}/${m[1]}?${m[2]}` : null;
}

/** Worker first; the app's own route when it fails or is unreachable. */
export async function fetchMarkets(url: string) {
  const fast = workerUrl(url);
  if (fast) {
    const res = await fetch(fast, { cache: "no-store" }).catch(() => null);
    // 404: a route the deployed Worker doesn't have yet
    if (res && res.status < 500 && res.status !== 404) {
      return res;
    }
  }
  return fetch(url, { cache: "no-store" });
}
