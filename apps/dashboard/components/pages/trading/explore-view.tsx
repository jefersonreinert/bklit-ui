"use client";

import { Area, AreaChart, LinearGradient } from "@bklitui/ui/charts";
import { curveCardinal } from "@visx/curve";
import { memo, useId, useMemo, useState } from "react";
import { Spinner } from "@/components/ui/spinner";
import { timeAgo, useNews } from "@/lib/browser/news";
import { useNewsFeeds } from "@/lib/browser/store";
import { Icon, type IconName } from "@/lib/icons";
import { EXPLORE, type Spark, sparkChange } from "@/lib/markets/explore";
import {
  mergeSpark,
  useExploreLive,
  useMt5Spark,
} from "@/lib/markets/explore-live";
import type { Quote } from "@/lib/markets/trading";
import { autoDigits, formatPx } from "@/lib/markets/trading";
import { useSparks } from "@/lib/markets/use-overview";
import { cn } from "@/lib/utils";
import { SymbolIcon } from "./symbol-icon";
import { changeClass, pct } from "./trading-watchlist";

/**
 * TradingView's Explore tab: shortcuts to news and the economic calendar,
 * market cards per category with today's line, and top stories.
 */

const BASE = process.env.NEXT_PUBLIC_BASE_PATH ?? "";

/**
 * Today's line, drawn like the Dashboard cards: theme colour and the chart
 * fill (gradient / solid / pattern) chosen in Settings.
 */
const SparkLine = memo(function SparkLine({ closes }: { closes: number[] }) {
  const id = `spark-${useId().replace(/:/g, "")}`;
  // The chart's y axis starts at 0 for positive values, which flattens a
  // price line: plot the distance from the day's low instead, so the line
  // fills the card (only the shape is shown, no axis).
  const data = useMemo(() => {
    const low = Math.min(...closes);
    const range = Math.max(...closes) - low || 1;
    return closes.map((c, i) => ({
      date: new Date(i * 60_000),
      value: c - low + range * 0.12,
    }));
  }, [closes]);
  if (closes.length < 2) {
    return <div className="h-16" />;
  }
  return (
    <div className="pointer-events-none relative h-16 w-full overflow-hidden [&_.relative.w-full]:aspect-auto! [&_.relative.w-full]:h-16!">
      <AreaChart
        className="w-full"
        data={data}
        margin={{ top: 4, right: 0, bottom: 0, left: 0 }}
      >
        <LinearGradient
          from={COLOR}
          fromOpacity={0.4}
          id={id}
          to={COLOR}
          toOpacity={0}
        />
        <Area
          curve={curveCardinal.tension(0.6)}
          dataKey="value"
          fill={`url(#${id})`}
          fillOpacity={1}
          stroke={COLOR}
          strokeWidth={2}
        />
      </AreaChart>
    </div>
  );
});

const COLOR = "var(--kpi-1)";
const EMPTY: number[] = [];

const MarketCard = memo(function MarketCard({
  symbol,
  label,
  name,
  spark: yahoo,
  broker,
  quote,
  onPick,
}: {
  symbol: string;
  label: string;
  name: string;
  spark: Spark | undefined;
  /** MT5 symbol with live prices, if the broker has this market */
  broker?: string;
  quote?: Quote;
  onPick: (symbol: string) => void;
}) {
  const mt5Closes = useMt5Spark(broker);
  const spark = mergeSpark(yahoo, quote, mt5Closes);
  // The line changes on a new 15-minute candle only (not on every price),
  // so the chart isn't rebuilt while the price ticks
  const live = !!quote;
  const yahooCloses = yahoo?.closes;
  const lineCloses = useMemo(
    () =>
      live && mt5Closes && mt5Closes.length > 1
        ? mt5Closes
        : (yahooCloses ?? EMPTY),
    [live, mt5Closes, yahooCloses]
  );
  const change = spark ? sparkChange(spark) : null;
  const digits = spark?.price ? autoDigits(symbol, spark.price) : 2;
  return (
    <button
      className="flex min-w-0 flex-col gap-1 overflow-hidden rounded-2xl border bg-card pt-3 text-left transition-colors hover:bg-muted/40"
      onClick={() => onPick(symbol)}
      type="button"
    >
      <span className="flex items-center gap-2 px-3">
        <SymbolIcon className="size-7" label={label} symbol={symbol} />
        <span className="truncate font-semibold text-[15px]">{name}</span>
      </span>
      <span className="flex items-center gap-1 px-3 text-[11px] text-muted-foreground">
        {live ? (
          <>
            <span className="size-1.5 rounded-full bg-emerald-500" />
            MT5 · {broker}
          </>
        ) : (
          "Yahoo · atrasado"
        )}
      </span>
      <span className="px-3 text-[15px] tabular-nums">
        {spark?.price == null ? "—" : formatPx(spark.price, digits)}{" "}
        <span className="text-muted-foreground text-xs">{spark?.currency}</span>
      </span>
      <span
        className={cn("px-3 text-sm tabular-nums", changeClass(change ?? 0))}
      >
        {change == null ? " " : `${pct(change)} `}
        <span className="text-muted-foreground">hoje</span>
      </span>
      <SparkLine closes={lineCloses} />
    </button>
  );
});

function Shortcut({
  icon,
  label,
  href,
  onClick,
}: {
  icon: IconName;
  label: string;
  href?: string;
  onClick?: () => void;
}) {
  const cls =
    "flex flex-col items-center gap-2 rounded-2xl bg-muted/60 py-4 font-medium text-[15px] transition-colors hover:bg-muted";
  const body = (
    <>
      <Icon className="size-6" name={icon} />
      {label}
    </>
  );
  return href ? (
    <a className={cls} href={href}>
      {body}
    </a>
  ) : (
    <button className={cls} onClick={onClick} type="button">
      {body}
    </button>
  );
}

function TopStories() {
  const feeds = useNewsFeeds();
  const { items, loading } = useNews(feeds);
  return (
    <section className="flex flex-col">
      <a
        className="flex items-center gap-1 px-4 pt-6 pb-2 font-bold text-2xl"
        href={`${BASE}/noticias/`}
      >
        Principais notícias{" "}
        <Icon className="size-5" name="IconChevronRightSmall" />
      </a>
      {loading && !items ? (
        <div className="flex justify-center py-6">
          <Spinner />
        </div>
      ) : null}
      {(items ?? []).slice(0, 10).map((n) => (
        <a
          className="flex flex-col gap-1 border-b px-4 py-4"
          href={n.link}
          key={n.link}
          rel="noreferrer"
          target="_blank"
        >
          <span className="text-muted-foreground text-sm">
            {timeAgo(n.date)} · {n.source}
          </span>
          <span className="font-semibold text-[17px] leading-snug">
            {n.title}
          </span>
        </a>
      ))}
    </section>
  );
}

export function ExploreView({
  onPick,
  onSearch,
}: {
  onPick: (symbol: string) => void;
  onSearch: () => void;
}) {
  const [cat, setCat] = useState(EXPLORE[0]?.id ?? "indices");
  const category = EXPLORE.find((c) => c.id === cat) ?? EXPLORE[0];
  const items = category?.items ?? [];
  const { sparks } = useSparks(items.map((i) => i.symbol));
  // Short lists ask the MT5 for their symbols; stocks use only the ones it
  // already streams (each new symbol adds load to the collector)
  const { broker, quotes } = useExploreLive(items, cat !== "stocks");
  return (
    <div className="min-h-0 flex-1 overflow-y-auto pb-4">
      <div className="flex items-center justify-between px-4 pt-4">
        <h2 className="font-bold text-4xl tracking-tight">Explorar</h2>
        <button
          aria-label="Buscar ativo"
          className="flex size-10 items-center justify-center rounded-full hover:bg-muted"
          onClick={onSearch}
          type="button"
        >
          <Icon className="size-6" name="IconMagnifyingGlass" />
        </button>
      </div>
      <div className="grid grid-cols-3 gap-2 px-4 pt-4">
        <Shortcut
          href={`${BASE}/noticias/`}
          icon="IconNewspaper"
          label="Notícias"
        />
        <Shortcut
          href={`${BASE}/calendario/`}
          icon="IconCalendar1"
          label="Calendário"
        />
        <Shortcut
          icon="IconMagnifyingGlass"
          label="Buscar"
          onClick={onSearch}
        />
      </div>
      <div className="no-scrollbar flex gap-2 overflow-x-auto px-4 pt-4">
        {EXPLORE.map((c) => (
          <button
            className={cn(
              "shrink-0 rounded-full px-4 py-2 font-medium text-[15px]",
              c.id === cat ? "bg-foreground text-background" : "bg-muted/60"
            )}
            key={c.id}
            onClick={() => setCat(c.id)}
            type="button"
          >
            {c.label}
          </button>
        ))}
      </div>
      <div className="no-scrollbar grid auto-cols-[46%] grid-flow-col grid-rows-2 gap-3 overflow-x-auto px-4 pt-4 md:auto-cols-[30%]">
        {items.map((i) => (
          <MarketCard
            broker={broker[i.symbol]}
            key={i.symbol}
            label={i.label}
            name={i.name}
            onPick={onPick}
            quote={quotes[i.symbol]}
            spark={sparks[i.symbol]}
            symbol={i.symbol}
          />
        ))}
      </div>
      <TopStories />
    </div>
  );
}
