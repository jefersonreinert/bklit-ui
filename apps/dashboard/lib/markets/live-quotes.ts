"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useBrokerCatalog } from "./broker-catalog";
import { matchFeedSymbol } from "./mt5-candles";
import {
  refreshRelayQuotes,
  subscribeRelayQuotes,
  watchRelay,
} from "./relay-feed";
import type { Quote, WatchItem } from "./trading";

/**
 * Live prices for the watchlist from the MT5 relay: every tick of every
 * symbol the EA streams, daily change against yesterday's MT5 close. Rows
 * the MT5 knows but doesn't stream yet are asked for (the EA starts
 * sending them). The screen is refreshed at most 4 times a second.
 */

interface Live {
  bid: number;
  ask: number;
  /** yesterday's close (MT5 D1) */
  prev: number | null;
  digits: number;
  time: number;
}

const live = new Map<string, Live>();
const listeners = new Set<() => void>();
let version = 0;
let timer: ReturnType<typeof setTimeout> | null = null;
let unsub: (() => void) | null = null;
let refresh: ReturnType<typeof setInterval> | null = null;
const wanted = new Set<string>();

/** Next screen frame (~16 ms): as fast as the phone can show it. */
function changed() {
  if (timer) {
    return;
  }
  const flush = () => {
    timer = null;
    version++;
    for (const l of listeners) {
      l();
    }
  };
  timer =
    typeof requestAnimationFrame === "function"
      ? (requestAnimationFrame(flush) as unknown as ReturnType<
          typeof setTimeout
        >)
      : setTimeout(flush, 16);
}

// biome-ignore lint/suspicious/noExplicitAny: relay message
function onMessage(m: any) {
  if (m.e === "quotes") {
    for (const q of m.quotes ?? []) {
      if (!q?.s) {
        continue;
      }
      live.set(q.s, {
        bid: Number(q.b) || 0,
        ask: Number(q.a) || 0,
        prev: typeof q.p === "number" && q.p > 0 ? q.p : null,
        digits: Number(q.d) || 2,
        time: Number(q.m) || 0,
      });
    }
    // Ask again for rows still not streamed (socket was just opened)
    const missing = [...wanted].filter((s) => !live.has(s));
    watchRelay(missing);
  } else if (m.e === "t") {
    const cur = live.get(m.s);
    const bid = Number(m.b) || 0;
    if (bid <= 0) {
      return;
    }
    noteLag(m.s, Date.now() - (Number(m.m) || Date.now()));
    live.set(m.s, {
      bid,
      ask: Number(m.a) || 0,
      prev: cur?.prev ?? null,
      digits: cur?.digits ?? 2,
      time: Number(m.m) || Date.now(),
    });
  } else {
    return;
  }
  changed();
}

function start() {
  if (unsub) {
    return;
  }
  unsub = subscribeRelayQuotes(onMessage);
  // Yesterday's closes and symbols added meanwhile
  refresh = setInterval(refreshRelayQuotes, 30_000);
}

function stop() {
  unsub?.();
  unsub = null;
  if (refresh) {
    clearInterval(refresh);
    refresh = null;
  }
}

/* ------------------------- Tick delay (⚡ ms meter) ------------------------ */

/** Last delays per symbol: phone clock − MT5 tick time (ms). */
const lags = new Map<string, number[]>();

function noteLag(sym: string, ms: number) {
  const list = lags.get(sym) ?? [];
  list.push(ms);
  if (list.length > 30) {
    list.shift();
  }
  lags.set(sym, list);
}

/**
 * Typical delay of this symbol's ticks (median of the last 30), or null
 * without recent ticks. Phone and server clocks are NTP-synced; a skew of
 * a few ms shows up here too.
 */
export function tickDelay(sym: string): number | null {
  const list = lags.get(sym);
  if (!list?.length) {
    return null;
  }
  const sorted = [...list].sort((a, b) => a - b);
  return Math.round(sorted[Math.floor(sorted.length / 2)] ?? 0);
}

/** The delay meter, refreshed once a second. */
export function useTickDelay(sym: string | null | undefined): number | null {
  const [ms, setMs] = useState<number | null>(null);
  useEffect(() => {
    if (!sym) {
      setMs(null);
      return;
    }
    start();
    const read = () => setMs(tickDelay(sym));
    read();
    const id = setInterval(read, 1000);
    return () => clearInterval(id);
  }, [sym]);
  return ms;
}

/**
 * Re-render on new ticks: every screen frame, or at most once per
 * `throttleMs` (long lists and cards: redrawing them 60 times a second
 * made the phone stutter).
 */
function useLiveVersion(throttleMs = 0) {
  const [v, setV] = useState(version);
  useEffect(() => {
    start();
    let last = 0;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const l = () => {
      if (!throttleMs) {
        setV(version);
        return;
      }
      if (timer) {
        return;
      }
      const wait = Math.max(0, last + throttleMs - Date.now());
      timer = setTimeout(() => {
        timer = null;
        last = Date.now();
        setV(version);
      }, wait);
    };
    listeners.add(l);
    return () => {
      listeners.delete(l);
      if (timer) {
        clearTimeout(timer);
      }
      if (listeners.size === 0) {
        stop();
      }
    };
  }, [throttleMs]);
  return v;
}

/** Broker symbol of a watchlist row ("mt5:AAPL.NAS", or matched by label). */
export function brokerSymbolOf(
  item: WatchItem,
  catalogSymbols: string[] | null
): string | null {
  if (item.symbol.startsWith("mt5:")) {
    return item.symbol.slice(4);
  }
  if (!catalogSymbols) {
    return null;
  }
  return matchFeedSymbol(item.label, catalogSymbols);
}

/**
 * The quotes of these rows with MT5 live prices where the MT5 has them
 * (falls back to the given ones, e.g. Yahoo).
 */
export function useLiveQuotes<T extends Record<string, Quote | undefined>>(
  items: WatchItem[],
  base: T,
  /**
   * ask: request rows the MT5 doesn't stream yet (default). Long browsing
   * lists pass false: every row scrolled past used to be added to the
   * collector, ~140 symbols nobody chose, and its ticks fell behind.
   */
  {
    ask = true,
    throttleMs = 0,
  }: {
    ask?: boolean;
    /** Redraw at most this often (0: every frame). */
    throttleMs?: number;
  } = {}
): T {
  const v = useLiveVersion(throttleMs);
  const catalog = useBrokerCatalog();
  const symbols = useMemo(
    () => (catalog ? [...catalog.bySymbol.keys()] : null),
    [catalog]
  );
  const map = useMemo(() => {
    const out = new Map<string, string>();
    for (const i of items) {
      const b = brokerSymbolOf(i, symbols);
      if (b) {
        out.set(i.symbol, b);
      }
    }
    return out;
  }, [items, symbols]);

  // Rows the MT5 knows but doesn't stream yet: ask for them
  const asked = useRef(new Set<string>());
  useEffect(() => {
    if (!ask) {
      return;
    }
    const want: string[] = [];
    for (const b of map.values()) {
      wanted.add(b);
      if (!(live.has(b) || asked.current.has(b))) {
        asked.current.add(b);
        want.push(b);
      }
    }
    watchRelay(want);
  }, [map, ask]);

  // Same object while a row's price doesn't move, so only moving rows redraw
  const made = useRef(
    new Map<string, { bid: number; prev: number; q: Quote }>()
  );
  // biome-ignore lint/correctness/useExhaustiveDependencies: v = new ticks
  return useMemo(() => {
    const out: Record<string, Quote | undefined> = { ...base };
    const given = base as Record<string, Quote | undefined>;
    for (const [sym, b] of map) {
      const q = live.get(b);
      if (!q || q.bid <= 0) {
        continue;
      }
      const prev = q.prev ?? given[sym]?.prevClose ?? 0;
      const old = made.current.get(sym);
      if (old && old.bid === q.bid && old.prev === prev) {
        out[sym] = old.q;
        continue;
      }
      out[sym] = {
        symbol: sym,
        price: q.bid,
        prevClose: prev,
        change: prev ? q.bid - prev : 0,
        changePct: prev ? ((q.bid - prev) / prev) * 100 : 0,
        currency: given[sym]?.currency ?? "",
        name: given[sym]?.name ?? "",
        digits: q.digits,
        marketState: given[sym]?.marketState ?? "",
      };
      made.current.set(sym, { bid: q.bid, prev, q: out[sym] as Quote });
    }
    return out as T;
  }, [base, map, v]);
}
