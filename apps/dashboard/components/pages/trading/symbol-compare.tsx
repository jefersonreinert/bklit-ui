"use client";

import {
  ChartTooltip,
  Grid,
  Line,
  LineChart,
  RadarArea,
  RadarAxis,
  RadarChart,
  type RadarData,
  RadarGrid,
  RadarLabels,
  type RadarMetric,
  XAxis,
  YAxis,
} from "@bklitui/ui/charts";
import { type ReactNode, useEffect, useMemo, useState } from "react";
import { Icon } from "@/lib/icons";
import {
  alignSeries,
  type CompareRow,
  compareStats,
  correlationMatrix,
  radarScores,
  type Series,
  type SeriesStats,
} from "@/lib/markets/compare";
import type { RangeId } from "@/lib/markets/history";
import { useSymbolSearch } from "@/lib/markets/trading";
import { useHistory } from "@/lib/markets/use-overview";
import { cn } from "@/lib/utils";
import { Card } from "./fundamentals-ui";

/**
 * "Comparar" card of the symbol overview: the asset against up to four
 * others (indices, gold, crypto, any symbol from search) — relative
 * performance lines in %, return bars, a radar profile, a risk table and a
 * correlation map. Main asset in the dashboard colour, the others in the
 * theme's art palette.
 */

const MAX_OTHERS = 4;
const CARET = /^\^/;
const STORE = "cb:compare";
const MAIN_COLOR = "var(--kpi-1)";
const COLORS = ["var(--art-1)", "var(--art-2)", "var(--art-3)", "var(--art-4)"];

const SUGGESTIONS: { symbol: string; label: string }[] = [
  { symbol: "^GSPC", label: "S&P 500" },
  { symbol: "^IXIC", label: "Nasdaq" },
  { symbol: "^BVSP", label: "Ibovespa" },
  { symbol: "GC=F", label: "Ouro" },
  { symbol: "BTC-USD", label: "Bitcoin" },
  { symbol: "CL=F", label: "Petróleo" },
  { symbol: "EURUSD=X", label: "EUR/USD" },
];

const RANGES: [RangeId, string][] = [
  ["1M", "1M"],
  ["3M", "3M"],
  ["YTD", "No ano"],
  ["1Y", "1A"],
  ["5Y", "5A"],
];

interface Pick {
  symbol: string;
  label: string;
}

function readPicks(): Pick[] {
  try {
    const raw = localStorage.getItem(STORE);
    const list = raw ? (JSON.parse(raw) as Pick[]) : null;
    return Array.isArray(list) ? list.slice(0, MAX_OTHERS) : [];
  } catch {
    return [];
  }
}

/** Assets to compare with, kept across symbols and visits. */
function usePicks(main: string) {
  const [picks, setPicks] = useState<Pick[]>(() =>
    typeof window === "undefined" ? [] : readPicks()
  );
  useEffect(() => {
    try {
      localStorage.setItem(STORE, JSON.stringify(picks));
    } catch {
      // storage full: keep in memory
    }
  }, [picks]);
  const shown = useMemo(
    () => picks.filter((p) => p.symbol !== main).slice(0, MAX_OTHERS),
    [picks, main]
  );
  const add = (p: Pick) =>
    setPicks((list) =>
      list.some((x) => x.symbol === p.symbol)
        ? list
        : [...list.filter((x) => x.symbol !== main), p].slice(-MAX_OTHERS)
    );
  const remove = (symbol: string) =>
    setPicks((list) => list.filter((x) => x.symbol !== symbol));
  return { shown, add, remove };
}

const signed = (n: number, d = 1) =>
  `${n >= 0 ? "+" : ""}${n.toLocaleString("pt-BR", {
    maximumFractionDigits: d,
    minimumFractionDigits: d,
  })}%`;

/* ── Picker ────────────────────────────────────────────────────────── */

function Picker({
  main,
  shown,
  onAdd,
}: {
  main: string;
  shown: Pick[];
  onAdd: (p: Pick) => void;
}) {
  const [q, setQ] = useState("");
  const { results, loading } = useSymbolSearch(q);
  const taken = new Set([main, ...shown.map((s) => s.symbol)]);
  const full = shown.length >= MAX_OTHERS;
  const add = (p: Pick) => {
    onAdd(p);
    setQ("");
  };
  return (
    <div className="flex flex-col gap-2">
      <div className="no-scrollbar -mx-1 flex gap-1.5 overflow-x-auto px-1">
        {SUGGESTIONS.filter((s) => !taken.has(s.symbol)).map((s) => (
          <button
            className="shrink-0 rounded-full border px-3 py-1 text-sm disabled:opacity-40"
            disabled={full}
            key={s.symbol}
            onClick={() => add(s)}
            type="button"
          >
            + {s.label}
          </button>
        ))}
      </div>
      <div className="relative">
        <Icon
          className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground"
          name="IconSearchMenu"
        />
        <input
          aria-label="Buscar ativo para comparar"
          className="h-9 w-full rounded-xl bg-muted pr-3 pl-9 text-sm outline-none placeholder:text-muted-foreground disabled:opacity-50"
          disabled={full}
          onChange={(e) => setQ(e.target.value)}
          placeholder={
            full
              ? "Máximo de 4 ativos"
              : "Buscar outro ativo (ex.: AAPL, PETR4)"
          }
          value={q}
        />
        {q.trim() ? (
          <ul className="absolute inset-x-0 top-10 z-20 max-h-64 overflow-y-auto rounded-xl border bg-popover p-1 shadow-lg">
            {loading && results.length === 0 ? (
              <li className="px-3 py-2 text-muted-foreground text-sm">
                Buscando…
              </li>
            ) : null}
            {results
              .filter((r) => !taken.has(r.symbol))
              .slice(0, 8)
              .map((r) => (
                <li key={r.symbol}>
                  <button
                    className="flex w-full items-baseline justify-between gap-2 rounded-lg px-3 py-2 text-left text-sm hover:bg-muted"
                    onClick={() =>
                      add({
                        symbol: r.symbol,
                        label: r.symbol.replace(CARET, ""),
                      })
                    }
                    type="button"
                  >
                    <span className="truncate">
                      <span className="font-medium">{r.symbol}</span>{" "}
                      <span className="text-muted-foreground">{r.name}</span>
                    </span>
                    <span className="shrink-0 text-muted-foreground text-xs">
                      {r.exchange}
                    </span>
                  </button>
                </li>
              ))}
          </ul>
        ) : null}
      </div>
    </div>
  );
}

/* ── Charts ────────────────────────────────────────────────────────── */

function Legend({
  stats,
  colors,
  onRemove,
}: {
  stats: SeriesStats[];
  colors: string[];
  onRemove: (symbol: string) => void;
}) {
  return (
    <div className="flex flex-wrap gap-1.5">
      {stats.map((s, i) => (
        <span
          className="flex items-center gap-1.5 rounded-full bg-muted/70 py-1 pr-1.5 pl-2.5 text-sm"
          key={s.symbol}
        >
          <span
            className="size-2.5 rounded-full"
            style={{ background: colors[i] }}
          />
          <span className="font-medium">{s.label}</span>
          <span
            className={cn(
              "tabular-nums",
              s.change >= 0 ? "text-up" : "text-down"
            )}
          >
            {signed(s.change)}
          </span>
          {i > 0 ? (
            <button
              aria-label={`Remover ${s.label}`}
              className="flex size-5 items-center justify-center rounded-full text-muted-foreground hover:bg-background"
              onClick={() => onRemove(s.symbol)}
              type="button"
            >
              ×
            </button>
          ) : (
            <span className="w-1" />
          )}
        </span>
      ))}
    </div>
  );
}

/** Return of each asset over the range, diverging from zero. */
function ReturnBars({
  stats,
  colors,
}: {
  stats: SeriesStats[];
  colors: string[];
}) {
  const max = Math.max(1, ...stats.map((s) => Math.abs(s.change)));
  return (
    <div className="flex flex-col gap-2">
      {stats.map((s, i) => {
        const w = (Math.abs(s.change) / max) * 50;
        return (
          <div className="flex items-center gap-2 text-sm" key={s.symbol}>
            <span className="w-20 shrink-0 truncate">{s.label}</span>
            <div className="relative h-5 flex-1">
              <span className="absolute inset-y-0 left-1/2 w-px bg-border" />
              <span
                className="absolute inset-y-0.5 rounded-full"
                style={{
                  background: colors[i],
                  width: `${w}%`,
                  ...(s.change >= 0 ? { left: "50%" } : { right: "50%" }),
                }}
              />
            </div>
            <span
              className={cn(
                "w-16 shrink-0 text-right tabular-nums",
                s.change >= 0 ? "text-up" : "text-down"
              )}
            >
              {signed(s.change)}
            </span>
          </div>
        );
      })}
    </div>
  );
}

const METRICS: RadarMetric[] = [
  { key: "retorno", label: "Retorno" },
  { key: "estabilidade", label: "Estabilidade" },
  { key: "resistencia", label: "Resistência" },
  { key: "momento", label: "Momento" },
  { key: "altas", label: "Dias de alta" },
];

function Profile({
  stats,
  colors,
}: {
  stats: SeriesStats[];
  colors: string[];
}) {
  const scores = radarScores(stats);
  const data: RadarData[] = stats.map((s, i) => ({
    label: s.label,
    color: colors[i],
    values: scores[i] ?? {},
  }));
  return (
    <div className="flex flex-col items-center">
      <RadarChart data={data} levels={4} metrics={METRICS} size={280}>
        <RadarGrid showLabels={false} />
        <RadarAxis />
        <RadarLabels />
        {data.map((d, i) => (
          <RadarArea index={i} key={d.label} />
        ))}
      </RadarChart>
      <p className="mt-1 text-center text-muted-foreground text-xs">
        Notas de 20 a 100 entre os ativos comparados. Estabilidade = menor
        volatilidade; resistência = menor queda máxima.
      </p>
    </div>
  );
}

function RiskTable({
  stats,
  colors,
}: {
  stats: SeriesStats[];
  colors: string[];
}) {
  const num = (n: number | null, d = 2) =>
    n == null ? "—" : n.toLocaleString("pt-BR", { maximumFractionDigits: d });
  return (
    <div className="-mx-1 overflow-x-auto">
      <table className="w-full min-w-[440px] text-sm">
        <thead>
          <tr className="text-left text-muted-foreground text-xs">
            <th className="px-1 py-1 font-normal">Ativo</th>
            <th className="px-1 py-1 text-right font-normal">Retorno</th>
            <th className="px-1 py-1 text-right font-normal">Volatilidade</th>
            <th className="px-1 py-1 text-right font-normal">Queda máx.</th>
            <th className="px-1 py-1 text-right font-normal">Correlação</th>
            <th className="px-1 py-1 text-right font-normal">Beta</th>
          </tr>
        </thead>
        <tbody>
          {stats.map((s, i) => (
            <tr className="border-t" key={s.symbol}>
              <td className="px-1 py-2">
                <span className="flex items-center gap-1.5">
                  <span
                    className="size-2 shrink-0 rounded-full"
                    style={{ background: colors[i] }}
                  />
                  <span className="truncate">{s.label}</span>
                </span>
              </td>
              <td
                className={cn(
                  "px-1 py-2 text-right tabular-nums",
                  s.change >= 0 ? "text-up" : "text-down"
                )}
              >
                {signed(s.change)}
              </td>
              <td className="px-1 py-2 text-right tabular-nums">
                {num(s.volatility, 1)}%
              </td>
              <td className="px-1 py-2 text-right text-down tabular-nums">
                {num(s.maxDrawdown, 1)}%
              </td>
              <td className="px-1 py-2 text-right tabular-nums">
                {i === 0 ? "—" : num(s.correlation)}
              </td>
              <td className="px-1 py-2 text-right tabular-nums">
                {i === 0 ? "—" : num(s.beta)}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="mt-1 px-1 text-muted-foreground text-xs">
        Volatilidade anualizada dos retornos diários. Correlação e beta em
        relação a {stats[0]?.label}.
      </p>
    </div>
  );
}

/** Correlation of every pair: darker = moves more together. */
function Heatmap({
  stats,
  matrix,
}: {
  stats: SeriesStats[];
  matrix: (number | null)[][];
}) {
  const n = stats.length;
  return (
    <div>
      <div
        className="grid gap-1 text-center text-xs"
        style={{ gridTemplateColumns: `4.5rem repeat(${n}, minmax(0, 1fr))` }}
      >
        <span />
        {stats.map((s) => (
          <span className="truncate text-muted-foreground" key={s.symbol}>
            {s.label}
          </span>
        ))}
        {stats.map((row, i) => (
          <Row key={row.symbol} label={row.label} values={matrix[i] ?? []} />
        ))}
      </div>
      <p className="mt-2 text-muted-foreground text-xs">
        1 = andam juntos · 0 = sem relação · negativo = andam em sentidos
        opostos.
      </p>
    </div>
  );
}

function Row({ label, values }: { label: string; values: (number | null)[] }) {
  return (
    <>
      <span className="truncate py-2 text-left text-muted-foreground">
        {label}
      </span>
      {values.map((v, j) => {
        const a = v == null ? 0 : Math.abs(v);
        return (
          <span
            className="relative overflow-hidden rounded-lg py-2 font-medium tabular-nums"
            // biome-ignore lint/suspicious/noArrayIndexKey: fixed grid
            key={j}
          >
            <span
              className="absolute inset-0"
              style={{
                background: (v ?? 0) >= 0 ? MAIN_COLOR : "var(--down)",
                opacity: 0.08 + a * 0.55,
              }}
            />
            <span className="relative">
              {v == null
                ? "—"
                : v.toLocaleString("pt-BR", { maximumFractionDigits: 2 })}
            </span>
          </span>
        );
      })}
    </>
  );
}

/** Histories of the main asset and the picks, aligned and measured. */
function useCompareData(main: Pick, shown: Pick[], range: RangeId) {
  // Fixed number of hooks: one per slot
  const h0 = useHistory(main.symbol, range);
  const h1 = useHistory(shown[0]?.symbol ?? null, range);
  const h2 = useHistory(shown[1]?.symbol ?? null, range);
  const h3 = useHistory(shown[2]?.symbol ?? null, range);
  const h4 = useHistory(shown[3]?.symbol ?? null, range);
  const slots = [h0, h1, h2, h3, h4];
  const loading = slots.some(
    (h, i) => (i === 0 || shown[i - 1]) && h.loading && !h.data
  );
  const d0 = h0.data;
  const d1 = h1.data;
  const d2 = h2.data;
  const d3 = h3.data;
  const d4 = h4.data;
  const series = useMemo(() => {
    const datas = [d0, d1, d2, d3, d4];
    const list: Series[] = [];
    [main, ...shown].forEach((p, i) => {
      const pts = datas[i]?.points;
      if (pts && pts.length > 1) {
        list.push({ symbol: p.symbol, label: p.label, points: pts });
      }
    });
    return list;
  }, [main, shown, d0, d1, d2, d3, d4]);
  const { rows, closes } = useMemo(() => alignSeries(series), [series]);
  const stats = useMemo(() => compareStats(series, closes), [series, closes]);
  const matrix = useMemo(
    () => correlationMatrix(series, closes),
    [series, closes]
  );
  return { series, rows, stats, matrix, loading };
}

function Note({ children }: { children: ReactNode }) {
  return (
    <p className="py-10 text-center text-muted-foreground text-sm">
      {children}
    </p>
  );
}

function CompareView({
  view,
  empty,
  loading,
  label,
  main,
  series,
  rows,
  stats,
  matrix,
  colors,
}: {
  view: View;
  empty: boolean;
  loading: boolean;
  label: string;
  main: string;
  series: Series[];
  rows: CompareRow[];
  stats: SeriesStats[];
  matrix: (number | null)[][];
  colors: string[];
}) {
  if (empty) {
    return (
      <Note>
        Escolha um índice, o ouro, o bitcoin ou busque outro ativo para comparar
        com {label}.
      </Note>
    );
  }
  if (rows.length < 2) {
    return (
      <Note>
        {loading ? "Carregando os históricos…" : "Sem dados deste período."}
      </Note>
    );
  }
  if (view === "bars") {
    return <ReturnBars colors={colors} stats={stats} />;
  }
  if (view === "radar") {
    return <Profile colors={colors} stats={stats} />;
  }
  if (view === "risk") {
    return <RiskTable colors={colors} stats={stats} />;
  }
  if (view === "corr") {
    return <Heatmap matrix={matrix} stats={stats} />;
  }
  return (
    <LineChart
      aspectRatio="1.6 / 1"
      data={rows}
      margin={{ top: 12, right: 44, bottom: 28, left: 4 }}
    >
      <Grid
        highlightRowStroke="var(--foreground)"
        highlightRowStrokeOpacity={0.3}
        highlightRowValues={[0]}
        horizontal
      />
      {series.map((s, i) => (
        <Line
          dataKey={s.symbol}
          key={s.symbol}
          stroke={colors[i]}
          strokeWidth={s.symbol === main ? 2.5 : 1.75}
        />
      ))}
      <YAxis
        formatValue={(v: number) => `${Math.round(v)}%`}
        orientation="right"
      />
      <XAxis />
      <ChartTooltip
        rows={(p: Record<string, unknown>) =>
          series.map((s, i) => ({
            color: colors[i] ?? MAIN_COLOR,
            label: s.label,
            value: signed(Number(p[s.symbol] ?? 0), 2),
          }))
        }
      />
    </LineChart>
  );
}

/* ── Card ──────────────────────────────────────────────────────────── */

type View = "lines" | "bars" | "radar" | "risk" | "corr";

const VIEWS: [View, string][] = [
  ["lines", "Desempenho"],
  ["bars", "Retorno"],
  ["radar", "Perfil"],
  ["risk", "Risco"],
  ["corr", "Correlação"],
];

export function SymbolCompare({
  symbol,
  label,
}: {
  symbol: string;
  label: string;
}) {
  const { shown, add, remove } = usePicks(symbol);
  const [range, setRange] = useState<RangeId>("1Y");
  const [view, setView] = useState<View>("lines");
  const mainPick = useMemo(() => ({ symbol, label }), [symbol, label]);
  const { series, rows, stats, matrix, loading } = useCompareData(
    mainPick,
    shown,
    range
  );
  const colors = series.map((s) =>
    s.symbol === symbol
      ? MAIN_COLOR
      : (COLORS[shown.findIndex((p) => p.symbol === s.symbol)] ??
        COLORS[0] ??
        "")
  );

  return (
    <Card aside="desempenho relativo" title="Comparar">
      <Picker main={symbol} onAdd={add} shown={shown} />
      <div className="mt-3">
        <Legend colors={colors} onRemove={remove} stats={stats} />
      </div>
      <div className="no-scrollbar mt-3 flex gap-1 overflow-x-auto">
        {VIEWS.map(([v, l]) => (
          <button
            className={cn(
              "shrink-0 rounded-full px-3 py-1 text-xs",
              view === v ? "bg-foreground text-background" : "bg-muted"
            )}
            key={v}
            onClick={() => setView(v)}
            type="button"
          >
            {l}
          </button>
        ))}
      </div>
      <div className="mt-3 min-h-[220px]">
        <CompareView
          colors={colors}
          empty={shown.length === 0}
          label={label}
          loading={loading}
          main={symbol}
          matrix={matrix}
          rows={rows}
          series={series}
          stats={stats}
          view={view}
        />
      </div>
      <div className="mt-3 flex rounded-xl bg-muted p-0.5 text-sm">
        {RANGES.map(([r, l]) => (
          <button
            aria-pressed={range === r}
            className={cn(
              "flex-1 rounded-[10px] py-1.5 font-medium",
              range === r
                ? "bg-background text-foreground shadow-sm"
                : "text-muted-foreground"
            )}
            key={r}
            onClick={() => setRange(r)}
            type="button"
          >
            {l}
          </button>
        ))}
      </div>
    </Card>
  );
}
