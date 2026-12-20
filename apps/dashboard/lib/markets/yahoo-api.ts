/**
 * Yahoo Finance calls behind the symbol overview, shared by the Next API
 * routes and the separate markets Worker (services/markets-worker): no
 * framework imports, only fetch. Each answer says its status, body and
 * how long browsers / the edge may keep it.
 */

import {
  type EconEvent,
  forexFactoryCalendar,
  investingCalendar,
} from "../server/markets";
import { parseSpark, type Spark } from "./explore";
import {
  parseFundamentals,
  STATEMENT_FALLBACK,
  STATEMENT_TYPES,
} from "./fundamentals";
import { isRange, parseYahooChart, YAHOO_RANGE } from "./history";
import { type NewsItem, parseFeed } from "./rss";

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

/** Big financial sites searched through Google News (headlines only). */
const NEWS_SITES = [
  "bloomberg.com",
  "marketwatch.com",
  "investing.com",
  "reuters.com",
  "cnbc.com",
  "wsj.com",
  "ft.com",
  "barrons.com",
  "seekingalpha.com",
  "fool.com",
  "benzinga.com",
];
const NAME_JUNK =
  /\b(inc|corp|corporation|co|ltd|plc|sa|s\.a|ag|nv|holdings?|group|company|class [a-z])\b\.?/gi;
const NOT_NAME = /[^\p{L}\p{N} &.'-]/gu;
const TITLE_SOURCE = / - [^-]{2,40}$/;
const SYMBOL_SUFFIX = /[.=^-].*$/;
const YAHOO_SOURCE = /^Yahoo!? Finance\b/;

/** "NVIDIA Corporation" → "NVIDIA"; "PETR4.SA" without a name → "PETR4". */
function searchTerm(symbol: string, name: string | undefined) {
  const clean = (name ?? "")
    .replace(NOT_NAME, " ")
    .replace(NAME_JUNK, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 60);
  return clean || symbol.replace(SYMBOL_SUFFIX, "") || symbol;
}

/**
 * Google refuses Cloudflare's egress: the search goes through the app's
 * Convex server on the VPS first, then straight to Google (local runs).
 */
const GNEWS_PROXY = "https://site.reinert1996.duckdns.org/markets/gnews";

async function googleNews(q: string) {
  const viaVps = await feedItems(`${GNEWS_PROXY}?q=${encodeURIComponent(q)}`);
  return (
    viaVps ??
    feedItems(
      `https://news.google.com/rss/search?q=${encodeURIComponent(q)}&hl=en-US&gl=US&ceid=US:en`
    )
  );
}

async function feedItems(url: string) {
  const res = await fetch(url, {
    headers: { "User-Agent": HEADERS["User-Agent"] },
    signal: AbortSignal.timeout(7000),
  }).catch(() => null);
  if (!res?.ok) {
    return null;
  }
  return parseFeed(await res.text(), url);
}

/** One name per outlet: "Investing.com UK" → "Investing.com". */
function sourceName(s: string) {
  if (s.startsWith("Investing.com")) {
    return "Investing.com";
  }
  if (YAHOO_SOURCE.test(s)) {
    return "Yahoo Finance";
  }
  return s === "Bloomberg.com" ? "Bloomberg" : s;
}

const titleKey = (t: string) =>
  t
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
    .slice(0, 80);

/** Yahoo first, then Google News; one item per headline. */
function mergeNews(lists: (NewsItem[] | null)[]) {
  const seen = new Set<string>();
  const items: NewsItem[] = [];
  for (const [i, list] of lists.entries()) {
    for (const n of list ?? []) {
      // Google News titles end with " - Source"
      const title =
        i > 0 && n.source ? n.title.replace(TITLE_SOURCE, "") : n.title;
      const key = titleKey(title);
      if (!key || seen.has(key)) {
        continue;
      }
      seen.add(key);
      items.push({
        ...n,
        title,
        source: i === 0 ? "Yahoo Finance" : sourceName(n.source),
        // Google repeats the headline as the description
        summary: i === 0 ? n.summary : "",
      });
    }
  }
  return items;
}

/**
 * Headlines of one symbol: its Yahoo Finance feed plus Google News searches
 * for the company (one across the big financial sites: Bloomberg,
 * MarketWatch, Investing.com, Reuters, CNBC, WSJ…; one across all news).
 * Deduplicated by title, newest first. Only these fixed feeds: the general
 * /api/news route (any feed URL) stays behind the login.
 */
export async function loadNews(symbol: string): Promise<Answer> {
  if (!SYMBOL.test(symbol)) {
    return fail(400, "invalid");
  }
  const hit = newsCache.get(symbol);
  if (hit && Date.now() - hit.at < NEWS_TTL_MS) {
    return { status: 200, body: hit.body, maxAge: 300 };
  }
  const quote = await oneQuote(symbol).catch(() => null);
  const term = searchTerm(symbol, quote?.name);
  const sites = NEWS_SITES.map((d) => `site:${d}`).join(" OR ");
  const lists = await Promise.all([
    feedItems(
      `https://feeds.finance.yahoo.com/rss/2.0/headline?s=${encodeURIComponent(symbol)}&region=US&lang=en-US`
    ),
    googleNews(`"${term}" (${sites}) when:14d`),
    googleNews(`"${term}" stock when:7d`),
  ]);
  if (lists.every((l) => l === null)) {
    return hit
      ? { status: 200, body: hit.body, maxAge: 0 }
      : fail(502, "Sem notícias agora.");
  }
  const items = mergeNews(lists);
  items.sort((a, b) => b.date - a.date);
  const body = { items: items.slice(0, 90) };
  newsCache.set(symbol, { at: Date.now(), body });
  return { status: 200, body, maxAge: 300 };
}

/* ── Dividends ─────────────────────────────────────────────────────── */

const DIV_TTL_MS = 6 * 3_600_000;
const divCache = new Map<string, { at: number; body: unknown }>();

export interface DividendPayment {
  /** Ex-dividend date (ms) */
  date: number;
  amount: number;
}

/** Dividend payments of the last 10 years (Yahoo chart events). */
export async function loadDividends(symbol: string): Promise<Answer> {
  if (!SYMBOL.test(symbol)) {
    return fail(400, "invalid");
  }
  const hit = divCache.get(symbol);
  if (hit && Date.now() - hit.at < DIV_TTL_MS) {
    return { status: 200, body: hit.body, maxAge: 3600 };
  }
  const res = await fetch(
    `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}?range=10y&interval=3mo&events=div`,
    { headers: HEADERS, signal: AbortSignal.timeout(7000) }
  ).catch(() => null);
  if (!res?.ok) {
    return hit
      ? { status: 200, body: hit.body, maxAge: 0 }
      : fail(502, "Sem dados de dividendos agora.");
  }
  const json = (await res.json()) as {
    chart?: {
      result?: {
        meta?: { currency?: string };
        events?: {
          dividends?: Record<string, { amount?: number; date?: number }>;
        };
      }[];
    };
  };
  const r = json.chart?.result?.[0];
  const payments: DividendPayment[] = Object.values(r?.events?.dividends ?? {})
    .filter((d) => d.amount && d.date)
    .map((d) => ({ date: (d.date ?? 0) * 1000, amount: d.amount ?? 0 }))
    .sort((a, b) => a.date - b.date);
  const body = { currency: r?.meta?.currency ?? "", payments };
  divCache.set(symbol, { at: Date.now(), body });
  return { status: 200, body, maxAge: 3600 };
}

/* ── Quotes (watchlist, Explore) ───────────────────────────────────── */

const QUOTE_TTL_MS = 15_000;
const quoteCache = new Map<string, { at: number; quote: Quote | null }>();

export interface Quote {
  symbol: string;
  price: number;
  prevClose: number;
  change: number;
  changePct: number;
  currency: string;
  name: string;
  digits: number;
  marketState: string;
}

interface Meta {
  regularMarketPrice?: number;
  chartPreviousClose?: number;
  previousClose?: number;
  currency?: string;
  shortName?: string;
  longName?: string;
  priceHint?: number;
  currentTradingPeriod?: { regular?: { start: number; end: number } };
}

async function oneQuote(symbol: string): Promise<Quote | null> {
  const hit = quoteCache.get(symbol);
  if (hit && Date.now() - hit.at < QUOTE_TTL_MS) {
    return hit.quote;
  }
  const res = await fetch(
    `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}?interval=1d&range=5d`,
    { headers: HEADERS }
  ).catch(() => null);
  if (!res?.ok) {
    return hit?.quote ?? null;
  }
  const json = (await res.json()) as {
    chart?: {
      result?: {
        meta?: Meta;
        indicators?: { quote?: { close?: (number | null)[] }[] };
      }[];
    };
  };
  const r = json.chart?.result?.[0];
  const q = toQuote(symbol, r?.meta, r?.indicators?.quote?.[0]?.close ?? []);
  if (!q) {
    return null;
  }
  quoteCache.set(symbol, { at: Date.now(), quote: q });
  return q;
}

interface SparkResult {
  symbol?: string;
  response?: {
    meta?: Meta;
    indicators?: { quote?: { close?: (number | null)[] }[] };
  }[];
}

function toQuote(
  symbol: string,
  m: Meta | undefined,
  closes: (number | null)[]
): Quote | null {
  const price = m?.regularMarketPrice;
  if (!(m && price)) {
    return null;
  }
  // Previous session close: second to last daily close
  const valid = closes.filter((c): c is number => c != null);
  const prevClose =
    valid.length >= 2
      ? (valid.at(-2) ?? price)
      : (m.previousClose ?? m.chartPreviousClose ?? price);
  const period = m.currentTradingPeriod?.regular;
  const now = Date.now() / 1000;
  return {
    symbol,
    price,
    prevClose,
    change: price - prevClose,
    changePct: prevClose ? ((price - prevClose) / prevClose) * 100 : 0,
    currency: m.currency ?? "",
    name: m.shortName ?? m.longName ?? symbol,
    digits: m.priceHint ?? 2,
    marketState:
      period && now >= period.start && now <= period.end ? "open" : "closed",
  };
}

/** Every symbol in one request (Yahoo "spark"); null when it fails. */
async function quotesSpark(symbols: string[]) {
  const res = await fetch(
    `https://query1.finance.yahoo.com/v7/finance/spark?symbols=${symbols.map(encodeURIComponent).join(",")}&range=5d&interval=1d`,
    { headers: HEADERS }
  ).catch(() => null);
  if (!res?.ok) {
    return null;
  }
  const json = (await res.json().catch(() => null)) as {
    spark?: { result?: SparkResult[] };
  } | null;
  const results = json?.spark?.result;
  if (!results) {
    return null;
  }
  const out: Quote[] = [];
  for (const r of results) {
    const first = r.response?.[0];
    const q = r.symbol
      ? toQuote(
          r.symbol,
          first?.meta,
          first?.indicators?.quote?.[0]?.close ?? []
        )
      : null;
    if (q) {
      quoteCache.set(q.symbol, { at: Date.now(), quote: q });
      out.push(q);
    }
  }
  return out;
}

/** Last price and day change of up to 40 symbols ("A,B,C"). */
export async function loadQuotes(list: string): Promise<Answer> {
  const symbols = list
    .split(",")
    .filter((s) => SYMBOL.test(s))
    .slice(0, 40);
  const fresh = (s: string) => {
    const hit = quoteCache.get(s);
    return hit && Date.now() - hit.at < QUOTE_TTL_MS ? hit.quote : undefined;
  };
  const stale = symbols.filter((s) => fresh(s) === undefined);
  if (stale.length > 0 && !(await quotesSpark(stale))) {
    // Spark unavailable: one chart request per symbol, a few at a time
    for (let i = 0; i < stale.length; i += 4) {
      await Promise.all(stale.slice(i, i + 4).map(oneQuote));
    }
  }
  const quotes = symbols
    .map((s) => quoteCache.get(s)?.quote ?? null)
    .filter((q): q is Quote => q !== null);
  return { status: 200, body: { quotes }, maxAge: 10 };
}

/* ── Market movers (Explore → Mercados) ────────────────────────────── */

/** Yahoo's predefined US stock screeners behind each list. */
const MOVERS: Record<string, string> = {
  gainers: "day_gainers",
  losers: "day_losers",
  active: "most_actives",
};
const MOVERS_TTL_MS = 60_000;
const moversCache = new Map<string, { at: number; body: unknown }>();

export interface Mover {
  symbol: string;
  name: string;
  price: number;
  change: number;
  changePct: number;
  volume: number | null;
  marketCap: number | null;
  currency: string;
}

interface ScreenerQuote {
  symbol?: string;
  shortName?: string;
  longName?: string;
  regularMarketPrice?: number;
  regularMarketChange?: number;
  regularMarketChangePercent?: number;
  regularMarketVolume?: number;
  marketCap?: number;
  currency?: string;
}

/** US stocks with the biggest gains / drops / volume today (top 10). */
export async function loadMovers(kind: string): Promise<Answer> {
  const id = MOVERS[kind];
  if (!id) {
    return fail(400, "Lista desconhecida.");
  }
  const hit = moversCache.get(kind);
  if (hit && Date.now() - hit.at < MOVERS_TTL_MS) {
    return { status: 200, body: hit.body, maxAge: 60 };
  }
  const res = await fetch(
    `https://query1.finance.yahoo.com/v1/finance/screener/predefined/saved?scrIds=${id}&count=10`,
    { headers: HEADERS }
  ).catch(() => null);
  const json = res?.ok
    ? ((await res.json().catch(() => null)) as {
        finance?: { result?: { quotes?: ScreenerQuote[] }[] };
      } | null)
    : null;
  const quotes = json?.finance?.result?.[0]?.quotes;
  if (!quotes) {
    return hit
      ? { status: 200, body: hit.body, maxAge: 30 }
      : fail(502, "Yahoo indisponível.");
  }
  const movers: Mover[] = quotes
    .filter(
      (q): q is ScreenerQuote & { symbol: string; regularMarketPrice: number } =>
        Boolean(q.symbol) && typeof q.regularMarketPrice === "number"
    )
    .map((q) => ({
      symbol: q.symbol,
      name: q.shortName ?? q.longName ?? q.symbol,
      price: q.regularMarketPrice,
      change: q.regularMarketChange ?? 0,
      changePct: q.regularMarketChangePercent ?? 0,
      volume: q.regularMarketVolume ?? null,
      marketCap: q.marketCap ?? null,
      currency: q.currency ?? "USD",
    }));
  const body = { movers };
  moversCache.set(kind, { at: Date.now(), body });
  return { status: 200, body, maxAge: 60 };
}

/* ── Intraday spark lines (Explore cards) ──────────────────────────── */

const SPARK_TTL_MS = 60_000;
const sparkCache = new Map<string, { at: number; spark: Spark }>();
const BATCH = 20;

async function sparkBatch(symbols: string[]) {
  const res = await fetch(
    `https://query1.finance.yahoo.com/v7/finance/spark?symbols=${symbols.map(encodeURIComponent).join(",")}&range=1d&interval=15m`,
    { headers: HEADERS }
  ).catch(() => null);
  if (!res?.ok) {
    return [];
  }
  return parseSpark(await res.json().catch(() => null));
}

/** Today's 15-minute lines of up to 60 symbols ("A,B,C"). */
export async function loadSpark(list: string): Promise<Answer> {
  const symbols = list
    .split(",")
    .filter((s) => SYMBOL.test(s))
    .slice(0, 60);
  const now = Date.now();
  const stale = symbols.filter((s) => {
    const hit = sparkCache.get(s);
    return !hit || now - hit.at > SPARK_TTL_MS;
  });
  for (let i = 0; i < stale.length; i += BATCH) {
    for (const s of await sparkBatch(stale.slice(i, i + BATCH))) {
      sparkCache.set(s.symbol, { at: now, spark: s });
    }
  }
  const sparks = symbols
    .map((s) => sparkCache.get(s)?.spark)
    .filter((s): s is Spark => Boolean(s));
  return { status: 200, body: { sparks }, maxAge: 30 };
}

/* ── Chart candles ─────────────────────────────────────────────────── */

/*
 * OHLC candles for the big chart (forex, gold, indices, stocks, crypto).
 * Crypto in real time comes straight from Binance in the browser.
 */
const CANDLE_INTERVALS: Record<string, { interval: string; range: string }> = {
  "1m": { interval: "1m", range: "5d" },
  "2m": { interval: "2m", range: "30d" },
  "5m": { interval: "5m", range: "30d" },
  "15m": { interval: "15m", range: "60d" },
  "30m": { interval: "30m", range: "60d" },
  "1h": { interval: "60m", range: "730d" },
  "4h": { interval: "60m", range: "730d" },
  D: { interval: "1d", range: "10y" },
  W: { interval: "1wk", range: "max" },
  M: { interval: "1mo", range: "max" },
};
const CANDLE_TTL_MS = 4000;
// 4h is built from 1h candles: the live window must cover a whole 4h bucket
const LONG_LIVE = new Set(["4h", "D", "W", "M"]);
const candleCache = new Map<string, { at: number; body: unknown }>();

interface YahooChart {
  chart?: {
    result?: {
      meta?: Record<string, unknown>;
      timestamp?: number[];
      indicators?: {
        quote?: {
          open?: (number | null)[];
          high?: (number | null)[];
          low?: (number | null)[];
          close?: (number | null)[];
          volume?: (number | null)[];
        }[];
      };
    }[];
    error?: { description?: string } | null;
  };
}

function toCandleBody(json: YahooChart) {
  const r = json.chart?.result?.[0];
  const q = r?.indicators?.quote?.[0];
  const t = r?.timestamp ?? [];
  const out: {
    time: number;
    open: number;
    high: number;
    low: number;
    close: number;
    volume: number;
  }[] = [];
  t.forEach((ts, i) => {
    const o = q?.open?.[i];
    const h = q?.high?.[i];
    const l = q?.low?.[i];
    const c = q?.close?.[i];
    if (o != null && h != null && l != null && c != null) {
      out.push({
        time: ts * 1000,
        open: o,
        high: h,
        low: l,
        close: c,
        volume: q?.volume?.[i] ?? 0,
      });
    }
  });
  return { candles: out, meta: r?.meta ?? {} };
}

/** Candles of one timeframe; `live` = only the last day(s), for polling. */
export async function loadCandles(
  symbol: string,
  tf: string,
  live: boolean
): Promise<Answer> {
  const spec = CANDLE_INTERVALS[tf];
  if (!(SYMBOL.test(symbol) && spec)) {
    return fail(400, "Ativo ou intervalo inválido.");
  }
  // Live polls only need the last day
  let range = spec.range;
  if (live) {
    range = LONG_LIVE.has(tf) ? "5d" : "1d";
  }
  // Whole histories change only at their last candle
  const maxAge = live ? 5 : 30;
  const key = `${symbol}:${spec.interval}:${range}`;
  const hit = candleCache.get(key);
  if (hit && Date.now() - hit.at < CANDLE_TTL_MS) {
    return { status: 200, body: hit.body, maxAge };
  }
  const res = await fetch(
    `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}?interval=${spec.interval}&range=${range}&includePrePost=false`,
    { headers: HEADERS }
  ).catch(() => null);
  if (!res?.ok) {
    return fail(502, `Sem dados do Yahoo Finance (${res?.status ?? "rede"}).`);
  }
  const body = toCandleBody((await res.json()) as YahooChart);
  candleCache.set(key, { at: Date.now(), body });
  return { status: 200, body, maxAge };
}

/* ── Symbol search ─────────────────────────────────────────────────── */

interface YahooSearchQuote {
  symbol?: string;
  shortname?: string;
  longname?: string;
  exchDisp?: string;
  quoteType?: string;
  typeDisp?: string;
}

/** Stocks, ETFs, indices, forex, futures and crypto matching `q`. */
export async function loadSearch(query: string): Promise<Answer> {
  const q = query.trim().slice(0, 40);
  if (!q) {
    return { status: 200, body: { results: [] }, maxAge: 0 };
  }
  const res = await fetch(
    `https://query2.finance.yahoo.com/v1/finance/search?q=${encodeURIComponent(q)}&quotesCount=15&newsCount=0&listsCount=0`,
    { headers: HEADERS }
  ).catch(() => null);
  if (!res?.ok) {
    return {
      status: 502,
      body: { error: "Busca indisponível.", results: [] },
      maxAge: 0,
    };
  }
  const json = (await res.json().catch(() => ({}))) as {
    quotes?: YahooSearchQuote[];
  };
  const results = (json.quotes ?? [])
    .filter((x) => x.symbol)
    .map((x) => ({
      symbol: x.symbol as string,
      name: x.shortname ?? x.longname ?? x.symbol ?? "",
      exchange: x.exchDisp ?? "",
      type: x.typeDisp ?? x.quoteType ?? "",
    }));
  return { status: 200, body: { results }, maxAge: 600 };
}

/* ── Economic calendar ─────────────────────────────────────────────── */

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const CALENDAR_TTL_MS = 5 * 60_000;
const calendarCache = new Map<string, { at: number; data: unknown }>();

async function calendarEvents(from: string, to: string) {
  try {
    const events = await investingCalendar(from, to);
    if (events.length) {
      return { events, source: "Investing.com" };
    }
  } catch {
    // Investing.com may block servers: fall back to ForexFactory
  }
  const weeks = await Promise.allSettled([
    forexFactoryCalendar("thisweek"),
    forexFactoryCalendar("nextweek"),
  ]);
  const start = new Date(`${from}T00:00:00Z`).getTime() - 86_400_000;
  const end = new Date(`${to}T23:59:59Z`).getTime() + 86_400_000;
  const events = weeks
    .flatMap((w) => (w.status === "fulfilled" ? w.value : []))
    .filter((e: EconEvent) => {
      const t = new Date(e.time).getTime();
      return t >= start && t <= end;
    });
  return { events, source: "ForexFactory" };
}

const isEmpty = (data: unknown) =>
  ((data as { events?: unknown[] }).events?.length ?? 0) === 0;

/** Economic calendar for a date range (YYYY-MM-DD). */
export async function loadCalendar(from: string, to: string): Promise<Answer> {
  if (!(DAY.test(from) && DAY.test(to))) {
    return fail(400, "Datas inválidas.");
  }
  const key = `${from}:${to}`;
  const hit = calendarCache.get(key);
  // An empty answer (sources refusing for a moment) is retried soon
  const ttl = hit && isEmpty(hit.data) ? 30_000 : CALENDAR_TTL_MS;
  if (hit && Date.now() - hit.at < ttl) {
    return { status: 200, body: hit.data, maxAge: isEmpty(hit.data) ? 30 : 120 };
  }
  const result = await calendarEvents(from, to);
  const data = {
    ...result,
    events: result.events.sort((a, b) => a.time.localeCompare(b.time)),
    updatedAt: new Date().toISOString(),
  };
  calendarCache.set(key, { at: Date.now(), data });
  return { status: 200, body: data, maxAge: isEmpty(data) ? 30 : 120 };
}
