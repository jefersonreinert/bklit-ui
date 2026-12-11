"use client";

import {
  Bar,
  BarChart,
  BarXAxis,
  ChartTooltip,
  Gauge,
  Grid,
} from "@bklitui/ui/charts";
import type { ReactNode } from "react";
import { Spinner } from "@/components/ui/spinner";
import { appLocale } from "@/lib/i18n/locale";
import type { Fundamentals } from "@/lib/markets/fundamentals";
import { formatPx } from "@/lib/markets/trading";
import { NOT_A_COMPANY, useFundamentals } from "@/lib/markets/use-overview";
import { cn } from "@/lib/utils";
import { Deferred } from "./deferred";

/**
 * Company metrics under the symbol overview: next earnings, EPS estimate
 * vs actual, revenue and profit per quarter, analysts (gauge + ratings),
 * price target, margins (linear gauges) and valuation. Dashboard colour
 * (--kpi-1) and the chart fill chosen in Settings (bars follow it).
 */

const COLOR = "var(--kpi-1)";
const SOFT = "color-mix(in oklab, var(--kpi-1) 35%, transparent)";

const compact = (n: number | null, currency = "") => {
  if (n == null) {
    return "—";
  }
  const s = new Intl.NumberFormat(appLocale(), {
    notation: "compact",
    maximumFractionDigits: 2,
  }).format(n);
  return currency ? `${s} ${currency}` : s;
};
const ratio = (n: number | null, d = 2) =>
  n == null ? "—" : n.toLocaleString(appLocale(), { maximumFractionDigits: d });
const percent = (n: number | null) =>
  n == null
    ? "—"
    : `${(n * 100).toLocaleString(appLocale(), { maximumFractionDigits: 1 })}%`;

const RATING_LABEL: Record<string, string> = {
  strong_buy: "Compra forte",
  buy: "Compra",
  hold: "Manter",
  underperform: "Abaixo do mercado",
  sell: "Venda",
  strong_sell: "Venda forte",
};

function Card({
  title,
  aside,
  children,
}: {
  title: string;
  aside?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section className="rounded-2xl border bg-card p-4">
      <div className="mb-3 flex items-baseline justify-between gap-2">
        <h3 className="font-semibold text-lg">{title}</h3>
        {aside ? (
          <span className="text-muted-foreground text-xs">{aside}</span>
        ) : null}
      </div>
      {children}
    </section>
  );
}

function NextEarnings({ f }: { f: Fundamentals }) {
  if (!f.nextEarnings) {
    return null;
  }
  const date = new Date(f.nextEarnings * 1000);
  const days = Math.ceil((date.getTime() - Date.now()) / 86_400_000);
  return (
    <Card title="Próximo resultado">
      <div className="flex items-center gap-4">
        <div className="flex size-16 shrink-0 flex-col items-center justify-center rounded-2xl bg-muted">
          <span className="text-muted-foreground text-xs uppercase">
            {date.toLocaleDateString(appLocale(), { month: "short" })}
          </span>
          <span className="font-bold text-2xl leading-none">
            {date.getDate()}
          </span>
        </div>
        <div className="grid flex-1 grid-cols-2 gap-2 text-sm">
          <div>
            <p className="text-muted-foreground">Faltam</p>
            <p className="font-semibold">
              {days > 0 ? `${days} dias` : "Hoje / divulgado"}
            </p>
          </div>
          <div>
            <p className="text-muted-foreground">EPS estimado</p>
            <p className="font-semibold tabular-nums">
              {ratio(f.nextEpsEstimate)}
            </p>
          </div>
          <div className="col-span-2">
            <p className="text-muted-foreground">Receita estimada</p>
            <p className="font-semibold tabular-nums">
              {compact(f.nextRevenueEstimate, f.currency)}
            </p>
          </div>
        </div>
      </div>
    </Card>
  );
}

function EpsChart({ f }: { f: Fundamentals }) {
  const rows = f.earnings.filter((e) => e.actual != null || e.estimate != null);
  if (rows.length === 0) {
    return null;
  }
  const data = rows.map((e) => ({
    quarter: e.quarter,
    Estimado: e.estimate ?? 0,
    Real: e.actual ?? 0,
  }));
  return (
    <Card aside="estimado × real" title="Lucro por ação (EPS)">
      <BarChart aspectRatio="2 / 1" data={data} xDataKey="quarter">
        <Grid horizontal />
        <Bar dataKey="Estimado" fill={SOFT} lineCap={4} />
        <Bar dataKey="Real" fill={COLOR} lineCap={4} />
        <BarXAxis />
        <ChartTooltip />
      </BarChart>
      <div className="mt-3 grid grid-cols-4 gap-2 text-center text-xs">
        {rows.map((e) => (
          <div className="rounded-lg bg-muted/60 py-1.5" key={e.quarter}>
            <p className="text-muted-foreground">{e.quarter}</p>
            <p
              className={cn(
                "font-semibold tabular-nums",
                (e.surprise ?? 0) >= 0 ? "text-up" : "text-down"
              )}
            >
              {e.surprise == null
                ? "—"
                : `${e.surprise >= 0 ? "+" : ""}${e.surprise.toFixed(1)}%`}
            </p>
          </div>
        ))}
      </div>
      <p className="mt-2 text-muted-foreground text-xs">
        Surpresa: quanto o lucro real ficou acima (ou abaixo) do estimado.
      </p>
    </Card>
  );
}

function RevenueChart({ f }: { f: Fundamentals }) {
  const rows = f.financials.filter((q) => q.revenue != null);
  if (rows.length === 0) {
    return null;
  }
  // Billions, so the tooltip reads well
  const data = rows.map((q) => ({
    quarter: q.quarter,
    Receita: Math.round(((q.revenue ?? 0) / 1e9) * 100) / 100,
    Lucro: Math.round(((q.earnings ?? 0) / 1e9) * 100) / 100,
  }));
  return (
    <Card aside={`bilhões ${f.currency}`} title="Receita e lucro">
      <BarChart aspectRatio="2 / 1" data={data} xDataKey="quarter">
        <Grid horizontal />
        <Bar dataKey="Receita" fill={COLOR} lineCap={4} />
        <Bar dataKey="Lucro" fill={SOFT} lineCap={4} />
        <BarXAxis />
        <ChartTooltip />
      </BarChart>
      <div className="mt-3 grid grid-cols-2 gap-2 text-sm">
        <Metric
          label="Crescimento da receita"
          value={percent(f.revenueGrowth)}
        />
        <Metric
          label="Crescimento do lucro"
          value={percent(f.earningsGrowth)}
        />
      </div>
    </Card>
  );
}

function Analysts({ f }: { f: Fundamentals }) {
  if (f.recommendationMean == null) {
    return null;
  }
  // 1 = strong buy … 5 = strong sell → 100 … 0
  const score = Math.max(
    0,
    Math.min(100, ((5 - f.recommendationMean) / 4) * 100)
  );
  const total = f.ratings?.reduce((a, b) => a + b, 0) ?? 0;
  const labels = ["Compra forte", "Compra", "Manter", "Venda", "Venda forte"];
  return (
    <Card
      aside={f.analysts ? `${f.analysts} analistas` : undefined}
      title="Analistas"
    >
      <div className="mx-auto max-w-[260px]">
        {/* Gradient needle: tapered, fading toward its tip, sweeps with the fill */}
        <Gauge
          activeFill={COLOR}
          centerValue={f.recommendationMean}
          defaultLabel={
            RATING_LABEL[f.recommendationKey] ?? f.recommendationKey
          }
          endAngle={392}
          formatOptions={{ maximumFractionDigits: 1 }}
          inactiveFill={COLOR}
          inactiveFillOpacity={0.15}
          needle={{ variant: "gradient", color: COLOR }}
          notchCornerRadius={2}
          notchLengthPercent={34}
          ruler
          spacing={40}
          startAngle={148}
          totalNotches={54}
          value={score}
        />
      </div>
      <p className="-mt-1 text-center text-muted-foreground text-xs">
        1 = compra forte · 5 = venda forte
      </p>
      {f.ratings && total > 0 ? (
        <div className="mt-4">
          <div className="flex h-3 overflow-hidden rounded-full">
            {f.ratings.map((n, i) =>
              n > 0 ? (
                <div
                  key={labels[i]}
                  style={{
                    width: `${(n / total) * 100}%`,
                    background: COLOR,
                    opacity: 1 - i * 0.2,
                  }}
                  title={`${labels[i]}: ${n}`}
                />
              ) : null
            )}
          </div>
          <div className="mt-2 grid grid-cols-5 gap-1 text-center text-[11px]">
            {f.ratings.map((n, i) => (
              <div key={labels[i]}>
                <p className="font-semibold text-sm tabular-nums">{n}</p>
                <p className="text-muted-foreground leading-tight">
                  {labels[i]}
                </p>
              </div>
            ))}
          </div>
        </div>
      ) : null}
    </Card>
  );
}

function PriceTarget({ f, digits }: { f: Fundamentals; digits: number }) {
  const { targetLow: low, targetHigh: high, targetMean: mean } = f;
  const price = f.currentPrice;
  if (low == null || high == null || mean == null || high <= low) {
    return null;
  }
  const min = Math.min(low, price ?? low);
  const max = Math.max(high, price ?? high);
  const at = (v: number) => `${((v - min) / (max - min)) * 100}%`;
  const upside = price ? ((mean - price) / price) * 100 : null;
  return (
    <Card
      aside={
        upside == null
          ? undefined
          : `${upside >= 0 ? "+" : ""}${upside.toFixed(1)}% até a média`
      }
      title="Preço-alvo"
    >
      <div className="relative mt-6 mb-8 h-2 rounded-full bg-muted">
        <div
          className="absolute inset-y-0 rounded-full"
          style={{
            left: at(low),
            right: `calc(100% - ${at(high)})`,
            background: SOFT,
          }}
        />
        <Marker at={at(mean)} label={`Média ${formatPx(mean, digits)}`} top />
        {price ? (
          <Marker at={at(price)} label={`Agora ${formatPx(price, digits)}`} />
        ) : null}
      </div>
      <div className="flex justify-between text-sm">
        <Metric label="Mínimo" value={formatPx(low, digits)} />
        <Metric align="end" label="Máximo" value={formatPx(high, digits)} />
      </div>
    </Card>
  );
}

function Marker({
  at,
  label,
  top,
}: {
  at: string;
  label: string;
  top?: boolean;
}) {
  return (
    <div className="absolute top-1/2" style={{ left: at }}>
      <span
        className={cn(
          "absolute size-4 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-background",
          top ? "bg-foreground" : "bg-muted-foreground"
        )}
      />
      <span
        className={cn(
          "absolute -translate-x-1/2 whitespace-nowrap text-[11px] tabular-nums",
          top ? "bottom-3 font-semibold" : "top-3 text-muted-foreground"
        )}
      >
        {label}
      </span>
    </div>
  );
}

function Margins({ f }: { f: Fundamentals }) {
  const rows = [
    ["Margem bruta", f.grossMargin],
    ["Margem operacional", f.operatingMargin],
    ["Margem líquida", f.profitMargin],
    ["Retorno sobre patrimônio", f.returnOnEquity],
  ].filter((r): r is [string, number] => r[1] != null);
  if (rows.length === 0) {
    return null;
  }
  return (
    <Card title="Margens e retorno">
      {/* Each linear gauge draws its value and label below the track */}
      <div className="flex flex-col gap-14 pb-12">
        {rows.map(([label, v]) => (
          <Gauge
            activeFill={COLOR}
            centerValue={v * 100}
            defaultLabel={label}
            formatOptions={{ maximumFractionDigits: 1 }}
            inactiveFill={COLOR}
            inactiveFillOpacity={0.15}
            key={label}
            labelAlign="start"
            labelPlacement="bottom"
            linearHeight={18}
            notchCornerRadius={3}
            orientation="linear"
            spacing={0}
            suffix="%"
            totalNotches={28}
            value={Math.max(0, Math.min(100, v * 100))}
          />
        ))}
      </div>
    </Card>
  );
}

function Metric({
  label,
  value,
  align,
}: {
  label: string;
  value: string;
  align?: "end";
}) {
  return (
    <div className={cn(align === "end" && "text-right")}>
      <p className="text-muted-foreground text-xs">{label}</p>
      <p className="font-semibold tabular-nums">{value}</p>
    </div>
  );
}

function Valuation({ f }: { f: Fundamentals }) {
  const tiles: [string, string][] = [
    ["Valor de mercado", compact(f.marketCap, f.currency)],
    ["P/L", ratio(f.trailingPE, 1)],
    ["P/L projetado", ratio(f.forwardPE, 1)],
    ["Preço / valor patrimonial", ratio(f.priceToBook, 1)],
    ["EPS (12 meses)", ratio(f.epsTrailing)],
    ["EPS projetado", ratio(f.epsForward)],
    ["Dividend yield", percent(f.dividendYield)],
    ["Beta", ratio(f.beta)],
    ["Variação em 52 semanas", percent(f.week52Change)],
  ];
  return (
    <Card title="Indicadores">
      <div className="grid grid-cols-2 gap-2">
        {tiles.map(([label, value]) => (
          <div className="rounded-xl bg-muted/60 px-3 py-2" key={label}>
            <p className="text-muted-foreground text-xs">{label}</p>
            <p className="font-semibold text-[15px] tabular-nums">{value}</p>
          </div>
        ))}
      </div>
    </Card>
  );
}

export function SymbolFundamentals({
  symbol,
  digits,
}: {
  symbol: string;
  digits: number;
}) {
  const company = !NOT_A_COMPANY.test(symbol);
  const { data, loading } = useFundamentals(company ? symbol : null);
  if (!company) {
    return null;
  }
  if (loading) {
    return (
      <div className="flex justify-center py-6">
        <Spinner />
      </div>
    );
  }
  if (!data) {
    return null;
  }
  return (
    <div className="flex flex-col gap-4">
      <NextEarnings f={data} />
      <Deferred minHeight={300}>
        <EpsChart f={data} />
      </Deferred>
      <Deferred minHeight={300}>
        <RevenueChart f={data} />
      </Deferred>
      <Deferred minHeight={380}>
        <Analysts f={data} />
      </Deferred>
      <Deferred minHeight={200}>
        <PriceTarget digits={digits} f={data} />
      </Deferred>
      <Deferred minHeight={340}>
        <Margins f={data} />
      </Deferred>
      <Deferred minHeight={240}>
        <Valuation f={data} />
      </Deferred>
    </div>
  );
}
