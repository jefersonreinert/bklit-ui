"use client";

import { Area, AreaChart, LinearGradient } from "@bklitui/ui/charts";
import { curveCardinal } from "@visx/curve";
import {
  memo,
  type ReactNode,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from "react";
import { Hero, Row } from "@/components/pages/browser/news-page";
import { UnlockCard } from "@/components/pages/browser/unlock-card";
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
import { RESTAURANT_NAME } from "@/lib/data";
import { usePreferences } from "@/lib/preferences";
import { cn } from "@/lib/utils";
import {
  type FooterColumn,
  WordmarkFooter,
} from "@/components/ui/wordmark-footer";
import { LogOut } from "lucide-react";
import { logoutCharts } from "./charts-login";
import { ExploreMarkets } from "./explore-markets";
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

/** News refresh in Explorar: every minute while the tab is visible. */
const NEWS_LIVE_MS = 60_000;

/** "agora" / "há 3 min", re-rendered every 30 s. */
function useClock(ms = 30_000) {
  const [, setNow] = useState(0);
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), ms);
    return () => clearInterval(t);
  }, [ms]);
}

/**
 * The Notícias page inside Explorar: big story with image, side list,
 * source chips, refreshed live.
 */
function TopStories() {
  const feeds = useNewsFeeds();
  const { items, error, loading, reload, updatedAt } = useNews(
    feeds,
    NEWS_LIVE_MS
  );
  const [source, setSource] = useState<string | null>(null);
  const [expanded, setExpanded] = useState(false);
  // marks stories that arrived after the first load
  const seen = useRef<Set<string> | null>(null);
  const fresh = useMemo(() => {
    const now = new Set((items ?? []).map((i) => i.link));
    if (!items) {
      return new Set<string>();
    }
    if (!seen.current) {
      seen.current = now;
      return new Set<string>();
    }
    const added = new Set([...now].filter((l) => !seen.current?.has(l)));
    for (const l of now) {
      seen.current.add(l);
    }
    return added;
  }, [items]);
  useClock();

  const sources = [...new Set((items ?? []).map((i) => i.source))].slice(0, 10);
  const list = (items ?? []).filter((i) => !source || i.source === source);
  const hero = list.find((i) => i.image) ?? list[0];
  const others = list.filter((i) => i !== hero);
  const side = others.slice(0, 5);
  const grid = others.slice(5, expanded ? 29 : 11);

  return (
    <section className="flex flex-col gap-3 px-4 pt-6" id="explorar-noticias">
      <div className="flex items-center gap-3">
        <a
          className="flex items-center gap-1 font-bold text-2xl"
          href={`${BASE}/noticias/`}
        >
          Principais notícias
          <Icon className="size-5" name="IconChevronRightSmall" />
        </a>
        {error === "locked" ? null : (
          <span
            className="flex items-center gap-1.5 text-muted-foreground text-xs"
            title="Atualiza sozinho a cada minuto"
          >
            <span className="relative flex size-2">
              <span className="absolute inset-0 animate-ping rounded-full bg-emerald-500/60" />
              <span className="relative size-2 rounded-full bg-emerald-500" />
            </span>
            Ao vivo
            {updatedAt ? ` · ${timeAgo(updatedAt)}` : ""}
          </span>
        )}
        <button
          aria-label="Atualizar notícias"
          className="ml-auto flex size-8 items-center justify-center rounded-full text-muted-foreground hover:bg-muted"
          onClick={reload}
          type="button"
        >
          {loading ? (
            <Spinner />
          ) : (
            <Icon className="size-4" name="IconArrowsRepeat" />
          )}
        </button>
      </div>

      {error === "locked" ? (
        <div className="rounded-3xl border bg-card">
          <UnlockCard onDone={reload} />
        </div>
      ) : (
        <>
          {sources.length > 1 ? (
            <div className="no-scrollbar flex gap-1.5 overflow-x-auto">
              <button
                className={cn(
                  "shrink-0 rounded-full px-3 py-1.5 text-sm",
                  source ? "bg-muted" : "bg-foreground text-background"
                )}
                onClick={() => setSource(null)}
                type="button"
              >
                Tudo
              </button>
              {sources.map((s) => (
                <button
                  className={cn(
                    "shrink-0 rounded-full px-3 py-1.5 text-sm",
                    source === s ? "bg-foreground text-background" : "bg-muted"
                  )}
                  key={s}
                  onClick={() => setSource(s)}
                  type="button"
                >
                  {s}
                </button>
              ))}
            </div>
          ) : null}

          {items === null ? (
            <div className="flex justify-center py-12">
              <Spinner />
            </div>
          ) : null}
          {items && list.length === 0 ? (
            <p className="py-10 text-center text-muted-foreground text-sm">
              {error ?? "Nenhuma notícia agora."}
            </p>
          ) : null}

          {hero ? (
            <div className="grid gap-4 lg:grid-cols-[3fr_2fr]">
              <FreshMark on={fresh.has(hero.link)}>
                <Hero hideEmptyImage imageClassName="max-h-72" item={hero} />
              </FreshMark>
              <div className="flex flex-col gap-1">
                {side.map((i) => (
                  <FreshMark key={i.link} on={fresh.has(i.link)}>
                    <Row item={i} />
                  </FreshMark>
                ))}
              </div>
            </div>
          ) : null}
          {grid.length ? (
            <div className="grid gap-1 sm:grid-cols-2 lg:grid-cols-3">
              {grid.map((i) => (
                <FreshMark key={i.link} on={fresh.has(i.link)}>
                  <Row item={i} />
                </FreshMark>
              ))}
            </div>
          ) : null}
          {others.length > 11 ? (
            <div className="flex justify-center gap-2">
              <button
                className="rounded-full border px-4 py-1.5 text-sm hover:bg-muted"
                onClick={() => setExpanded((e) => !e)}
                type="button"
              >
                {expanded ? "Mostrar menos" : "Mostrar mais"}
              </button>
              <a
                className="rounded-full px-4 py-1.5 text-muted-foreground text-sm hover:bg-muted"
                href={`${BASE}/noticias/`}
              >
                Todas as notícias
              </a>
            </div>
          ) : null}
        </>
      )}
    </section>
  );
}

/** A small "Nova" tag on stories that arrived since the section opened. */
function FreshMark({ on, children }: { on: boolean; children: ReactNode }) {
  return (
    <div className="relative">
      {children}
      {on ? (
        <span className="pointer-events-none absolute top-2 right-2 rounded-full bg-foreground px-2 py-0.5 font-medium text-[10px] text-background">
          Nova
        </span>
      ) : null}
    </div>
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
  // the app's name from Configurações, like the sidebar
  const { appName } = usePreferences();
  const footerName = appName?.trim() || RESTAURANT_NAME;
  return (
    <div className="min-h-0 flex-1 overflow-y-auto">
      <div className="flex items-center justify-between px-4 pt-4">
        <h2 className="font-bold text-4xl tracking-tight">Explorar</h2>
        <div className="flex items-center gap-1">
          <button
            aria-label="Buscar ativo"
            className="flex size-10 items-center justify-center rounded-full hover:bg-muted"
            onClick={onSearch}
            type="button"
          >
            <Icon className="size-6" name="IconMagnifyingGlass" />
          </button>
          <button
            className="flex h-9 items-center gap-1.5 rounded-full border px-3.5 font-medium text-[13px] transition-colors hover:bg-muted"
            onClick={logoutCharts}
            title="Sair dos gráficos"
            type="button"
          >
            <LogOut aria-hidden="true" className="size-4" strokeWidth={1.75} />
            Sair
          </button>
        </div>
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
      <ExploreMarkets onPick={onPick} />
      <WordmarkFooter
        className="mt-10 border-t bg-transparent"
        columns={FOOTER_COLUMNS}
        description="Mercados, gráficos e o calendário econômico num só lugar: índices, ações, futuros, moedas e títulos ao longo do dia."
        name={footerName}
        navLabel="Rodapé do Explorar"
        status="Cotações atualizadas a cada minuto"
        year={new Date().getFullYear()}
      />
    </div>
  );
}

const FOOTER_BASE = process.env.NEXT_PUBLIC_BASE_PATH ?? "";

/** Footer links: this page's sections, then the app's market pages. */
const FOOTER_COLUMNS: FooterColumn[] = [
  {
    title: "Mercados",
    links: [
      { label: "Índices mundiais", href: "#mercados-indices" },
      { label: "Destaques do dia", href: "#mercados-destaques" },
      { label: "Futuros e commodities", href: "#mercados-futuros" },
      { label: "Forex e moedas", href: "#mercados-forex" },
      { label: "Títulos dos EUA", href: "#mercados-titulos" },
    ],
  },
  {
    title: "Calendário",
    links: [
      { label: "Próximos eventos", href: "#mercados-calendario" },
      { label: "Mapa de impacto", href: "#mercados-mapa" },
      { label: "Calendário completo", href: `${FOOTER_BASE}/calendario/` },
      { label: "Notícias", href: `${FOOTER_BASE}/noticias/` },
    ],
  },
  {
    title: "Ferramentas",
    links: [
      { label: "Gráficos", href: `${FOOTER_BASE}/graficos/` },
      { label: "MetaTrader", href: `${FOOTER_BASE}/metatrader/` },
      { label: "Configurações", href: `${FOOTER_BASE}/configuracoes/` },
    ],
  },
];
