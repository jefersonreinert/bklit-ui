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

/** Ticks kept (seconds): the chart window plus a little, so the price
 * scale follows the last minute only. */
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

export function useLiveTicks(symbol: string | null, enabled: boolean) {
  const [data, setData] = useState<LiveLinePoint[]>([]);
  useEffect(() => {
    setData([]);
    if (!(symbol && enabled)) {
      return;
    }
    let points: LiveLinePoint[] = [];
    let frame: number | null = null;
    const publish = () => {
      if (frame !== null) {
        return;
      }
      frame = requestAnimationFrame(() => {
        frame = null;
        setData(points);
      });
    };
    const unsub = subscribeRelayTicks(symbol, (ticks, reset) => {
      const add = ticks.map((t) => ({ time: t.time / 1000, value: t.bid }));
      const all = reset ? add : [...points, ...add];
      const cutoff = (all.at(-1)?.time ?? Date.now() / 1000) - KEEP_SEC;
      points = all.filter((p) => p.time >= cutoff);
      publish();
    });
    return () => {
      unsub();
      if (frame !== null) {
        cancelAnimationFrame(frame);
      }
    };
  }, [symbol, enabled]);
  return data;
}
