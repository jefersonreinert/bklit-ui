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

function changed() {
  if (timer) {
    return;
  }
  timer = setTimeout(() => {
    timer = null;
    version++;
    for (const l of listeners) {
      l();
    }
  }, 250);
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

function useLiveVersion() {
  const [, setV] = useState(version);
  useEffect(() => {
    start();
    const l = () => setV(version);
    listeners.add(l);
    return () => {
      listeners.delete(l);
      if (listeners.size === 0) {
        stop();
      }
    };
  }, []);
  return version;
}

/** Broker symbol of a watchlist row ("mt5:AAPL.NAS", or matched by label). */
function brokerSymbolOf(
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
  base: T
): T {
  const v = useLiveVersion();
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
    const ask: string[] = [];
    for (const b of map.values()) {
      wanted.add(b);
      if (!(live.has(b) || asked.current.has(b))) {
        asked.current.add(b);
        ask.push(b);
      }
    }
    watchRelay(ask);
  }, [map]);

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
    }
    return out as T;
  }, [base, map, v]);
}
