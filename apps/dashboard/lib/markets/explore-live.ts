"use client";

import { useEffect, useMemo, useState } from "react";
import { useBrokerCatalog } from "./broker-catalog";
import type { ExploreItem, Spark } from "./explore";
import { useLiveQuotes } from "./live-quotes";
import { matchFeedSymbol } from "./mt5-candles";
import { subscribeRelaySpark, useRelayList } from "./relay-feed";
import type { Quote, WatchItem } from "./trading";

/**
 * Explore cards on the MT5 live feed: each card's broker symbol (US500 for
 * the S&P 500, the nearest gold contract for GC1!...), its live price and
 * day change from the MT5, and today's line from MT5 15-minute candles.
 * Cards the broker doesn't have stay on Yahoo.
 */

const MONTHS = "FGHJKMNQUVXZ";

/** Nearest futures contract after this month ("GCG27_CFD", "WTI_F7"). */
export function frontContract(
  root: string,
  symbols: string[],
  now = new Date()
): string | null {
  const re = new RegExp(`^${root}_?([${MONTHS}])(\\d{1,2})(?:_CFD)?$`);
  const current = now.getFullYear() * 12 + now.getMonth();
  let best: { s: string; at: number } | null = null;
  for (const s of symbols) {
    const m = re.exec(s);
    if (!(m?.[1] && m[2])) {
      continue;
    }
    const year = m[2].length === 1 ? 2020 + Number(m[2]) : 2000 + Number(m[2]);
    const at = year * 12 + MONTHS.indexOf(m[1]);
    // The contract of this month is about to expire: take the next one
    if (at > current && (!best || at < best.at)) {
      best = { s, at };
    }
  }
  return best?.s ?? null;
}

/** Broker symbol of an Explore card, or null (no equivalent). */
export function exploreBrokerSymbol(
  item: ExploreItem,
  symbols: string[],
  set: Set<string>
): string | null {
  if (item.mt5 === null) {
    return null;
  }
  if (item.mt5?.startsWith("front:")) {
    return frontContract(item.mt5.slice(6), symbols);
  }
  if (item.mt5) {
    return set.has(item.mt5) ? item.mt5 : matchFeedSymbol(item.mt5, symbols);
  }
  // Stocks: the main listing ("AAPL.NAS", "T.NYSE"), then the ticker itself
  const ticker = item.label.replace(".", "-");
  // (".NAS-24": the 24-hour listing, when the broker has only that one)
  for (const ex of ["NAS", "NYSE", "NAS-24", "NYSE-24"]) {
    if (set.has(`${ticker}.${ex}`)) {
      return `${ticker}.${ex}`;
    }
  }
  return set.has(item.label) ? item.label : null;
}

export interface ExploreLive {
  /** card symbol → broker symbol */
  broker: Record<string, string>;
  quotes: Record<string, Quote | undefined>;
}

/**
 * Broker symbols and live quotes of these cards. With `askNew` false only
 * symbols the MT5 already streams are used: each new symbol adds load to
 * the collector terminal (dozens of stocks at once made its ticks lag), so
 * long lists (stocks) never ask for new ones.
 */
export function useExploreLive(
  items: ExploreItem[],
  askNew: boolean
): ExploreLive {
  const catalog = useBrokerCatalog();
  const list = useRelayList();
  const streamed = useMemo(
    () => (list ? new Set(list.symbols.map((x) => x.s)) : null),
    [list]
  );
  const broker = useMemo(() => {
    const out: Record<string, string> = {};
    if (!(catalog && (askNew || streamed))) {
      return out;
    }
    const symbols = [...catalog.bySymbol.keys()];
    const set = new Set(symbols);
    for (const i of items) {
      const b = exploreBrokerSymbol(i, symbols, set);
      if (b && (askNew || streamed?.has(b))) {
        out[i.symbol] = b;
      }
    }
    return out;
  }, [catalog, items, askNew, streamed]);
  const rows = useMemo<WatchItem[]>(
    () =>
      Object.values(broker).map((b) => ({
        symbol: `mt5:${b}`,
        label: b,
        name: b,
      })),
    [broker]
  );
  const base = useMemo(() => ({}) as Record<string, Quote | undefined>, []);
  const live = useLiveQuotes(rows, base, { throttleMs: 1000 });
  const quotes = useMemo(() => {
    const out: Record<string, Quote | undefined> = {};
    for (const [sym, b] of Object.entries(broker)) {
      out[sym] = live[`mt5:${b}`];
    }
    return out;
  }, [broker, live]);
  return { broker, quotes };
}

/** Today's line of a broker symbol from MT5 M15 candles (null: none yet). */
export function useMt5Spark(symbol: string | undefined): number[] | null {
  const [closes, setCloses] = useState<number[] | null>(null);
  useEffect(() => {
    setCloses(null);
    if (!symbol) {
      return;
    }
    return subscribeRelaySpark(symbol, setCloses);
  }, [symbol]);
  return closes;
}

/** The card's numbers: MT5 when live, Yahoo otherwise. */
export function mergeSpark(
  yahoo: Spark | undefined,
  quote: Quote | undefined,
  mt5Closes: number[] | null
): Spark | undefined {
  if (!quote) {
    return yahoo;
  }
  const closes =
    mt5Closes && mt5Closes.length > 1
      ? [...mt5Closes.slice(0, -1), quote.price]
      : [];
  return {
    symbol: yahoo?.symbol ?? quote.symbol,
    closes,
    price: quote.price,
    prevClose: quote.prevClose || yahoo?.prevClose || null,
    currency: yahoo?.currency ?? "",
  };
}
