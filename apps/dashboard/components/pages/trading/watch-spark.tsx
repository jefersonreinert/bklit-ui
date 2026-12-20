"use client";

import { Area, AreaChart } from "@bklitui/ui/charts";
import { curveMonotoneX } from "@visx/curve";
import { memo, useEffect, useMemo, useRef, useState } from "react";
import { useBrokerCatalog } from "@/lib/markets/broker-catalog";
import { useMt5Spark } from "@/lib/markets/explore-live";
import { brokerSymbolOf } from "@/lib/markets/live-quotes";
import type { WatchItem } from "@/lib/markets/trading";

/**
 * Neutral, like the Dashboard cards: the text colour, or the Anthropic
 * brown of the beige theme (--watch-spark, set in globals.css).
 */
const COLOR = "var(--watch-spark, var(--foreground))";

/** How often the live price is added to the line (a redraw per tick is too much). */
const LIVE_MS = 5000;

/**
 * Today's line of a watchlist row, shown when the watchlist is wide: MT5
 * 15-minute candles plus the live price (Yahoo's line when the broker
 * doesn't have the symbol). Drawn with the chart fill chosen in
 * Configurações → Gráficos (gradient, solid or texture), in a neutral
 * colour.
 */
export const WatchSpark = memo(function WatchSpark({
  item,
  price,
  yahoo,
}: {
  item: WatchItem;
  price: number | undefined;
  /** Yahoo closes, for symbols the broker doesn't have */
  yahoo: number[] | undefined;
}) {
  const catalog = useBrokerCatalog();
  const broker = useMemo(
    () =>
      brokerSymbolOf(item, catalog ? [...catalog.bySymbol.keys()] : null) ??
      undefined,
    [item, catalog]
  );
  const mt5 = useMt5Spark(broker);

  // The live price, sampled every few seconds
  const latest = useRef(price);
  latest.current = price;
  const [live, setLive] = useState(price);
  useEffect(() => {
    setLive(latest.current);
    const t = setInterval(() => setLive(latest.current), LIVE_MS);
    return () => clearInterval(t);
  }, []);

  const closes = useMemo(() => {
    if (mt5 && mt5.length > 1) {
      return live === undefined ? mt5 : [...mt5.slice(0, -1), live];
    }
    return yahoo ?? [];
  }, [mt5, live, yahoo]);

  const data = useMemo(() => {
    // Distance from the day's low: the chart's y axis starts at 0, which
    // would flatten a price line
    const low = Math.min(...closes);
    const range = Math.max(...closes) - low || 1;
    return closes.map((c, i) => ({
      date: new Date(i * 60_000),
      value: c - low + range * 0.1,
    }));
  }, [closes]);

  if (closes.length < 2) {
    return <span aria-hidden="true" className="block h-7 w-full" />;
  }
  return (
    <span
      aria-hidden="true"
      className="pointer-events-none relative block h-7 w-full overflow-hidden [&_.relative.w-full]:aspect-auto! [&_.relative.w-full]:h-7!"
    >
      <AreaChart
        animationDuration={0}
        className="w-full"
        data={data}
        margin={{ top: 2, right: 0, bottom: 0, left: 0 }}
      >
        <Area
          curve={curveMonotoneX}
          dataKey="value"
          fill={COLOR}
          fillOpacity={0.22}
          stroke={COLOR}
          strokeWidth={1.25}
        />
      </AreaChart>
    </span>
  );
});
