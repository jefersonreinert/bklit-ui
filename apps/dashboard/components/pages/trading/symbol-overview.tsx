"use client";

import {
  Candlestick,
  CandlestickChart,
  LiveLine,
  LiveLineChart,
  LiveXAxis,
  LiveYAxis,
  XAxis,
} from "@bklitui/ui/charts";
import { curveCatmullRom } from "@visx/curve";
import { useCallback, useEffect, useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { Spinner } from "@/components/ui/spinner";
import { appLocale } from "@/lib/i18n/locale";
import { Icon } from "@/lib/icons";
import {
  type History,
  periodChange,
  RANGE_LABEL,
  RANGE_PAST,
  RANGES,
  type RangeId,
} from "@/lib/markets/history";
import {
  perSecond,
  toCandles,
  useBrokerSymbol,
  useLiveTicks,
} from "@/lib/markets/live-ticks";
import { technicals } from "@/lib/markets/technicals";
import {
  autoDigits,
  formatPx,
  type Quote,
  type WatchItem,
} from "@/lib/markets/trading";
import {
  prefetchOverview,
  useHistory,
  useSymbolNews,
} from "@/lib/markets/use-overview";
import { cn } from "@/lib/utils";
import { Deferred } from "./deferred";
import type { OverviewFocus } from "./overview-focus";
import { RangeChart } from "./range-chart";
import { SymbolAi } from "./symbol-ai";
import { SymbolCompare } from "./symbol-compare";
import { SymbolFundamentals } from "./symbol-fundamentals";
import { SymbolIcon } from "./symbol-icon";
import { SymbolStats } from "./symbol-stats";
import { TechnicalsGauge } from "./technicals-gauge";
import { changeClass, PriceText, pct, signed } from "./trading-watchlist";

/**
 * Symbol overview (TradingView's bottom sheet): price and change, range
 * chart 1D … All, key data, technical rating, news and details.
 */

type Tab = "overview" | "news" | "ai";

function compact(n: number) {
  return n.toLocaleString(appLocale(), {
    notation: "compact",
    maximumFractionDigits: 2,
  });
}

function KeyData({ day, digits }: { day: History | null; digits: number }) {
  const m = day?.meta;
  const rows: [string, string][] = [
    ["Volume", m?.volume ? compact(m.volume) : "N/D"],
    [
      "Fechamento anterior",
      m?.previousClose == null ? "—" : formatPx(m.previousClose, digits),
    ],
    ["Abertura", m?.open == null ? "—" : formatPx(m.open, digits)],
    [
      "Faixa do dia",
      m?.dayLow == null || m.dayHigh == null
        ? "—"
        : `${formatPx(m.dayLow, digits)} — ${formatPx(m.dayHigh, digits)}`,
    ],
    [
      "Faixa de 52 semanas",
      m?.low52 == null || m.high52 == null
        ? "—"
        : `${formatPx(m.low52, digits)} — ${formatPx(m.high52, digits)}`,
    ],
  ];
  return (
    <section className="flex flex-col">
      <h3 className="mb-1 font-semibold text-lg">Dados principais</h3>
      {rows.map(([k, v]) => (
        <div className="flex justify-between gap-3 py-2.5 text-[15px]" key={k}>
          <span className="text-muted-foreground">{k}</span>
          <span className="font-medium tabular-nums">
            {v}{" "}
            {v !== "—" && v !== "N/D" && k !== "Volume" ? (
              <span className="text-muted-foreground text-xs">
                {m?.currency}
              </span>
            ) : null}
          </span>
        </div>
      ))}
    </section>
  );
}

function News({ symbol }: { symbol: string }) {
  const news = useSymbolNews(symbol, true);
  if (news.loading) {
    return (
      <div className="flex justify-center py-8">
        <Spinner />
      </div>
    );
  }
  if (!news.data?.length) {
    return (
      <p className="py-8 text-center text-muted-foreground text-sm">
        {news.error ?? "Sem notícias recentes para este ativo."}
      </p>
    );
  }
  return (
    <ul className="flex flex-col">
      {news.data.slice(0, 25).map((n) => (
        <li className="border-b" key={n.link}>
          <a
            className="flex flex-col gap-0.5 py-3"
            href={n.link}
            rel="noreferrer"
            target="_blank"
          >
            <span className="text-muted-foreground text-xs">
              {new Date(n.date).toLocaleString(appLocale(), {
                dateStyle: "short",
                timeStyle: "short",
              })}{" "}
              · {n.source || "Yahoo Finance"}
            </span>
            <span className="font-medium text-[15px] leading-snug">
              {n.title}
            </span>
          </a>
        </li>
      ))}
    </ul>
  );
}

function Header({
  item,
  meta,
}: {
  item: WatchItem;
  meta: History["meta"] | undefined;
}) {
  return (
    <SheetHeader className="flex-row items-center gap-3 p-4 pb-2">
      <SymbolIcon className="size-12" label={item.label} symbol={item.symbol} />
      <div className="min-w-0 flex-1 text-left">
        <SheetTitle className="truncate text-lg">
          {meta?.name || item.name}
        </SheetTitle>
        <SheetDescription className="truncate">
          {item.label}
          {meta?.exchange ? ` · ${meta.exchange}` : ""}
        </SheetDescription>
      </div>
    </SheetHeader>
  );
}

function PriceBlock({
  symbol,
  price,
  quote,
  digits,
  currency,
  change,
  range,
}: {
  symbol: string;
  price: number | null;
  quote: Quote | undefined;
  digits: number;
  currency: string;
  change: ReturnType<typeof periodChange>;
  range: RangeId;
}) {
  const day = quote ? { abs: quote.change, pct: quote.changePct } : null;
  return (
    <div className="px-4">
      <p className="flex items-baseline gap-2">
        <span className="font-bold text-4xl tracking-tight">
          {price == null ? (
            "—"
          ) : (
            <PriceText digits={digits} symbol={symbol} value={price} />
          )}
        </span>
        <span className="font-medium text-sm">{currency}</span>
      </p>
      {day ? (
        <p
          className={cn(
            "font-medium text-lg tabular-nums",
            changeClass(day.pct)
          )}
        >
          {signed(day.abs, digits)} {pct(day.pct)}{" "}
          <span className="font-normal text-muted-foreground text-sm">
            {quote?.marketState === "open" ? "agora" : "no fechamento"}
          </span>
        </p>
      ) : null}
      {change && range !== "1D" ? (
        <p className={cn("text-sm tabular-nums", changeClass(change.pct))}>
          {signed(change.abs, digits)} {pct(change.pct)} {RANGE_PAST[range]}
        </p>
      ) : null}
    </div>
  );
}

/** Everything the sheet shows for one symbol and range. */
function useOverview(
  item: WatchItem,
  quote: Quote | undefined,
  range: RangeId
) {
  const hist = useHistory(item.symbol, range);
  const day = useHistory(item.symbol, "1D");
  const year = useHistory(item.symbol, "1Y");
  const meta = day.data?.meta ?? hist.data?.meta;
  const price = quote?.price ?? meta?.price ?? null;
  const digits = autoDigits(
    item.symbol,
    price ?? 1,
    meta?.digits ?? quote?.digits
  );
  const change = hist.data ? periodChange(hist.data, range) : null;
  const tech = useMemo(
    () =>
      year.data
        ? technicals(
            year.data.points.map((p) => ({ high: p.h, low: p.l, close: p.c }))
          )
        : null,
    [year.data]
  );
  const baseline =
    range === "1D"
      ? (hist.data?.meta.previousClose ?? null)
      : (change?.base ?? null);
  return { hist, day, year, meta, price, digits, change, tech, baseline };
}

/** The range chart (1D … All) from Yahoo, or its loading / empty state. */
function HistoryChart({
  hist,
  baseline,
  digits,
  range,
  change,
}: {
  hist: ReturnType<typeof useHistory>;
  baseline: number | null;
  digits: number;
  range: RangeId;
  change: ReturnType<typeof periodChange>;
}) {
  if (hist.data && hist.data.points.length > 1) {
    return (
      <RangeChart
        baseline={baseline}
        digits={digits}
        points={hist.data.points}
        range={range}
        up={(change?.pct ?? 0) >= 0}
      />
    );
  }
  return (
    <div className="flex h-56 items-center justify-center text-muted-foreground text-sm">
      {hist.loading ? (
        <Spinner />
      ) : (
        (hist.error ?? "Sem dados para este período.")
      )}
    </div>
  );
}

/** Dashboard chart colour of the theme (same as the KPI cards). */
const LIVE_COLOR = "var(--kpi-1)";

/** Smooth, well-defined live curve (passes through every point). */
const LIVE_CURVE = curveCatmullRom.alpha(0.5);
/** Live candles: 5-second candles over the last 3 minutes. */
const CANDLE_SEC = 5;
const CANDLE_KEEP_SEC = 180;

type LiveMode = "line" | "candles";

function WaitingTicks() {
  return (
    <div className="flex h-56 flex-col items-center justify-center gap-2 text-muted-foreground text-sm">
      <Spinner />
      Esperando os ticks do MT5…
    </div>
  );
}

/** Line of the last minute, one point per second. */
function LiveLineView({ broker, digits }: { broker: string; digits: number }) {
  const ticks = useLiveTicks(broker, true);
  const data = useMemo(() => perSecond(ticks), [ticks]);
  const format = useCallback((v: number) => formatPx(v, digits), [digits]);
  if (data.length < 2) {
    return <WaitingTicks />;
  }
  return (
    <LiveLineChart
      data={data}
      exaggerate
      frameMs={100}
      margin={{ top: 28, right: 72, bottom: 28, left: 8 }}
      numXTicks={3}
      style={{ height: 224 }}
      value={data.at(-1)?.value ?? 0}
      window={60}
    >
      <LiveLine
        curve={LIVE_CURVE}
        dataKey="value"
        formatValue={format}
        // The SVG pulse repaints the whole textured chart every frame
        pulse={false}
        stroke={LIVE_COLOR}
        strokeWidth={2.5}
      />
      <LiveXAxis />
      <LiveYAxis formatValue={format} position="right" />
    </LiveLineChart>
  );
}

/** 5-second candles of the last 3 minutes, in the dashboard colour. */
function LiveCandlesView({ broker }: { broker: string }) {
  const ticks = useLiveTicks(broker, true, CANDLE_KEEP_SEC);
  const data = useMemo(() => toCandles(ticks, CANDLE_SEC), [ticks]);
  if (data.length < 2) {
    return <WaitingTicks />;
  }
  return (
    <CandlestickChart
      animationDuration={0}
      data={data}
      margin={{ top: 28, right: 12, bottom: 28, left: 12 }}
      style={{ height: 224 }}
    >
      <Candlestick
        animate={false}
        negativeFill="color-mix(in oklab, var(--kpi-1) 35%, transparent)"
        positiveFill={LIVE_COLOR}
      />
      <XAxis />
    </CandlestickChart>
  );
}

/**
 * Live chart of the MT5 ticks (bklit LiveLineChart or candles): dashboard
 * colour and the chart fill (gradient / solid / pattern) chosen in Settings.
 */
function LiveChart({ broker, digits }: { broker: string; digits: number }) {
  const [mode, setMode] = useState<LiveMode>("line");
  return (
    <div className="relative">
      {mode === "line" ? (
        <LiveLineView broker={broker} digits={digits} />
      ) : (
        <LiveCandlesView broker={broker} />
      )}
      <span className="absolute top-1 left-3 flex items-center gap-1.5 text-muted-foreground text-xs">
        <span className="size-1.5 animate-pulse rounded-full bg-emerald-500" />
        MT5 · {broker} · ao vivo
      </span>
      <div className="absolute top-0 right-2 flex rounded-full bg-muted p-0.5">
        {(
          [
            ["line", "IconLineChart2", "Linha ao vivo"],
            ["candles", "IconTradingViewCandles", "Velas ao vivo"],
          ] as const
        ).map(([m, icon, label]) => (
          <button
            aria-label={label}
            aria-pressed={mode === m}
            className={cn(
              "flex size-7 items-center justify-center rounded-full transition-colors",
              mode === m
                ? "bg-background text-foreground shadow-sm"
                : "text-muted-foreground"
            )}
            key={m}
            onClick={() => setMode(m)}
            title={label}
            type="button"
          >
            <Icon className="size-4" name={icon} />
          </button>
        ))}
      </div>
    </div>
  );
}

const TABS: [Tab, string][] = [
  ["overview", "Visão geral"],
  ["news", "Notícias"],
  ["ai", "IA"],
];

function TabBar({ tab, onPick }: { tab: Tab; onPick: (t: Tab) => void }) {
  return (
    <div className="sticky top-0 z-10 flex gap-1 border-b bg-popover px-3 py-2">
      {TABS.map(([t, label]) => (
        <button
          className={cn(
            "rounded-lg px-3 py-1.5 font-medium text-[15px]",
            tab === t ? "bg-muted" : "text-muted-foreground"
          )}
          key={t}
          onClick={() => onPick(t)}
          type="button"
        >
          {label}
        </button>
      ))}
    </div>
  );
}

/** News and IA tabs, mounted once opened and kept under the others. */
function ExtraTabs({
  tab,
  seen,
  item,
  name,
  price,
}: {
  tab: Tab;
  seen: Partial<Record<Tab, boolean>>;
  item: WatchItem;
  name: string;
  price: number | null;
}) {
  return (
    <>
      {tab === "news" || seen.news ? (
        <div className={cn("px-4 py-4", tab !== "news" && "hidden")}>
          <News symbol={item.symbol} />
        </div>
      ) : null}
      {tab === "ai" || seen.ai ? (
        <div className={cn("px-4 py-4", tab !== "ai" && "hidden")}>
          <SymbolAi
            label={item.label}
            name={name}
            price={price}
            symbol={item.symbol}
          />
        </div>
      ) : null}
    </>
  );
}

function Body({
  item,
  quote,
  onOpenChart,
  focus,
}: {
  item: WatchItem;
  quote: Quote | undefined;
  onOpenChart: (symbol: string) => void;
  focus: OverviewFocus;
}) {
  useEffect(() => {
    if (focus !== "technicals") {
      return;
    }
    const t = setTimeout(
      () =>
        document
          .getElementById("ov-technicals")
          ?.scrollIntoView({ behavior: "smooth", block: "start" }),
      450
    );
    return () => clearTimeout(t);
  }, [focus]);
  const [range, setRange] = useState<RangeId>("1D");
  const [live, setLive] = useState(false);
  const broker = useBrokerSymbol(item);
  const [tab, setTab] = useState<Tab>("overview");
  const { hist, day, year, meta, price, digits, change, tech, baseline } =
    useOverview(item, quote, range);
  // News and company data load with the sheet, not when their part opens
  useEffect(() => prefetchOverview(item.symbol), [item.symbol]);
  // The overview stays mounted under the News tab: switching back is instant
  // Tabs stay mounted once opened: switching back is instant
  const [seen, setSeen] = useState<Partial<Record<Tab, boolean>>>({});

  return (
    <>
      <Header item={item} meta={meta} />
      <PriceBlock
        change={change}
        currency={meta?.currency ?? quote?.currency ?? ""}
        digits={digits}
        price={price}
        quote={quote}
        range={range}
        symbol={item.symbol}
      />
      <div className="relative mt-2 px-2">
        {live && broker ? (
          <LiveChart broker={broker} digits={digits} />
        ) : (
          <HistoryChart
            baseline={baseline}
            change={change}
            digits={digits}
            hist={hist}
            range={range}
          />
        )}
        <button
          aria-label="Abrir gráfico de velas"
          className="absolute right-4 bottom-8 flex size-11 items-center justify-center rounded-full border bg-background shadow-sm"
          onClick={() => onOpenChart(item.symbol)}
          type="button"
        >
          <Icon className="size-5" name="IconTradingViewCandles" />
        </button>
      </div>
      <div className="no-scrollbar flex gap-1 overflow-x-auto px-3 py-2">
        {broker ? (
          <button
            aria-pressed={live}
            className={cn(
              "flex shrink-0 items-center gap-1.5 rounded-lg px-3 py-1.5 font-medium text-sm",
              live ? "bg-muted" : "text-muted-foreground"
            )}
            onClick={() => setLive(true)}
            type="button"
          >
            <span
              className={cn(
                "size-1.5 rounded-full bg-emerald-500",
                live && "animate-pulse"
              )}
            />
            Ao vivo
          </button>
        ) : null}
        {RANGES.map((r) => (
          <button
            className={cn(
              "shrink-0 rounded-lg px-3 py-1.5 font-medium text-sm",
              r === range && !live ? "bg-muted" : "text-muted-foreground"
            )}
            key={r}
            onClick={() => {
              setLive(false);
              setRange(r);
            }}
            type="button"
          >
            {RANGE_LABEL[r]}
          </button>
        ))}
      </div>
      <div className="px-4 py-2">
        <Button
          className="w-full"
          onClick={() => onOpenChart(item.symbol)}
          size="lg"
        >
          Abrir gráfico
        </Button>
      </div>
      <TabBar
        onPick={(t) => {
          setTab(t);
          setSeen((v) => ({ ...v, [t]: true }));
        }}
        tab={tab}
      />
      <div
        className={cn(
          "flex flex-col gap-6 px-4 py-4",
          tab !== "overview" && "hidden"
        )}
      >
        <KeyData day={day.data} digits={digits} />
        <Deferred minHeight={560}>
          <SymbolCompare label={item.label} symbol={item.symbol} />
        </Deferred>
        <SymbolFundamentals
          digits={digits}
          focus={focus}
          symbol={item.symbol}
        />
        <div className="scroll-mt-16" id="ov-technicals" />
        <Deferred minHeight={360}>
          <section>
            <h3 className="mb-2 font-semibold text-lg">Técnicos</h3>
            {tech ? (
              <TechnicalsGauge data={tech} digits={digits} />
            ) : (
              <p className="text-muted-foreground text-sm">
                {year.loading
                  ? "Calculando…"
                  : "Histórico insuficiente para os técnicos."}
              </p>
            )}
          </section>
        </Deferred>
        <SymbolStats digits={digits} points={year.data?.points} price={price} />
        <section className="text-sm">
          <h3 className="mb-2 font-semibold text-lg">Sobre</h3>
          <p className="text-muted-foreground">
            {meta?.name || item.name} · {item.symbol}
            {meta?.type ? ` · ${meta.type}` : ""}
            {meta?.exchange ? ` · ${meta.exchange}` : ""}. Dados do Yahoo
            Finance, com atraso conforme a bolsa.
          </p>
        </section>
      </div>
      <ExtraTabs
        item={item}
        name={meta?.name || item.name}
        price={price}
        seen={seen}
        tab={tab}
      />
    </>
  );
}

export function SymbolOverview({
  item,
  quote,
  onClose,
  onOpenChart,
  focus = null,
}: {
  item: WatchItem | null;
  quote: Quote | undefined;
  onClose: () => void;
  onOpenChart: (symbol: string) => void;
  /** Part to open directly (financials sheet, estimates, technicals). */
  focus?: OverviewFocus;
}) {
  return (
    <Sheet onOpenChange={(o) => (o ? null : onClose())} open={Boolean(item)}>
      <SheetContent
        className="gap-0 overflow-y-auto rounded-t-3xl bg-popover p-0 pb-[env(safe-area-inset-bottom)] data-[side=bottom]:h-[92dvh] md:mx-auto md:max-w-xl"
        side="bottom"
      >
        {item ? (
          <div className="mt5">
            <Body
              focus={focus}
              item={item}
              key={item.symbol}
              onOpenChart={onOpenChart}
              quote={quote}
            />
          </div>
        ) : null}
      </SheetContent>
    </Sheet>
  );
}
