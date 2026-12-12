"use client";

import { Gauge } from "@bklitui/ui/charts";
import { useState } from "react";
import { Spinner } from "@/components/ui/spinner";
import type { Fundamentals } from "@/lib/markets/fundamentals";
import { formatPx } from "@/lib/markets/trading";
import { NOT_A_COMPANY, useFundamentals } from "@/lib/markets/use-overview";
import { cn } from "@/lib/utils";
import { Deferred } from "./deferred";
import { Card, COLOR, Metric, SOFT } from "./fundamentals-ui";
import type { OverviewFocus } from "./overview-focus";
import {
  AboutCard,
  DividendsCard,
  EarningsCard,
  EmployeesCard,
  FinancialsSheet,
  IncomeCard,
  KeyStatsCard,
} from "./symbol-financials";

/**
 * Company metrics under the symbol overview: key stats (and the "More
 * financials" sheet), earnings, dividends, income statement, analysts
 * (gauge + ratings), price target, margins (linear gauges), employees and
 * the company profile. Dashboard colour
 * (--kpi-1) and the chart fill chosen in Settings (bars follow it).
 */

const RATING_LABEL: Record<string, string> = {
  strong_buy: "Compra forte",
  buy: "Compra",
  hold: "Manter",
  underperform: "Abaixo do mercado",
  sell: "Venda",
  strong_sell: "Venda forte",
};

export function Analysts({ f }: { f: Fundamentals }) {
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

export function PriceTarget({
  f,
  digits,
}: {
  f: Fundamentals;
  digits: number;
}) {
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

export function SymbolFundamentals({
  symbol,
  digits,
  focus = null,
}: {
  symbol: string;
  digits: number;
  /** Open the financials sheet at once (menu "Financeiro" / "Previsão"). */
  focus?: OverviewFocus;
}) {
  const company = !NOT_A_COMPANY.test(symbol);
  const { data, loading } = useFundamentals(company ? symbol : null);
  const [more, setMore] = useState(
    focus === "financials" || focus === "forecast"
  );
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
      <KeyStatsCard f={data} onMore={() => setMore(true)} />
      <FinancialsSheet
        f={data}
        onClose={() => setMore(false)}
        open={more}
        toEstimates={focus === "forecast"}
      />
      <Deferred minHeight={420}>
        <EarningsCard f={data} />
      </Deferred>
      <Deferred minHeight={data.dividends ? 420 : 0}>
        <DividendsCard f={data} />
      </Deferred>
      <Deferred minHeight={380}>
        <IncomeCard f={data} />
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
      <Deferred minHeight={data.profile?.employees ? 180 : 0}>
        <EmployeesCard f={data} />
      </Deferred>
      <Deferred minHeight={data.profile ? 360 : 0}>
        <AboutCard f={data} />
      </Deferred>
    </div>
  );
}
