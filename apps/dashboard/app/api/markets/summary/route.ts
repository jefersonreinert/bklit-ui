import { type NextRequest, NextResponse } from "next/server";
import {
  parseFundamentals,
  STATEMENT_FALLBACK,
  STATEMENT_TYPES,
} from "@/lib/markets/fundamentals";

export const dynamic = "force-dynamic";

/**
 * Fundamentals of one stock (Yahoo Finance quoteSummary). Yahoo wants a
 * session cookie + "crumb" for this endpoint: taken once per server
 * instance and renewed when refused. Answers cached for an hour.
 */

const SYMBOL = /^[A-Za-z0-9^=.-]{1,24}$/;
const TTL_MS = 60 * 60 * 1000;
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

const cache = new Map<string, { at: number; body: unknown }>();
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

export async function GET(request: NextRequest) {
  const symbol = request.nextUrl.searchParams.get("symbol") ?? "";
  if (!SYMBOL.test(symbol)) {
    return NextResponse.json({ error: "invalid" }, { status: 400 });
  }
  // Temporary: shape of the timeseries answer, to check missing lines
  if (request.nextUrl.searchParams.get("debug") === "ts") {
    // biome-ignore lint/suspicious/noExplicitAny: Yahoo JSON
    const ts = (await statements(symbol)) as any;
    const rows = (ts?.timeseries?.result ?? []).map(
      // biome-ignore lint/suspicious/noExplicitAny: Yahoo JSON
      (r: any) => ({
        type: r?.meta?.type,
        keys: Object.keys(r ?? {}),
        first: r?.[r?.meta?.type?.[0]]?.[0] ?? null,
      })
    );
    return NextResponse.json({ error: ts?.timeseries?.error ?? null, rows });
  }
  const hit = cache.get(symbol);
  if (hit && Date.now() - hit.at < TTL_MS) {
    return NextResponse.json(hit.body);
  }
  // One session for both calls
  if (!session) {
    await newSession();
  }
  const [json, ts] = await Promise.all([summary(symbol), statements(symbol)]);
  if (!json) {
    return hit
      ? NextResponse.json(hit.body)
      : NextResponse.json(
          { error: "Sem dados do Yahoo Finance agora." },
          { status: 502 }
        );
  }
  const body = { fundamentals: parseFundamentals(symbol, json, ts) };
  cache.set(symbol, { at: Date.now(), body });
  return NextResponse.json(body, {
    headers: { "Cache-Control": "private, max-age=600" },
  });
}
