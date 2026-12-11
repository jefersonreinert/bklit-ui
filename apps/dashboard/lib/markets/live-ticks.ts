"use client";

import type { LiveLinePoint } from "@bklitui/ui/charts";
import { useEffect, useMemo, useState } from "react";
import { useBrokerCatalog } from "./broker-catalog";
import { MT5_PREFIX, matchFeedSymbol } from "./mt5-candles";
import { subscribeRelayTicks } from "./relay-feed";
import type { WatchItem } from "./trading";

/**
 * Live line of a symbol from the MT5 relay: every tick (bid) of the last
 * few minutes, for the bklit LiveLineChart in the symbol overview.
 */

/** Ticks kept by default (seconds): the line window plus a little, so
 * the price scale follows the last minute only. */
const KEEP_SEC = 75;

/** Broker symbol of a watchlist/Explore row, or null (not at the broker). */
export function useBrokerSymbol(item: WatchItem | null): string | null {
  const catalog = useBrokerCatalog();
  return useMemo(() => {
    if (!item) {
      return null;
    }
    if (item.symbol.startsWith(MT5_PREFIX)) {
      return item.symbol.slice(MT5_PREFIX.length);
    }
    if (!catalog) {
      return null;
    }
    return matchFeedSymbol(item.label, [...catalog.bySymbol.keys()]);
  }, [item, catalog]);
}

export function useLiveTicks(
  symbol: string | null,
  enabled: boolean,
  keepSec = KEEP_SEC
) {
  const [data, setData] = useState<LiveLinePoint[]>([]);
  useEffect(() => {
    setData([]);
    if (!(symbol && enabled)) {
      return;
    }
    let points: LiveLinePoint[] = [];
    // New ticks reach the chart at most 4 times a second (it glides between
    // them on its own): re-rendering on every tick made phones stutter
    let timer: ReturnType<typeof setTimeout> | null = null;
    const publish = () => {
      if (timer !== null) {
        return;
      }
      timer = setTimeout(() => {
        timer = null;
        setData(points);
      }, 250);
    };
    const unsub = subscribeRelayTicks(symbol, (ticks, reset) => {
      const add = ticks.map((t) => ({ time: t.time / 1000, value: t.bid }));
      const all = reset ? add : [...points, ...add];
      const cutoff = (all.at(-1)?.time ?? Date.now() / 1000) - keepSec;
      points = all.filter((p) => p.time >= cutoff);
      publish();
    });
    return () => {
      unsub();
      if (timer !== null) {
        clearTimeout(timer);
      }
    };
  }, [symbol, enabled, keepSec]);
  return data;
}

/**
 * One point per second (the last price of each second): a clean, smooth
 * line instead of every jittery tick.
 */
export function perSecond(points: LiveLinePoint[]): LiveLinePoint[] {
  const out: LiveLinePoint[] = [];
  for (const p of points) {
    const sec = Math.floor(p.time);
    const last = out.at(-1);
    if (last && Math.floor(last.time) === sec) {
      out[out.length - 1] = { time: sec, value: p.value };
    } else {
      out.push({ time: sec, value: p.value });
    }
  }
  // The newest point keeps its exact time so the line reaches "now"
  const tip = points.at(-1);
  if (tip && out.length > 0) {
    out[out.length - 1] = tip;
  }
  return out;
}

export interface LiveCandle {
  date: Date;
  open: number;
  high: number;
  low: number;
  close: number;
}

/** Ticks → candles of `sec` seconds (live candlestick chart). */
export function toCandles(points: LiveLinePoint[], sec: number): LiveCandle[] {
  const out: LiveCandle[] = [];
  let bucket = -1;
  for (const p of points) {
    const b = Math.floor(p.time / sec);
    const cur = out.at(-1);
    if (cur && b === bucket) {
      cur.high = Math.max(cur.high, p.value);
      cur.low = Math.min(cur.low, p.value);
      cur.close = p.value;
    } else {
      bucket = b;
      out.push({
        date: new Date(b * sec * 1000),
        open: cur?.close ?? p.value,
        high: Math.max(cur?.close ?? p.value, p.value),
        low: Math.min(cur?.close ?? p.value, p.value),
        close: p.value,
      });
    }
  }
  return out;
}
