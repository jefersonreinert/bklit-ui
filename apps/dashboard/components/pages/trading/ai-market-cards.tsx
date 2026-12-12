"use client";

import {
  Bar,
  BarChart,
  BarXAxis,
  ChartTooltip,
  Grid,
} from "@bklitui/ui/charts";
import { useMemo } from "react";
import type { Fundamentals } from "@/lib/markets/fundamentals";
import { useDividends } from "@/lib/markets/use-overview";
import { Card, COLOR, dateLabel, percent, Row, ratio } from "./fundamentals-ui";

/**
 * Market data cards of the IA tab (real data, no AI cost): dividend history
 * (Yahoo, 10 years) with yield, payout and dates, plus Claude's view of the
 * dividend policy when a report exists.
 */

const YEARS = 10;

export function DividendHistory({
  symbol,
  f,
  view,
}: {
  symbol: string;
  f: Fundamentals | null;
  view?: string;
}) {
  const { data } = useDividends(symbol);
  const years = useMemo(() => {
    const byYear = new Map<number, number>();
    for (const p of data?.payments ?? []) {
      const y = new Date(p.date).getFullYear();
      byYear.set(y, (byYear.get(y) ?? 0) + p.amount);
    }
    const now = new Date().getFullYear();
    return [...byYear.entries()]
      .filter(([y]) => y > now - YEARS)
      .sort(([a], [b]) => a - b)
      .map(([y, total]) => ({
        period: `’${String(y).slice(2)}`,
        year: y,
        Dividendos: Math.round(total * 10_000) / 10_000,
      }));
  }, [data]);
  const d = f?.dividends;
  if (years.length === 0 && !d?.yield) {
    return null;
  }
  // Growth of the annual dividend over the last full years
  const now = new Date().getFullYear();
  const full = years.filter((y) => y.year < now);
  const first = full.at(-6);
  const last = full.at(-1);
  const span = first && last ? last.year - first.year : 0;
  const cagr =
    first && last && span > 0 && first.Dividendos > 0
      ? (last.Dividendos / first.Dividendos) ** (1 / span) - 1
      : null;
  const currency = data?.currency || f?.currency || "";
  return (
    <Card
      aside={
        cagr == null
          ? undefined
          : `${cagr >= 0 ? "+" : ""}${(cagr * 100).toFixed(1)}% ao ano`
      }
      title="Histórico de dividendos"
    >
      {years.length > 1 ? (
        <>
          <BarChart aspectRatio="2 / 1" data={years} xDataKey="period">
            <Grid horizontal />
            <Bar dataKey="Dividendos" fill={COLOR} lineCap={4} />
            <BarXAxis />
            <ChartTooltip />
          </BarChart>
          <p className="mt-1 text-center text-muted-foreground text-xs">
            Total pago por ação em cada ano ({currency})
          </p>
        </>
      ) : null}
      {d ? (
        <div className="mt-2 flex flex-col">
          <Row label="Dividend yield" value={percent(d.yield)} />
          <Row label="Payout" value={percent(d.payoutRatio)} />
          <Row
            label="Por ação (12 meses)"
            unit={currency}
            value={ratio(d.rate)}
          />
          <Row label="Última data ex" value={dateLabel(d.exDate)} />
          <Row label="Pagamento" value={dateLabel(d.payDate)} />
        </div>
      ) : null}
      {view ? (
        <p className="mt-3 rounded-xl bg-muted/60 p-3 text-sm leading-relaxed">
          <span className="font-medium">Claude: </span>
          {view}
        </p>
      ) : null}
    </Card>
  );
}
