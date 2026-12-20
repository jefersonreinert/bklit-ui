"use client";

import { type ReactNode, useMemo, useState } from "react";
import { Spinner } from "@/components/ui/spinner";
import { Icon } from "@/lib/icons";
import { addDays, type EconEvent, useCalendar } from "@/lib/markets/calendar";
import { autoDigits, formatPx, type Quote, useQuotes } from "@/lib/markets/trading";
import { type MoversKind, useMovers } from "@/lib/markets/use-overview";
import { cn } from "@/lib/utils";
import { EconMap } from "./explore-econ-map";
import { RegionIcon, SymbolIcon } from "./symbol-icon";
import { changeClass, pct } from "./trading-watchlist";

/**
 * Explore → Mercados, below the cards and the news: a market overview in
 * the shape of TradingView's Markets page — world indices, US movers,
 * futures by sector, forex, the US yield curve and the day's economic
 * events — on the app's own data (Yahoo quotes and screeners, the
 * economic calendar). Every row opens the asset's overview.
 */

const BASE = process.env.NEXT_PUBLIC_BASE_PATH ?? "";

interface Item {
  symbol: string;
  label: string;
  name: string;
}

/** First five: Europe; then Asia and Brazil. */
const WORLD_INDICES: Item[] = [
  { symbol: "^FTSE", label: "UKX", name: "FTSE 100" },
  { symbol: "^GDAXI", label: "DAX", name: "DAX" },
  { symbol: "^FCHI", label: "CAC40", name: "CAC 40" },
  { symbol: "FTSEMIB.MI", label: "FTSEMIB", name: "FTSE MIB" },
  { symbol: "^IBEX", label: "IBEX35", name: "IBEX 35" },
  { symbol: "^N225", label: "NI225", name: "Nikkei 225" },
  { symbol: "000001.SS", label: "SHCOMP", name: "SSE Composite" },
  { symbol: "^HSI", label: "HSI", name: "Hang Seng" },
  { symbol: "^NSEI", label: "NIFTY", name: "Nifty 50" },
  { symbol: "^BVSP", label: "IBOV", name: "Ibovespa" },
];

const FUTURES: { title: string; items: Item[] }[] = [
  {
    title: "Energia",
    items: [
      { symbol: "CL=F", label: "CL1!", name: "Petróleo WTI" },
      { symbol: "BZ=F", label: "BRN1!", name: "Petróleo Brent" },
      { symbol: "NG=F", label: "NG1!", name: "Gás natural" },
      { symbol: "RB=F", label: "RB1!", name: "Gasolina" },
      { symbol: "HO=F", label: "HO1!", name: "Óleo de aquecimento" },
    ],
  },
  {
    title: "Metais",
    items: [
      { symbol: "GC=F", label: "GC1!", name: "Ouro" },
      { symbol: "SI=F", label: "SI1!", name: "Prata" },
      { symbol: "HG=F", label: "HG1!", name: "Cobre" },
      { symbol: "PL=F", label: "PL1!", name: "Platina" },
      { symbol: "PA=F", label: "PA1!", name: "Paládio" },
    ],
  },
  {
    title: "Agrícolas",
    items: [
      { symbol: "ZC=F", label: "ZC1!", name: "Milho" },
      { symbol: "ZS=F", label: "ZS1!", name: "Soja" },
      { symbol: "ZW=F", label: "ZW1!", name: "Trigo" },
      { symbol: "KC=F", label: "KC1!", name: "Café" },
      { symbol: "SB=F", label: "SB1!", name: "Açúcar" },
    ],
  },
  {
    title: "Índices futuros",
    items: [
      { symbol: "ES=F", label: "ES1!", name: "S&P 500 E-mini" },
      { symbol: "NQ=F", label: "NQ1!", name: "Nasdaq 100 E-mini" },
      { symbol: "YM=F", label: "YM1!", name: "Dow E-mini" },
      { symbol: "RTY=F", label: "RTY1!", name: "Russell 2000 E-mini" },
    ],
  },
];

const FOREX: { title: string; items: Item[] }[] = [
  {
    title: "Principais pares",
    items: [
      { symbol: "EURUSD=X", label: "EURUSD", name: "Euro / Dólar" },
      { symbol: "USDJPY=X", label: "USDJPY", name: "Dólar / Iene" },
      { symbol: "GBPUSD=X", label: "GBPUSD", name: "Libra / Dólar" },
      { symbol: "AUDUSD=X", label: "AUDUSD", name: "Dólar australiano / Dólar" },
      { symbol: "USDCAD=X", label: "USDCAD", name: "Dólar / Dólar canadense" },
      { symbol: "USDCHF=X", label: "USDCHF", name: "Dólar / Franco suíço" },
    ],
  },
  {
    title: "Real brasileiro",
    items: [
      { symbol: "USDBRL=X", label: "USDBRL", name: "Dólar / Real" },
      { symbol: "EURBRL=X", label: "EURBRL", name: "Euro / Real" },
      { symbol: "GBPBRL=X", label: "GBPBRL", name: "Libra / Real" },
      { symbol: "CHFBRL=X", label: "CHFBRL", name: "Franco suíço / Real" },
      { symbol: "CNYBRL=X", label: "CNYBRL", name: "Yuan / Real" },
      { symbol: "DX-Y.NYB", label: "DXY", name: "Índice do dólar" },
    ],
  },
];

/** US Treasury yields Yahoo has (price = yield in %). */
const CURVE: Item[] = [
  { symbol: "^IRX", label: "3M", name: "Título 3 meses" },
  { symbol: "^FVX", label: "5A", name: "Título 5 anos" },
  { symbol: "^TNX", label: "10A", name: "Título 10 anos" },
  { symbol: "^TYX", label: "30A", name: "Título 30 anos" },
];

const ALL_SYMBOLS = [
  ...WORLD_INDICES,
  ...FUTURES.flatMap((f) => f.items),
  ...FOREX.flatMap((f) => f.items),
  ...CURVE,
].map((i) => i.symbol);

/* ── Layout pieces ─────────────────────────────────────────────────── */

function Section({
  id,
  title,
  note,
  children,
}: {
  /** Anchor the footer links to (#mercados-…). */
  id?: string;
  title: string;
  note?: string;
  children: ReactNode;
}) {
  return (
    <section className="flex scroll-mt-4 flex-col gap-3 px-4 pt-8" id={id}>
      <div className="flex items-baseline justify-between gap-3 border-b pb-2">
        <h3 className="font-bold text-2xl tracking-tight">{title}</h3>
        {note ? (
          <span className="text-muted-foreground text-xs">{note}</span>
        ) : null}
      </div>
      {children}
    </section>
  );
}

function Block({
  title,
  aside,
  children,
}: {
  title: string;
  aside?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="flex min-w-0 flex-col">
      <div className="flex items-center justify-between gap-2 pb-1">
        <h4 className="font-semibold text-[15px]">{title}</h4>
        {aside}
      </div>
      {children}
    </div>
  );
}

function Grid({ children }: { children: ReactNode }) {
  return (
    <div className="grid gap-x-8 gap-y-6 md:grid-cols-2 xl:grid-cols-3">
      {children}
    </div>
  );
}

/** One asset: logo, ticker and name, then the price and day change. */
function QuoteRow({
  item,
  quote,
  onPick,
  suffix = "",
}: {
  item: Item;
  quote: Quote | undefined;
  onPick: (symbol: string) => void;
  suffix?: string;
}) {
  const digits =
    quote && !suffix ? autoDigits(item.symbol, quote.price, quote.digits) : 2;
  return (
    <button
      className="-mx-2 flex items-center gap-3 rounded-lg px-2 py-2 text-left transition-colors hover:bg-muted/60"
      onClick={() => onPick(item.symbol)}
      title={`${item.name} · abrir visão geral`}
      type="button"
    >
      <SymbolIcon className="size-7 shrink-0" label={item.label} symbol={item.symbol} />
      <span className="min-w-0 flex-1">
        <span className="block truncate font-semibold text-[14px]">
          {item.label}
        </span>
        <span className="block truncate text-muted-foreground text-xs">
          {item.name}
        </span>
      </span>
      <span className="shrink-0 text-right tabular-nums">
        <span className="block text-[14px]">
          {quote ? `${formatPx(quote.price, digits)}${suffix}` : "—"}
        </span>
        <span className={cn("block text-xs", changeClass(quote?.changePct))}>
          {quote ? pct(quote.changePct) : ""}
        </span>
      </span>
    </button>
  );
}

function QuoteList({
  items,
  quotes,
  onPick,
  suffix,
}: {
  items: Item[];
  quotes: Record<string, Quote>;
  onPick: (symbol: string) => void;
  suffix?: string;
}) {
  return (
    <div className="flex flex-col">
      {items.map((i) => (
        <QuoteRow
          item={i}
          key={i.symbol}
          onPick={onPick}
          quote={quotes[i.symbol]}
          suffix={suffix}
        />
      ))}
    </div>
  );
}

/* ── US movers (Yahoo screeners) ───────────────────────────────────── */

const MOVER_TABS: { id: MoversKind; label: string }[] = [
  { id: "gainers", label: "Maiores altas" },
  { id: "losers", label: "Maiores baixas" },
  { id: "active", label: "Mais negociadas" },
];

const compact = new Intl.NumberFormat("pt-BR", {
  notation: "compact",
  maximumFractionDigits: 1,
});

function Movers({ onPick }: { onPick: (symbol: string) => void }) {
  const [kind, setKind] = useState<MoversKind>("gainers");
  const { movers, loading, error } = useMovers(kind);
  return (
    <div className="flex flex-col gap-2">
      <div className="no-scrollbar flex gap-1.5 overflow-x-auto">
        {MOVER_TABS.map((t) => (
          <button
            aria-pressed={t.id === kind}
            className={cn(
              "shrink-0 rounded-full px-3.5 py-1.5 font-medium text-[13px] transition-colors",
              t.id === kind
                ? "bg-foreground text-background"
                : "bg-muted/60 hover:bg-muted"
            )}
            key={t.id}
            onClick={() => setKind(t.id)}
            type="button"
          >
            {t.label}
          </button>
        ))}
      </div>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[520px] text-[13px] tabular-nums">
          <thead>
            <tr className="border-b text-left text-muted-foreground text-xs">
              <th className="py-2 font-normal">Símbolo</th>
              <th className="py-2 text-right font-normal">Preço</th>
              <th className="py-2 text-right font-normal">Var%</th>
              <th className="py-2 text-right font-normal">Volume</th>
              <th className="py-2 text-right font-normal">Valor de mercado</th>
            </tr>
          </thead>
          <tbody>
            {(movers ?? []).map((m) => (
              <tr
                className="cursor-pointer border-b border-border/50 outline-none transition-colors hover:bg-muted/50 focus-visible:bg-muted/60"
                key={m.symbol}
                onClick={() => onPick(m.symbol)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    onPick(m.symbol);
                  }
                }}
                tabIndex={0}
                title={`${m.name} · abrir visão geral`}
              >
                <td className="py-2 pr-3">
                  <span className="flex min-w-0 items-center gap-2.5">
                    <SymbolIcon className="size-6 shrink-0" label={m.symbol} symbol={m.symbol} />
                    <span className="min-w-0">
                      <span className="block font-semibold">{m.symbol}</span>
                      <span className="block max-w-56 truncate text-muted-foreground text-xs">
                        {m.name}
                      </span>
                    </span>
                  </span>
                </td>
                <td className="py-2 text-right">
                  {formatPx(m.price, 2)}{" "}
                  <span className="text-muted-foreground text-xs">{m.currency}</span>
                </td>
                <td className={cn("py-2 text-right", changeClass(m.changePct))}>
                  {pct(m.changePct)}
                </td>
                <td className="py-2 text-right">
                  {m.volume == null ? "—" : compact.format(m.volume)}
                </td>
                <td className="py-2 text-right">
                  {m.marketCap == null ? "—" : compact.format(m.marketCap)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {loading && !movers ? (
          <div className="flex justify-center py-6">
            <Spinner />
          </div>
        ) : null}
        {error && !movers ? (
          <p className="py-6 text-center text-muted-foreground text-sm">
            Lista indisponível agora ({error})
          </p>
        ) : null}
      </div>
    </div>
  );
}

/* ── US yield curve ────────────────────────────────────────────────── */

function YieldCurve({ quotes }: { quotes: Record<string, Quote> }) {
  const points = CURVE.map((c) => ({ ...c, y: quotes[c.symbol]?.price }));
  const known = points.filter((p): p is typeof p & { y: number } =>
    Number.isFinite(p.y)
  );
  if (known.length < 2) {
    return (
      <div className="flex h-40 items-center justify-center text-muted-foreground text-sm">
        Carregando a curva…
      </div>
    );
  }
  const W = 320;
  const H = 140;
  const PAD = 24;
  const lo = Math.min(...known.map((p) => p.y));
  const hi = Math.max(...known.map((p) => p.y));
  const span = hi - lo || 1;
  const x = (i: number) => PAD + (i * (W - PAD * 2)) / (CURVE.length - 1);
  const y = (v: number) => PAD + (1 - (v - lo) / span) * (H - PAD * 2);
  const path = points
    .map((p, i) => (p.y === undefined ? null : `${x(i)},${y(p.y)}`))
    .filter(Boolean)
    .join(" ");
  return (
    <svg
      aria-label="Curva de juros dos EUA"
      className="h-40 w-full text-foreground"
      role="img"
      viewBox={`0 0 ${W} ${H}`}
    >
      <polyline
        fill="none"
        points={path}
        stroke="currentColor"
        strokeLinejoin="round"
        strokeWidth="1.75"
      />
      {points.map((p, i) =>
        p.y === undefined ? null : (
          <g key={p.symbol}>
            <circle cx={x(i)} cy={y(p.y)} fill="currentColor" r="3" />
            <text
              className="fill-muted-foreground text-[10px]"
              textAnchor="middle"
              x={x(i)}
              y={H - 4}
            >
              {p.label}
            </text>
            <text
              className="fill-foreground font-semibold text-[10px]"
              textAnchor="middle"
              x={x(i)}
              y={y(p.y) - 8}
            >
              {p.y.toFixed(2)}%
            </text>
          </g>
        )
      )}
    </svg>
  );
}

/* ── Economic events of today and tomorrow ─────────────────────────── */

const IMPACT_DOTS: Record<string, number> = { high: 3, medium: 2, low: 1 };

function EventRow({ e }: { e: EconEvent }) {
  const when = new Date(e.time);
  const dots = IMPACT_DOTS[e.impact] ?? 0;
  return (
    <a
      className="-mx-2 flex items-center gap-3 rounded-lg px-2 py-2 transition-colors hover:bg-muted/60"
      href={e.url}
      rel="noreferrer"
      target="_blank"
    >
      <span className="w-12 shrink-0 text-muted-foreground text-xs tabular-nums">
        {e.allDay
          ? "Dia"
          : when.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })}
      </span>
      <RegionIcon className="size-5" currency={e.currency} />
      <span className="w-9 shrink-0 font-medium text-muted-foreground text-xs">
        {e.currency}
      </span>
      <span className="min-w-0 flex-1 truncate text-[13px]">{e.title}</span>
      <span
        aria-label={`Impacto ${e.impact}`}
        className="flex shrink-0 gap-0.5"
        title={`Impacto: ${{ high: "alto", medium: "médio", low: "baixo" }[e.impact as "high"] ?? e.impact}`}
      >
        {[1, 2, 3].map((n) => (
          <span
            className={cn(
              "size-1.5 rounded-full",
              n <= dots ? "bg-foreground" : "bg-foreground/15"
            )}
            key={n}
          />
        ))}
      </span>
      <span className="hidden w-28 shrink-0 text-right text-muted-foreground text-xs tabular-nums sm:block">
        {e.actual ?? e.forecast ?? e.previous ?? ""}
      </span>
    </a>
  );
}

function Events() {
  const range = useMemo(() => {
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    return { from: today, to: addDays(today, 1) };
  }, []);
  const { events, loading } = useCalendar(range.from, range.to);
  const next = useMemo(() => {
    const now = Date.now() - 60 * 60_000;
    return (events ?? [])
      .filter((e) => e.impact !== "low" && e.impact !== "holiday")
      .filter((e) => new Date(e.time).getTime() >= now)
      .sort((a, b) => a.time.localeCompare(b.time))
      .slice(0, 10);
  }, [events]);
  if (loading && !events) {
    return (
      <div className="flex justify-center py-6">
        <Spinner />
      </div>
    );
  }
  if (next.length === 0) {
    return (
      <p className="py-4 text-muted-foreground text-sm">
        Nenhum evento importante nas próximas horas.
      </p>
    );
  }
  return (
    <div className="flex flex-col">
      {next.map((e) => (
        <EventRow e={e} key={e.id} />
      ))}
    </div>
  );
}

/* ── The section ───────────────────────────────────────────────────── */

export function ExploreMarkets({ onPick }: { onPick: (symbol: string) => void }) {
  const { quotes } = useQuotes(ALL_SYMBOLS, 60_000);
  return (
    <div className="flex flex-col pb-6">
      <h2 className="px-4 pt-10 font-bold text-3xl tracking-tight">Mercados</h2>

      <Section id="mercados-indices" note="Yahoo · atrasado" title="Índices mundiais">
        <Grid>
          <Block title="Europa">
            <QuoteList
              items={WORLD_INDICES.slice(0, 5)}
              onPick={onPick}
              quotes={quotes}
            />
          </Block>
          <Block title="Ásia e Brasil">
            <QuoteList
              items={WORLD_INDICES.slice(5)}
              onPick={onPick}
              quotes={quotes}
            />
          </Block>
        </Grid>
      </Section>

      <Section id="mercados-destaques" note="Ações dos EUA · hoje" title="Destaques do dia">
        <Movers onPick={onPick} />
      </Section>

      <Section id="mercados-futuros" title="Futuros e commodities">
        <Grid>
          {FUTURES.map((f) => (
            <Block key={f.title} title={f.title}>
              <QuoteList items={f.items} onPick={onPick} quotes={quotes} />
            </Block>
          ))}
        </Grid>
      </Section>

      <Section id="mercados-forex" title="Forex e moedas">
        <Grid>
          {FOREX.map((f) => (
            <Block key={f.title} title={f.title}>
              <QuoteList items={f.items} onPick={onPick} quotes={quotes} />
            </Block>
          ))}
        </Grid>
      </Section>

      <Section id="mercados-titulos" note="Rendimento em %" title="Títulos públicos dos EUA">
        <Grid>
          <Block title="Curva de juros">
            <YieldCurve quotes={quotes} />
          </Block>
          <Block title="Rendimentos">
            <QuoteList items={CURVE} onPick={onPick} quotes={quotes} suffix="%" />
          </Block>
        </Grid>
      </Section>

      <Section id="mercados-calendario" title="Calendário econômico">
        <Block
          aside={
            <a
              className="flex items-center gap-0.5 text-muted-foreground text-xs hover:text-foreground"
              href={`${BASE}/calendario/`}
            >
              Ver calendário
              <Icon className="size-4" name="IconChevronRightSmall" />
            </a>
          }
          title="Próximos eventos de impacto"
        >
          <Events />
        </Block>
        <EconMap />
      </Section>
    </div>
  );
}
