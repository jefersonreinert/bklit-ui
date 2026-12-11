"use client";

import {
  Bar,
  BarChart,
  BarXAxis,
  ChartTooltip,
  Grid,
  Ring,
  RingChart,
  type RingData,
} from "@bklitui/ui/charts";
import { useEffect, useState } from "react";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import type {
  Estimate,
  Fundamentals,
  Period,
  Range3,
} from "@/lib/markets/fundamentals";
import { cn } from "@/lib/utils";
import { Deferred } from "./deferred";
import {
  Card,
  COLOR,
  compact,
  dateLabel,
  type Freq,
  FreqToggle,
  percent,
  Row,
  ratio,
  SOFT,
  scaled,
  scaleOf,
} from "./fundamentals-ui";

/**
 * Company statements and profile under the symbol overview: key stats,
 * earnings (EPS per year / quarter with estimates), dividends, income
 * statement, employees and about; the "More financials" sheet adds the
 * balance sheet, cash flow, valuation and analyst estimates. Everything in
 * the dashboard colour; bars follow the chart fill chosen in Settings.
 */

const FAINT = "color-mix(in oklab, var(--kpi-1) 18%, transparent)";

/** "2025" for a fiscal year, "T3 25" for a quarter. */
function periodLabel(date: string, freq: Freq) {
  const [y, m] = date.split("-").map(Number);
  if (freq === "annual") {
    return String(y);
  }
  return `T${Math.ceil((m || 1) / 3)} ${String(y).slice(2)}`;
}

const periodsOf = (f: Fundamentals, freq: Freq) =>
  (freq === "annual" ? f.statements.annual : f.statements.quarterly).slice(
    freq === "annual" ? -5 : -6
  );

/** Last fiscal year with a value for `key`. */
function lastYear(f: Fundamentals, key: keyof Omit<Period, "date">) {
  return [...f.statements.annual].reverse().find((p) => p[key] != null)?.[
    key
  ] as number | null | undefined;
}

/** Net income ÷ current shares, when the report has no EPS. */
function derivedEps(p: Period, shares: number | null) {
  return p.netIncome != null && shares
    ? Math.round((p.netIncome / shares) * 100) / 100
    : null;
}

function useFreq() {
  return useState<Freq>("annual");
}

/** Bars of one or more statement lines, in billions / millions. */
function StatementBars({
  periods,
  freq,
  series,
}: {
  periods: Period[];
  freq: Freq;
  series: { key: keyof Omit<Period, "date">; label: string; fill: string }[];
}) {
  const { div, unit } = scaleOf(
    periods.flatMap((p) => series.map((s) => p[s.key]))
  );
  const data = periods.map((p) => {
    const row: Record<string, number | string> = {
      period: periodLabel(p.date, freq),
    };
    for (const s of series) {
      // Bars start at zero: losses show in the chips below
      row[s.label] = Math.max(0, Math.abs(scaled(p[s.key], div)));
    }
    return row;
  });
  return (
    <>
      <BarChart aspectRatio="2 / 1" data={data} xDataKey="period">
        <Grid horizontal />
        {series.map((s) => (
          <Bar dataKey={s.label} fill={s.fill} key={s.label} lineCap={4} />
        ))}
        <BarXAxis />
        <ChartTooltip />
      </BarChart>
      <div className="mt-2 flex flex-wrap items-center justify-center gap-x-4 gap-y-1 text-muted-foreground text-xs">
        {series.map((s) => (
          <span className="flex items-center gap-1.5" key={s.label}>
            <span
              className="size-2.5 rounded-[3px]"
              style={{ background: s.fill }}
            />
            {s.label}
          </span>
        ))}
        <span>em {unit}</span>
      </div>
    </>
  );
}

/** One chip per period (margins, equity, free cash flow…). */
function Chips({
  items,
}: {
  items: { label: string; value: string; negative?: boolean }[];
}) {
  if (items.length === 0) {
    return null;
  }
  return (
    <div
      className="mt-3 grid gap-1.5 text-center text-xs"
      style={{ gridTemplateColumns: `repeat(${items.length}, minmax(0, 1fr))` }}
    >
      {items.map((c) => (
        <div className="rounded-lg bg-muted/60 px-0.5 py-1.5" key={c.label}>
          <p className="truncate text-muted-foreground">{c.label}</p>
          <p
            className={cn(
              "font-semibold tabular-nums",
              c.negative && "text-down"
            )}
          >
            {c.value}
          </p>
        </div>
      ))}
    </div>
  );
}

const NO_DATA = (
  <p className="py-6 text-center text-muted-foreground text-sm">
    Sem dados deste período.
  </p>
);

/* ── Key stats ─────────────────────────────────────────────────────── */

export function KeyStatsCard({
  f,
  onMore,
}: {
  f: Fundamentals;
  onMore: () => void;
}) {
  const s = f.stats;
  const net = lastYear(f, "netIncome") ?? s.netIncomeTtm;
  const revenue = lastYear(f, "revenue") ?? s.revenueTtm;
  return (
    <Card title="Estatísticas principais">
      <div className="flex flex-col">
        <Row label="Volume médio" value={compact(s.avgVolume)} />
        <Row
          label="Valor de mercado"
          unit={f.currency}
          value={compact(f.marketCap)}
        />
        <Row label="Dividend yield" value={percent(f.dividendYield)} />
        <Row label="Preço / lucro (12 meses)" value={ratio(f.trailingPE)} />
        <Row
          label="Lucro por ação (12 meses)"
          unit={f.currency}
          value={ratio(f.epsTrailing)}
        />
        <Row
          label="Lucro líquido (ano fiscal)"
          unit={f.currency}
          value={compact(net ?? null)}
        />
        <Row
          label="Receita (ano fiscal)"
          unit={f.currency}
          value={compact(revenue ?? null)}
        />
        <Row
          label="Ações em circulação"
          value={compact(s.floatShares ?? s.sharesOutstanding)}
        />
        <Row label="Beta" value={ratio(f.beta)} />
      </div>
      <button
        className="mt-2 w-full rounded-xl py-2 font-medium text-sm hover:bg-muted"
        onClick={onMore}
        type="button"
      >
        Mais dados financeiros ›
      </button>
    </Card>
  );
}

/* ── Earnings (EPS) ────────────────────────────────────────────────── */

interface Dot {
  label: string;
  value: number | null;
  estimate?: boolean;
}

/** Dots per period: filled = reported, hollow = analysts' estimate. */
function DotPlot({ dots }: { dots: Dot[] }) {
  const values = dots.map((d) => d.value).filter((v): v is number => v != null);
  if (values.length === 0) {
    return NO_DATA;
  }
  const W = 320;
  const H = 150;
  const top = 14;
  const bottom = 26;
  const lo = Math.min(0, ...values);
  const hi = Math.max(...values) || 1;
  const y = (v: number) =>
    top + (1 - (v - lo) / (hi - lo)) * (H - top - bottom);
  const plot = W - 40;
  const step = plot / dots.length;
  const ticks = [lo, (lo + hi) / 2, hi];
  return (
    <svg
      aria-label="Lucro por ação"
      className="w-full"
      role="img"
      viewBox={`0 0 ${W} ${H}`}
    >
      {ticks.map((t) => (
        <g key={t}>
          <line
            stroke="var(--border)"
            strokeDasharray="3 4"
            x1={0}
            x2={plot}
            y1={y(t)}
            y2={y(t)}
          />
          <text
            className="fill-muted-foreground text-[10px] tabular-nums"
            textAnchor="end"
            x={W}
            y={y(t) + 3}
          >
            {ratio(t)}
          </text>
        </g>
      ))}
      {dots.map((d, i) => {
        const cx = step * i + step / 2;
        return (
          <g key={d.label}>
            {d.value == null ? null : (
              <circle
                cx={cx}
                cy={y(d.value)}
                fill={d.estimate ? "var(--card)" : COLOR}
                r={9}
                stroke={COLOR}
                strokeDasharray={d.estimate ? "3 2" : undefined}
                strokeWidth={d.estimate ? 2 : 0}
              >
                <title>
                  {d.label}: {ratio(d.value)}
                  {d.estimate ? " (estimado)" : ""}
                </title>
              </circle>
            )}
            <text
              className="fill-muted-foreground text-[10px]"
              textAnchor="middle"
              x={cx}
              y={H - 6}
            >
              {d.label}
            </text>
          </g>
        );
      })}
    </svg>
  );
}

const QUARTER_END = /^(\d{4})-(\d{2})/;
/** "3T 2025" → "3T 25" */
const SHORT_YEAR = /^(\dT) \d{2}(\d{2})$/;
const URL_HEAD = /^https?:\/\/(www\.)?/;
const URL_TAIL = /\/$/;

function estimateLabel(e: Estimate | undefined, freq: Freq) {
  const m = e ? QUARTER_END.exec(e.endDate) : null;
  if (!m) {
    return freq === "annual" ? "Próx." : "Próx. tri";
  }
  const year = m[1] ?? "";
  return freq === "annual"
    ? year
    : `T${Math.ceil(Number(m[2]) / 3)} ${year.slice(2)}`;
}

export function EarningsCard({ f }: { f: Fundamentals }) {
  const [freq, setFreq] = useFreq();
  // Yahoo has no yearly EPS for many companies: approximate it
  const shares = f.stats.sharesOutstanding;
  const derived = f.statements.annual
    .slice(-4)
    .some((p) => p.eps == null && derivedEps(p, shares) != null);
  const est = (p: string) => f.estimates.find((e) => e.period === p);
  const dots: Dot[] =
    freq === "annual"
      ? [
          ...f.statements.annual.slice(-4).map((p) => ({
            label: periodLabel(p.date, freq),
            value: p.eps ?? derivedEps(p, shares),
          })),
          ...["0y", "+1y"]
            .map((p) => est(p))
            .filter((e): e is Estimate => e?.eps.avg != null)
            .map((e) => ({
              label: `${estimateLabel(e, freq)} E`,
              value: e.eps.avg,
              estimate: true,
            })),
        ].slice(-5)
      : [
          ...f.earnings.slice(-4).map((e) => ({
            label: e.quarter.replace(SHORT_YEAR, "$1 $2"),
            value: e.actual,
          })),
          ...(est("0q")?.eps.avg == null
            ? []
            : [
                {
                  label: `${estimateLabel(est("0q"), freq)} E`,
                  value: est("0q")?.eps.avg ?? null,
                  estimate: true,
                },
              ]),
        ];
  const next = est("0q");
  return (
    <Card title="Lucros">
      <FreqToggle onChange={setFreq} value={freq} />
      <DotPlot dots={dots} />
      {freq === "annual" && derived ? (
        <p className="mt-1 text-center text-muted-foreground text-xs">
          Anos fechados: lucro líquido ÷ ações em circulação (aproximado).
        </p>
      ) : null}
      <div className="mt-1 flex justify-center gap-4 text-muted-foreground text-xs">
        <span className="flex items-center gap-1.5">
          <span
            className="size-2.5 rounded-full"
            style={{ background: COLOR }}
          />
          Real
        </span>
        <span className="flex items-center gap-1.5">
          <span
            className="size-2.5 rounded-full border-2 border-dashed"
            style={{ borderColor: COLOR }}
          />
          Estimado
        </span>
      </div>
      {freq === "quarterly" && f.earnings.some((e) => e.surprise != null) ? (
        <Chips
          items={f.earnings.slice(-4).map((e) => ({
            label: e.quarter,
            value:
              e.surprise == null
                ? "—"
                : `${e.surprise >= 0 ? "+" : ""}${e.surprise.toFixed(1)}%`,
            negative: (e.surprise ?? 0) < 0,
          }))}
        />
      ) : null}
      <div className="mt-3 flex flex-col border-t pt-1">
        <Row
          label="Próximo resultado"
          value={f.nextEarnings ? `≈ ${dateLabel(f.nextEarnings)}` : "—"}
        />
        <Row
          label="Período"
          value={next ? estimateLabel(next, "quarterly") : "—"}
        />
        <Row
          label="EPS estimado"
          unit={f.currency}
          value={ratio(f.nextEpsEstimate ?? next?.eps.avg ?? null)}
        />
        <Row
          label="Receita estimada"
          unit={f.currency}
          value={compact(f.nextRevenueEstimate ?? next?.revenue.avg ?? null)}
        />
      </div>
    </Card>
  );
}

/** Text in the middle of a ring chart (value + caption). */
function RingLabel({ value, label }: { value: string; label: string }) {
  return (
    <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
      <span className="font-semibold text-xl tabular-nums">{value}</span>
      <span className="text-muted-foreground text-xs">{label}</span>
    </div>
  );
}

/* ── Dividends ─────────────────────────────────────────────────────── */

export function DividendsCard({ f }: { f: Fundamentals }) {
  const d = f.dividends;
  if (!d) {
    return null;
  }
  const payout = Math.max(0, Math.min(1, d.payoutRatio ?? 0));
  const ring: RingData[] = [
    {
      label: "Distribuído (payout)",
      value: Math.round(payout * 1000) / 10,
      maxValue: 100,
      color: COLOR,
    },
  ];
  return (
    <Card title="Dividendos">
      {d.payoutRatio == null ? null : (
        <div className="mx-auto mb-2 flex max-w-[220px] flex-col items-center">
          <div className="relative">
            <RingChart
              baseInnerRadius={62}
              data={ring}
              size={200}
              strokeWidth={22}
            >
              <Ring index={0} lineCap="butt" />
            </RingChart>
            <RingLabel label="do lucro pago" value={percent(d.payoutRatio)} />
          </div>
          <div className="mt-1 flex gap-4 text-muted-foreground text-xs">
            <span className="flex items-center gap-1.5">
              <span
                className="size-2.5 rounded-[3px]"
                style={{ background: FAINT }}
              />
              Lucro retido
            </span>
            <span className="flex items-center gap-1.5">
              <span
                className="size-2.5 rounded-[3px]"
                style={{ background: COLOR }}
              />
              Payout (12 meses)
            </span>
          </div>
        </div>
      )}
      <div className="flex flex-col">
        <Row label="Dividend yield" value={percent(d.yield)} />
        <Row
          label="Dividendo anual por ação"
          unit={f.currency}
          value={ratio(d.rate)}
        />
        <Row label="Última data ex" value={dateLabel(d.exDate)} />
        <Row label="Data de pagamento" value={dateLabel(d.payDate)} />
      </div>
    </Card>
  );
}

/* ── Income statement ──────────────────────────────────────────────── */

export function IncomeCard({ f }: { f: Fundamentals }) {
  const [freq, setFreq] = useFreq();
  const periods = periodsOf(f, freq).filter(
    (p) => p.revenue != null || p.netIncome != null
  );
  return (
    <Card title="Demonstração de resultados">
      <FreqToggle onChange={setFreq} value={freq} />
      {periods.length === 0 ? (
        NO_DATA
      ) : (
        <>
          <StatementBars
            freq={freq}
            periods={periods}
            series={[
              { key: "revenue", label: "Receita", fill: COLOR },
              { key: "netIncome", label: "Lucro líquido", fill: SOFT },
            ]}
          />
          <p className="mt-3 text-muted-foreground text-xs">Margem líquida</p>
          <Chips
            items={periods.map((p) => {
              const m =
                p.revenue && p.netIncome != null
                  ? p.netIncome / p.revenue
                  : null;
              return {
                label: periodLabel(p.date, freq),
                value: m == null ? "—" : `${Math.round(m * 100)}%`,
                negative: (m ?? 0) < 0,
              };
            })}
          />
        </>
      )}
    </Card>
  );
}

/* ── Balance sheet ─────────────────────────────────────────────────── */

function BalanceCard({ f }: { f: Fundamentals }) {
  const [freq, setFreq] = useFreq();
  const periods = periodsOf(f, freq).filter((p) => p.assets != null);
  const { div } = scaleOf(periods.map((p) => p.assets));
  return (
    <Card title="Balanço patrimonial">
      <FreqToggle onChange={setFreq} value={freq} />
      {periods.length === 0 ? (
        NO_DATA
      ) : (
        <>
          <StatementBars
            freq={freq}
            periods={periods}
            series={[
              { key: "assets", label: "Ativos", fill: COLOR },
              { key: "liabilities", label: "Passivos", fill: SOFT },
            ]}
          />
          <p className="mt-3 text-muted-foreground text-xs">
            Patrimônio líquido (ativos − passivos)
          </p>
          <Chips
            items={periods.map((p) => {
              const eq =
                p.assets != null && p.liabilities != null
                  ? p.assets - p.liabilities
                  : null;
              return {
                label: periodLabel(p.date, freq),
                value: eq == null ? "—" : ratio(scaled(eq, div), 1),
                negative: (eq ?? 0) < 0,
              };
            })}
          />
        </>
      )}
    </Card>
  );
}

/* ── Cash flow ─────────────────────────────────────────────────────── */

function CashFlowCard({ f }: { f: Fundamentals }) {
  const [freq, setFreq] = useFreq();
  const periods = periodsOf(f, freq).filter((p) => p.operatingCashFlow != null);
  const { div } = scaleOf(periods.map((p) => p.operatingCashFlow));
  return (
    <Card title="Fluxo de caixa">
      <FreqToggle onChange={setFreq} value={freq} />
      {periods.length === 0 ? (
        NO_DATA
      ) : (
        <>
          <StatementBars
            freq={freq}
            periods={periods}
            series={[
              { key: "operatingCashFlow", label: "Operacional", fill: COLOR },
              { key: "capex", label: "Investimentos (capex)", fill: FAINT },
              { key: "freeCashFlow", label: "Caixa livre", fill: SOFT },
            ]}
          />
          <p className="mt-3 text-muted-foreground text-xs">
            Fluxo de caixa livre
          </p>
          <Chips
            items={periods.map((p) => ({
              label: periodLabel(p.date, freq),
              value:
                p.freeCashFlow == null
                  ? "—"
                  : ratio(scaled(p.freeCashFlow, div), 1),
              negative: (p.freeCashFlow ?? 0) < 0,
            }))}
          />
        </>
      )}
    </Card>
  );
}

/* ── Valuation ─────────────────────────────────────────────────────── */

function ValuationCard({ f }: { f: Fundamentals }) {
  const cap = f.marketCap;
  const revenue = f.stats.revenueTtm ?? lastYear(f, "revenue") ?? null;
  const net = f.stats.netIncomeTtm ?? lastYear(f, "netIncome") ?? null;
  const [hover, setHover] = useState<number | null>(null);
  if (!cap) {
    return null;
  }
  const rings: RingData[] = [
    { label: "Valor de mercado", value: cap, maxValue: cap, color: FAINT },
    {
      label: "Receita",
      value: Math.max(0, revenue ?? 0),
      maxValue: cap,
      color: COLOR,
    },
    {
      label: "Lucro líquido",
      value: Math.max(0, net ?? 0),
      maxValue: cap,
      color: SOFT,
    },
  ];
  return (
    <Card aside="últimos 12 meses" title="Resumo de avaliação">
      <div className="mx-auto flex max-w-[240px] flex-col items-center">
        <div className="relative">
          <RingChart
            baseInnerRadius={58}
            data={rings}
            onHoverChange={setHover}
            ringGap={5}
            size={220}
            strokeWidth={14}
          >
            {rings.map((r, i) => (
              <Ring index={i} key={r.label} />
            ))}
          </RingChart>
          <RingLabel
            label={
              hover == null ? "valor de mercado" : (rings[hover]?.label ?? "")
            }
            value={compact(hover == null ? cap : (rings[hover]?.value ?? null))}
          />
        </div>
        <div className="mt-1 flex flex-wrap justify-center gap-x-4 gap-y-1 text-muted-foreground text-xs">
          {rings.map((r) => (
            <span className="flex items-center gap-1.5" key={r.label}>
              <span
                className="size-2.5 rounded-full"
                style={{ background: r.color }}
              />
              {r.label}
            </span>
          ))}
        </div>
      </div>
      <div className="mt-3 flex flex-col">
        <Row label="Preço / lucro (P/L)" value={`${ratio(f.trailingPE)}x`} />
        <Row
          label="Preço / receita (P/S)"
          value={`${ratio(f.stats.priceToSales)}x`}
        />
        <Row
          label="Preço / valor patrimonial"
          value={`${ratio(f.priceToBook)}x`}
        />
        <Row label="EV / EBITDA" value={`${ratio(f.stats.evToEbitda)}x`} />
        <Row label="P/L projetado" value={`${ratio(f.forwardPE)}x`} />
        <Row
          label="Lucro por ação projetado"
          unit={f.currency}
          value={ratio(f.epsForward)}
        />
        <Row label="Variação em 52 semanas" value={percent(f.week52Change)} />
        <Row
          label="Valor da empresa (EV)"
          unit={f.currency}
          value={compact(f.stats.enterpriseValue)}
        />
      </div>
    </Card>
  );
}

/* ── Estimates ─────────────────────────────────────────────────────── */

function RangeLine({
  r,
  format,
}: {
  r: Range3;
  format: (n: number | null) => string;
}) {
  if (r.low == null || r.high == null || r.avg == null || r.high <= r.low) {
    return <p className="font-semibold tabular-nums">{format(r.avg)}</p>;
  }
  const at = ((r.avg - r.low) / (r.high - r.low)) * 100;
  return (
    <div>
      <div
        className="relative my-2 h-1.5 rounded-full"
        style={{ background: FAINT }}
      >
        <span
          className="absolute top-1/2 size-3.5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-background"
          style={{ left: `${at}%`, background: COLOR }}
        />
      </div>
      <div className="flex justify-between text-muted-foreground text-xs tabular-nums">
        <span>Baixa {format(r.low)}</span>
        <span className="font-semibold text-foreground">
          Média {format(r.avg)}
        </span>
        <span>Alta {format(r.high)}</span>
      </div>
    </div>
  );
}

const ESTIMATE_LABEL: Record<string, string> = {
  "0q": "Trimestre atual",
  "+1q": "Próximo trimestre",
  "0y": "Ano fiscal atual",
  "+1y": "Próximo ano fiscal",
};

function EstimatesCard({ f }: { f: Fundamentals }) {
  const [what, setWhat] = useState<"revenue" | "eps">("revenue");
  const rows = f.estimates.filter((e) => e[what].avg != null);
  if (f.estimates.length === 0) {
    return null;
  }
  return (
    <Card aside="consenso dos analistas" title="Estimativas">
      <div className="mb-3 flex rounded-xl bg-muted p-0.5 text-sm">
        {(
          [
            ["revenue", "Receita"],
            ["eps", "Lucro por ação"],
          ] as const
        ).map(([k, label]) => (
          <button
            aria-pressed={what === k}
            className={cn(
              "flex-1 rounded-[10px] py-1.5 font-medium",
              what === k ? "bg-background shadow-sm" : "text-muted-foreground"
            )}
            key={k}
            onClick={() => setWhat(k)}
            type="button"
          >
            {label}
          </button>
        ))}
      </div>
      <div className="flex flex-col gap-4">
        {rows.map((e) => (
          <div key={e.period}>
            <div className="flex justify-between text-sm">
              <span className="font-medium">
                {ESTIMATE_LABEL[e.period] ?? e.period}
              </span>
              <span className="text-muted-foreground text-xs">
                {e.endDate.slice(0, 7)}
                {e[what].analysts ? ` · ${e[what].analysts} analistas` : ""}
              </span>
            </div>
            <RangeLine
              format={what === "revenue" ? (n) => compact(n) : (n) => ratio(n)}
              r={e[what]}
            />
          </div>
        ))}
      </div>
    </Card>
  );
}

/* ── Employees & about ─────────────────────────────────────────────── */

export function EmployeesCard({ f }: { f: Fundamentals }) {
  const n = f.profile?.employees;
  if (!n) {
    return null;
  }
  const revenue = f.stats.revenueTtm ?? lastYear(f, "revenue") ?? null;
  const net = f.stats.netIncomeTtm ?? lastYear(f, "netIncome") ?? null;
  return (
    <Card title="Funcionários">
      <Row label="Funcionários" value={compact(n)} />
      <Row
        label="Receita por funcionário"
        unit={f.currency}
        value={revenue == null ? "—" : compact(revenue / n)}
      />
      <Row
        label="Lucro por funcionário"
        unit={f.currency}
        value={net == null ? "—" : compact(net / n)}
      />
    </Card>
  );
}

export function AboutCard({ f }: { f: Fundamentals }) {
  const [open, setOpen] = useState(false);
  const p = f.profile;
  if (!p) {
    return null;
  }
  const site = p.website.replace(URL_HEAD, "").replace(URL_TAIL, "");
  const place = [p.city, p.country].filter(Boolean).join(", ");
  return (
    <Card title="Sobre a empresa">
      <div className="flex flex-col">
        {p.sector ? <Row label="Setor" value={p.sector} /> : null}
        {p.industry ? <Row label="Indústria" value={p.industry} /> : null}
        {p.ceo ? <Row label="CEO" value={p.ceo} /> : null}
        {site ? (
          <Row
            label="Site"
            value={
              <a
                className="text-[var(--kpi-1)] underline-offset-2 hover:underline"
                href={p.website}
                rel="noreferrer"
                target="_blank"
              >
                {site}
              </a>
            }
          />
        ) : null}
        {place ? <Row label="Sede" value={place} /> : null}
      </div>
      {p.description ? (
        <>
          <p
            className={cn(
              "mt-3 text-[15px] leading-relaxed",
              open ? "" : "line-clamp-5"
            )}
          >
            {p.description}
          </p>
          <button
            className="mt-1 w-full py-1 text-muted-foreground text-sm"
            onClick={() => setOpen(!open)}
            type="button"
          >
            {open ? "Mostrar menos ▴" : "Mostrar mais ▾"}
          </button>
        </>
      ) : null}
    </Card>
  );
}

/* ── "More financials" sheet ───────────────────────────────────────── */

export function FinancialsSheet({
  f,
  open,
  onClose,
  toEstimates = false,
}: {
  f: Fundamentals;
  open: boolean;
  onClose: () => void;
  /** Open scrolled to the analyst estimates ("Previsão"). */
  toEstimates?: boolean;
}) {
  useEffect(() => {
    if (!(open && toEstimates)) {
      return;
    }
    const t = setTimeout(
      () =>
        document
          .getElementById("fin-estimates")
          ?.scrollIntoView({ behavior: "smooth", block: "start" }),
      450
    );
    return () => clearTimeout(t);
  }, [open, toEstimates]);
  return (
    <Sheet onOpenChange={(o) => (o ? null : onClose())} open={open}>
      <SheetContent
        className="gap-0 overflow-y-auto rounded-t-3xl bg-background p-0 pb-[env(safe-area-inset-bottom)] data-[side=bottom]:h-[92dvh] md:mx-auto md:max-w-xl"
        side="bottom"
      >
        <SheetHeader className="p-4 pb-2">
          <SheetTitle>Dados financeiros · {f.symbol}</SheetTitle>
          <SheetDescription>
            Demonstrativos anuais e trimestrais (Yahoo Finance), em{" "}
            {f.currency || "moeda local"}.
          </SheetDescription>
        </SheetHeader>
        {open ? (
          <div className="mt5 flex flex-col gap-4 px-4 py-3">
            <IncomeCard f={f} />
            <Deferred minHeight={380}>
              <BalanceCard f={f} />
            </Deferred>
            <Deferred minHeight={380}>
              <CashFlowCard f={f} />
            </Deferred>
            <Deferred minHeight={460}>
              <ValuationCard f={f} />
            </Deferred>
            <div className="scroll-mt-4" id="fin-estimates">
              <Deferred minHeight={300}>
                <EstimatesCard f={f} />
              </Deferred>
            </div>
            <Deferred minHeight={360}>
              <EarningsCard f={f} />
            </Deferred>
          </div>
        ) : null}
      </SheetContent>
    </Sheet>
  );
}
