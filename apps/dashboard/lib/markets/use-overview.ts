"use client";

import { useEffect, useState } from "react";
import type { Spark } from "./explore";
import type { Fundamentals } from "./fundamentals";
import type { History, RangeId } from "./history";
import { fetchMarkets } from "./markets-api";
import type { Mover } from "./yahoo-api";

/** Data for the symbol overview sheet (history per range, news). */

const API = `${process.env.NEXT_PUBLIC_BASE_PATH ?? ""}/api`;

interface Loaded<T> {
  data: T | null;
  error: string | null;
  loading: boolean;
}

/**
 * Small stale-while-revalidate cache shared by the overview hooks: a symbol
 * opened again shows its last data at once (memory, then localStorage for
 * the slow-changing ones) while a fresh copy loads; the same URL is never
 * fetched twice at the same time (1D history and the day meta, prefetches).
 */
interface Entry {
  at: number;
  data: unknown;
}
const memory = new Map<string, Entry>();
const inflight = new Map<string, Promise<unknown>>();
const STORE_PREFIX = "ov:";
const STORE_MAX = 40;

function readStored(url: string): Entry | null {
  try {
    const raw = localStorage.getItem(STORE_PREFIX + url);
    return raw ? (JSON.parse(raw) as Entry) : null;
  } catch {
    return null;
  }
}

function writeStored(url: string, entry: Entry) {
  try {
    const keys: string[] = [];
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k?.startsWith(STORE_PREFIX)) {
        keys.push(k);
      }
    }
    if (keys.length >= STORE_MAX) {
      // Drop the oldest quarter
      const aged = keys
        .map((k) => [k, readStored(k.slice(STORE_PREFIX.length))?.at ?? 0])
        .sort((x, y) => Number(x[1]) - Number(y[1]));
      for (const [k] of aged.slice(0, STORE_MAX / 4)) {
        localStorage.removeItem(String(k));
      }
    }
    localStorage.setItem(STORE_PREFIX + url, JSON.stringify(entry));
  } catch {
    // storage full or disabled: memory only
  }
}

/** Last known data for a URL (memory, else localStorage when `persist`). */
function cached<T>(url: string, persist: boolean): Entry | null {
  const hit = memory.get(url);
  if (hit) {
    return hit;
  }
  const stored =
    persist && typeof window !== "undefined" ? readStored(url) : null;
  if (stored) {
    memory.set(url, stored);
  }
  return stored as (Entry & { data: T }) | null;
}

/** The route answered with an error message to show. */
class HttpError extends Error {}

/** Fetch JSON once per URL at a time and remember the answer. */
function load<T>(url: string, persist: boolean): Promise<T> {
  const running = inflight.get(url);
  if (running) {
    return running as Promise<T>;
  }
  const p = fetchMarkets(url)
    .then(async (res) => {
      const body = (await res.json().catch(() => null)) as
        | (T & { error?: string })
        | null;
      if (!(res.ok && body)) {
        throw new HttpError(body?.error ?? "Sem dados.");
      }
      const entry = { at: Date.now(), data: body };
      memory.set(url, entry);
      if (persist) {
        writeStored(url, entry);
      }
      return body as T;
    })
    .finally(() => inflight.delete(url));
  inflight.set(url, p);
  return p;
}

/**
 * Cached data for `url`: shows what is known now, refreshes it when older
 * than `freshMs`, and every `refreshMs` while mounted (0 = never).
 */
function useCached<T>(
  url: string | null,
  {
    freshMs,
    refreshMs = 0,
    persist = false,
  }: { freshMs: number; refreshMs?: number; persist?: boolean }
): Loaded<T> {
  const [state, setState] = useState<Loaded<T>>(() => {
    const hit = url ? cached<T>(url, persist) : null;
    return {
      data: (hit?.data as T) ?? null,
      error: null,
      loading: Boolean(url) && !hit,
    };
  });
  useEffect(() => {
    if (!url) {
      setState({ data: null, error: null, loading: false });
      return;
    }
    let alive = true;
    const run = () =>
      load<T>(url, persist)
        .then((data) => {
          if (alive) {
            setState({ data, error: null, loading: false });
          }
        })
        .catch((e: unknown) => {
          if (alive) {
            setState((s) =>
              s.data
                ? { ...s, loading: false }
                : {
                    data: null,
                    error: e instanceof HttpError ? e.message : "Sem conexão.",
                    loading: false,
                  }
            );
          }
        });
    const hit = cached<T>(url, persist);
    const known = (hit?.data as T) ?? null;
    setState((s) =>
      s.data === known && s.loading === !hit && !s.error
        ? s
        : { data: known, error: null, loading: !hit }
    );
    if (!hit || Date.now() - hit.at > freshMs) {
      run();
    }
    const t = refreshMs ? setInterval(run, refreshMs) : null;
    return () => {
      alive = false;
      if (t) {
        clearInterval(t);
      }
    };
  }, [url, freshMs, refreshMs, persist]);
  return state;
}

export type MoversKind = "gainers" | "losers" | "active";

/** US stocks with the biggest gains / drops / volume today (Explore). */
export function useMovers(kind: MoversKind) {
  const res = useCached<{ movers?: Mover[] }>(
    `${API}/markets/movers/?kind=${kind}`,
    { freshMs: 60_000, refreshMs: 60_000, persist: true }
  );
  return {
    movers: res.data?.movers ?? null,
    error: res.error,
    loading: res.loading,
  };
}

const historyUrl = (symbol: string, range: RangeId) =>
  `${API}/markets/history/?symbol=${encodeURIComponent(symbol)}&range=${range}`;

export function useHistory(symbol: string | null, range: RangeId) {
  const intraday = range === "1D";
  return useCached<History>(symbol ? historyUrl(symbol, range) : null, {
    // Today's chart follows the market
    freshMs: intraday ? 20_000 : 10 * 60_000,
    refreshMs: intraday ? 30_000 : 0,
    persist: !intraday,
  });
}

export interface NewsItem {
  title: string;
  link: string;
  summary: string;
  image: string;
  source: string;
  date: number;
}

const newsUrl = (symbol: string) =>
  `${API}/markets/news/?symbol=${encodeURIComponent(symbol)}&v=2`;

/** Headlines for one symbol (Yahoo + Google News across big outlets) (markets Worker, else the app). */
export function useSymbolNews(symbol: string | null, enabled: boolean) {
  const res = useCached<{ items?: NewsItem[] }>(
    symbol && enabled ? newsUrl(symbol) : null,
    { freshMs: 5 * 60_000, persist: true }
  );
  return {
    data: res.data ? (res.data.items ?? []) : null,
    error: res.error ? "Sem notícias agora." : null,
    loading: res.loading,
  };
}

export interface DividendHistory {
  currency: string;
  payments: { date: number; amount: number }[];
}

/** Dividend payments of the last 10 years (Yahoo; markets Worker first). */
export function useDividends(symbol: string | null) {
  const res = useCached<DividendHistory>(
    symbol && !NOT_A_COMPANY.test(symbol)
      ? `${API}/markets/dividends/?symbol=${encodeURIComponent(symbol)}`
      : null,
    { freshMs: 6 * 3_600_000, persist: true }
  );
  return { data: res.data, loading: res.loading };
}

/**
 * Start loading what the overview of `symbol` shows (history, company data,
 * news) so the sheet and its News tab open with the data already there.
 */
export function prefetchOverview(symbol: string) {
  const fresh = (url: string, ms: number) => {
    const hit = cached(url, true);
    return hit && Date.now() - hit.at < ms;
  };
  const urls: [string, number, boolean][] = [
    [historyUrl(symbol, "1D"), 20_000, false],
    [historyUrl(symbol, "1Y"), 10 * 60_000, true],
    [newsUrl(symbol), 5 * 60_000, true],
  ];
  if (!NOT_A_COMPANY.test(symbol)) {
    urls.push([summaryUrl(symbol), 30 * 60_000, true]);
  }
  for (const [url, ms, persist] of urls) {
    if (!fresh(url, ms)) {
      load(url, persist).catch(() => null);
    }
  }
}

/** Intraday spark lines for a set of symbols (refreshed every minute). */
export function useSparks(symbols: string[]) {
  const key = symbols.join(",");
  const [sparks, setSparks] = useState<Record<string, Spark>>({});
  const [locked, setLocked] = useState(false);
  useEffect(() => {
    if (!key) {
      return;
    }
    let alive = true;
    const load = async () => {
      try {
        const res = await fetchMarkets(
          `${API}/markets/spark/?symbols=${encodeURIComponent(key)}`
        );
        if (res.status === 401) {
          setLocked(true);
          return;
        }
        const body = (await res.json()) as { sparks: Spark[] };
        if (alive) {
          setSparks((prev) => {
            const next = { ...prev };
            for (const s of body.sparks) {
              next[s.symbol] = s;
            }
            return next;
          });
        }
      } catch {
        // keep the last lines
      }
    };
    load();
    const t = setInterval(load, 60_000);
    return () => {
      alive = false;
      clearInterval(t);
    };
  }, [key]);
  return { sparks, locked };
}

/** Indices, forex, futures and crypto have no company data. */
export const NOT_A_COMPANY = /^\^|=|-USD$/;

const summaryUrl = (symbol: string) =>
  `${API}/markets/summary/?symbol=${encodeURIComponent(symbol)}&v=2`;

/** Company fundamentals (stocks only; null for indices, forex…). */
export function useFundamentals(symbol: string | null) {
  const res = useCached<{ fundamentals?: Fundamentals | null }>(
    symbol && !NOT_A_COMPANY.test(symbol) ? summaryUrl(symbol) : null,
    { freshMs: 30 * 60_000, persist: true }
  );
  return { data: res.data?.fundamentals ?? null, loading: res.loading };
}
