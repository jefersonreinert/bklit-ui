/**
 * Yahoo Finance calls behind the symbol overview, shared by the Next API
 * routes and the separate markets Worker (services/markets-worker): no
 * framework imports, only fetch. Each answer says its status, body and
 * how long browsers / the edge may keep it.
 */

import {
  parseFundamentals,
  STATEMENT_FALLBACK,
  STATEMENT_TYPES,
} from "./fundamentals";
import { isRange, parseYahooChart, YAHOO_RANGE } from "./history";
import { parseFeed } from "./rss";

export interface Answer {
  status: number;
  body: unknown;
  /** Seconds the answer may be cached (0 = not at all) */
  maxAge: number;
}

export const SYMBOL = /^[A-Za-z0-9^=.-]{1,24}$/;

const fail = (status: number, error: string): Answer => ({
  status,
  body: { error },
  maxAge: 0,
});

/* ── Price history ─────────────────────────────────────────────────── */

const HISTORY_TTL_MS = 20_000;
const HEADERS = {
  "User-Agent":
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 14_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.2 Safari/605.1.15",
  Accept: "application/json",
};
const historyCache = new Map<string, { at: number; body: unknown }>();

/** Price history of one range (1D … All) for the overview chart. */
export async function loadHistory(
  symbol: string,
  range: string
): Promise<Answer> {
  if (!(SYMBOL.test(symbol) && isRange(range))) {
    return fail(400, "invalid");
  }
  const key = `${symbol}|${range}`;
  const hit = historyCache.get(key);
  // Intraday moves; longer ranges barely change within minutes
  const maxAge = range === "1D" ? 15 : 300;
  if (
    hit &&
    Date.now() - hit.at < (range === "1D" ? HISTORY_TTL_MS : 300_000)
  ) {
    return { status: 200, body: hit.body, maxAge };
  }
  const { range: r, interval } = YAHOO_RANGE[range];
  const res = await fetch(
    `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}?range=${r}&interval=${interval}&includePrePost=false`,
    { headers: HEADERS }
  ).catch(() => null);
  if (!res?.ok) {
    return hit
      ? { status: 200, body: hit.body, maxAge: 0 }
      : fail(502, "Sem dados do Yahoo Finance agora.");
  }
  const body = parseYahooChart(await res.json().catch(() => null));
  if (!body) {
    return fail(404, "Ativo sem dados.");
  }
  historyCache.set(key, { at: Date.now(), body });
  return { status: 200, body, maxAge };
}

/* ── Company fundamentals ──────────────────────────────────────────── */

const SUMMARY_TTL_MS = 60 * 60 * 1000;
const UA =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 14_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.2 Safari/605.1.15";
const MODULES = [
  "summaryDetail",
  "defaultKeyStatistics",
  "financialData",
  "calendarEvents",
  "recommendationTrend",
  "earningsHistory",
  "earnings",
  "price",
  "assetProfile",
  "earningsTrend",
].join(",");

/** Income statement, balance sheet and cash flow, yearly and quarterly. */
const TIMESERIES = [
  ...Object.keys(STATEMENT_TYPES),
  ...Object.keys(STATEMENT_FALLBACK),
]
  .flatMap((t) => [`annual${t}`, `quarterly${t}`])
  .join(",");

/**
 * Statements from Yahoo's fundamentals timeseries. Income-statement lines
 * (revenue, EPS) come back empty without the session cookie + crumb.
 */
async function statements(symbol: string): Promise<unknown> {
  const s = session ?? (await newSession());
  const now = Math.floor(Date.now() / 1000);
  const from = now - 6 * 365 * 86_400;
  const crumb = s ? `&crumb=${encodeURIComponent(s.crumb)}` : "";
  const res = await fetch(
    `https://query2.finance.yahoo.com/ws/fundamentals-timeseries/v1/finance/timeseries/${encodeURIComponent(symbol)}?type=${TIMESERIES}&period1=${from}&period2=${now}${crumb}`,
    {
      headers: {
        "User-Agent": UA,
        Accept: "application/json",
        ...(s ? { Cookie: s.cookie } : {}),
      },
    }
  ).catch(() => null);
  return res?.ok ? res.json().catch(() => null) : null;
}

const summaryCache = new Map<string, { at: number; body: unknown }>();
let session: { cookie: string; crumb: string; at: number } | null = null;

async function newSession() {
  const first = await fetch("https://fc.yahoo.com/", {
    headers: { "User-Agent": UA },
    redirect: "manual",
  }).catch(() => null);
  const set = first?.headers.getSetCookie?.() ?? [];
  const cookie = set
    .map((c) => c.split(";")[0])
    .filter(Boolean)
    .join("; ");
  if (!cookie) {
    return null;
  }
  const res = await fetch("https://query2.finance.yahoo.com/v1/test/getcrumb", {
    headers: { "User-Agent": UA, Cookie: cookie },
  }).catch(() => null);
  const crumb = res?.ok ? (await res.text()).trim() : "";
  if (!crumb || crumb.includes("<") || crumb.length > 40) {
    return null;
  }
  session = { cookie, crumb, at: Date.now() };
  return session;
}

async function summary(symbol: string, retry = true): Promise<unknown> {
  const s = session ?? (await newSession());
  if (!s) {
    return null;
  }
  const res = await fetch(
    `https://query2.finance.yahoo.com/v10/finance/quoteSummary/${encodeURIComponent(symbol)}?modules=${MODULES}&crumb=${encodeURIComponent(s.crumb)}`,
    {
      headers: {
        "User-Agent": UA,
        Cookie: s.cookie,
        Accept: "application/json",
      },
    }
  ).catch(() => null);
  if (res && (res.status === 401 || res.status === 403) && retry) {
    session = null;
    return summary(symbol, false);
  }
  if (!res?.ok) {
    return res?.status === 404 ? { notFound: true } : null;
  }
  return res.json().catch(() => null);
}

/**
 * Fundamentals of one stock (quoteSummary + statements timeseries). Yahoo
 * wants a session cookie + "crumb": taken once per instance and renewed
 * when refused. Answers kept for an hour.
 */
export async function loadSummary(symbol: string): Promise<Answer> {
  if (!SYMBOL.test(symbol)) {
    return fail(400, "invalid");
  }
  const hit = summaryCache.get(symbol);
  if (hit && Date.now() - hit.at < SUMMARY_TTL_MS) {
    return { status: 200, body: hit.body, maxAge: 600 };
  }
  // One session for both calls
  if (!session) {
    await newSession();
  }
  const [json, ts] = await Promise.all([summary(symbol), statements(symbol)]);
  if (!json) {
    return hit
      ? { status: 200, body: hit.body, maxAge: 0 }
      : fail(502, "Sem dados do Yahoo Finance agora.");
  }
  const body = { fundamentals: parseFundamentals(symbol, json, ts) };
  summaryCache.set(symbol, { at: Date.now(), body });
  return { status: 200, body, maxAge: 600 };
}

/* ── Headlines ─────────────────────────────────────────────────────── */

const NEWS_TTL_MS = 5 * 60_000;
const newsCache = new Map<string, { at: number; body: unknown }>();

/**
 * Yahoo Finance headlines of one symbol. Only this fixed Yahoo feed: the
 * general /api/news route (any feed URL) stays behind the login.
 */
export async function loadNews(symbol: string): Promise<Answer> {
  if (!SYMBOL.test(symbol)) {
    return fail(400, "invalid");
  }
  const hit = newsCache.get(symbol);
  if (hit && Date.now() - hit.at < NEWS_TTL_MS) {
    return { status: 200, body: hit.body, maxAge: 300 };
  }
  const feed = `https://feeds.finance.yahoo.com/rss/2.0/headline?s=${encodeURIComponent(symbol)}&region=US&lang=en-US`;
  const res = await fetch(feed, {
    headers: { "User-Agent": HEADERS["User-Agent"] },
    signal: AbortSignal.timeout(7000),
  }).catch(() => null);
  if (!res?.ok) {
    return hit
      ? { status: 200, body: hit.body, maxAge: 0 }
      : fail(502, "Sem notícias agora.");
  }
  const items = parseFeed(await res.text(), feed)
    .sort((a, b) => b.date - a.date)
    .slice(0, 40);
  const body = { items };
  newsCache.set(symbol, { at: Date.now(), body });
  return { status: 200, body, maxAge: 300 };
}
