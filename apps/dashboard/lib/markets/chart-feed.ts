"use client";

import { useMemo } from "react";
import type { Candle } from "@/components/pages/trading/mt5/engine/ChartEngine";
import type { OhlcCandle } from "../metatrader/ohlc-feed";
import { aggregateCandles } from "./aggregate";
import { type Mt5Candles, useMt5Candles } from "./mt5-candles";
import { type RelayCandles, useRelayCandles } from "./relay-feed";
import { type CustomTf, MINUTE, parseTimeframe } from "./timeframe";
import {
  type FeedSource,
  isPresetTf,
  type Timeframe,
  useCandles,
} from "./trading";

/**
 * Candles for the chart from the best source: the MT5 EA when it sends this
 * symbol (any timeframe, real time), otherwise Yahoo/Binance (the standard
 * timeframes, and custom whole minutes/hours/days built from them).
 */

const YAHOO_BASES: [Timeframe, number][] = [
  ["1h", 60 * MINUTE],
  ["30m", 30 * MINUTE],
  ["15m", 15 * MINUTE],
  ["5m", 5 * MINUTE],
  ["1m", MINUTE],
];

/** Yahoo/Binance candles a custom timeframe can be built from (null: none). */
export function webBaseFor(tf: CustomTf): Timeframe | null {
  switch (tf.unit) {
    case "s":
    case "T":
      return null;
    case "M":
      return "M";
    case "W":
      return "W";
    case "D":
      return "D";
    default:
      return YAHOO_BASES.find(([, ms]) => tf.ms % ms === 0)?.[0] ?? null;
  }
}

const UTC = { offsetMs: 0, brokerOffsetMs: 0 };

const noWebMessage = (mt5Only: boolean) =>
  mt5Only
    ? "Este ativo vem só do MT5: o EA está offline."
    : "Tempos em segundos e por ticks precisam do EA MT5 (CasaBrasaOHLCExport) enviando este ativo.";
const noop = () => undefined;

export interface ChartFeed {
  candles: Candle[] | null;
  error: string | null;
  digits?: number;
  source: FeedSource;
  reload: () => void;
  /** EA status when the candles come from MT5. */
  ea: Mt5Candles | null;
  /** Broker symbol when the candles stream live from the MT5 relay */
  liveSymbol?: string | null;
  loadOlder: () => void;
}

/**
 * Yahoo/Binance candles for a timeframe (custom whole minutes/hours/days
 * built from the standard ones). `eaPending`: still checking the EA.
 */
function useWebFeed(
  symbol: string,
  tfId: string,
  enabled: boolean,
  eaPending: boolean
): ChartFeed {
  const tf = useMemo(() => parseTimeframe(tfId), [tfId]);
  const base = tf ? webBaseFor(tf) : null;
  const preset = isPresetTf(tfId) ? tfId : base;
  // "mt5:US2000" exists only in the EA: no Yahoo/Binance fallback
  const mt5Only = symbol.startsWith("mt5:");
  const web = useCandles(
    symbol,
    preset ?? "1m",
    enabled && preset !== null && !mt5Only
  );

  const webCandles = useMemo(() => {
    if (!(web.candles && tf) || isPresetTf(tfId)) {
      return web.candles;
    }
    const src = web.candles.map(
      (c): OhlcCandle => ({ volume: 0, realVolume: 0, spread: 0, ...c })
    );
    return aggregateCandles(src, tf, UTC);
  }, [web.candles, tf, tfId]);

  if (!tf) {
    return {
      ...web,
      error: "Tempo gráfico inválido.",
      ea: null,
      loadOlder: noop,
    };
  }
  if (preset === null || mt5Only) {
    return {
      candles: eaPending ? null : [],
      error: eaPending ? null : noWebMessage(mt5Only),
      digits: undefined,
      source: "mt5",
      reload: noop,
      ea: null,
      loadOlder: noop,
    };
  }
  return { ...web, candles: webCandles, ea: null, loadOlder: noop };
}

function relayFeed(relay: RelayCandles): ChartFeed {
  return {
    liveSymbol: relay.symbol,
    candles: relay.candles,
    error: null,
    digits: relay.digits,
    source: "mt5",
    reload: noop,
    ea: null,
    loadOlder: relay.loadOlder,
  };
}

/**
 * Without the panel database (Convex): the MT5 relay when it streams this
 * symbol, Yahoo/Binance otherwise.
 */
export function useWebChartCandles(
  symbol: string,
  tfId: string,
  label = symbol
): ChartFeed {
  const relay = useRelayCandles(
    symbol.startsWith("mt5:") ? symbol.slice(4) : label,
    tfId
  );
  const web = useWebFeed(
    symbol,
    tfId,
    relay.available === false,
    relay.available === undefined
  );
  return relay.available ? relayFeed(relay) : web;
}

/** EA first, Yahoo/Binance otherwise. Must run under a ConvexProvider. */
export function useChartCandles(
  symbol: string,
  label: string,
  tfId: string,
  alignUtc = false
): ChartFeed {
  // 1. MT5 relay (live ticks, no database); 2. EA through Convex; 3. web
  const want = symbol.startsWith("mt5:") ? symbol.slice(4) : label;
  const relay = useRelayCandles(want, tfId, alignUtc);
  const ea = useMt5Candles(want, tfId, alignUtc);
  const fromEa = ea.available === true && relay.available === false;
  const web = useWebFeed(
    symbol,
    tfId,
    relay.available === false && !fromEa,
    relay.available === undefined || ea.available === undefined
  );
  if (relay.available) {
    return relayFeed(relay);
  }
  if (!fromEa) {
    return web;
  }
  return {
    candles: ea.candles,
    error: ea.candles?.length ? null : ea.error,
    digits: ea.digits,
    source: "mt5",
    reload: noop,
    ea,
    loadOlder: ea.loadOlder,
  };
}
