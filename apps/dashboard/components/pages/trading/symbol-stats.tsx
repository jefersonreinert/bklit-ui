"use client";

import {
  Bar,
  BarChart,
  BarXAxis,
  ChartTooltip,
  DitherPattern,
  Gauge,
  Grid,
  PatternPreset,
} from "@bklitui/ui/charts";
import { type ReactNode, useId, useMemo } from "react";
import { appLocale } from "@/lib/i18n/locale";
import type { HistoryPoint } from "@/lib/markets/history";
import { type PriceStats, priceStats } from "@/lib/markets/price-stats";
import { formatPx } from "@/lib/markets/trading";
import { cn } from "@/lib/utils";
import { Deferred } from "./deferred";

/**
 * Cards for every asset (indices, forex, crypto, stocks) from one year of
 * daily candles: performance per period, returns per month, volatility,
 * 52-week range, up/down days and moving averages. Dashboard colour
 * (--kpi-1); bklit Gauges and bars (bars follow the Settings fill).
 */

const COLOR = "var(--kpi-1)";

const signed = (n: number, d = 1) =>
  `${n >= 0 ? "+" : ""}${n.toLocaleString(appLocale(), {
    minimumFractionDigits: d,
    maximumFractionDigits: d,
  })}%`;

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

function Tile({
  label,
  value,
  tone,
}: {
  label: string;
  value: string;
  tone?: number;
}) {
  return (
    <div className="rounded-xl bg-muted/60 px-3 py-2">
      <p className="text-muted-foreground text-xs">{label}</p>
      <p
        className={cn(
          "font-semibold text-[15px] tabular-nums",
          tone !== undefined && (tone >= 0 ? "text-up" : "text-down")
        )}
      >
        {value}
      </p>
    </div>
  );
}

/** Horizontal bars from a centre line: right = gain, left = loss. */
function Performance({ s }: { s: PriceStats }) {
  const max = Math.max(...s.returns.map((r) => Math.abs(r.pct)), 1);
  return (
    <Card title="Desempenho">
      <div className="flex flex-col gap-2.5">
        {s.returns.map((r) => {
          const w = `${(Math.abs(r.pct) / max) * 50}%`;
          return (
            <div
              className="grid grid-cols-[4.5rem_1fr_4rem] items-center gap-2 text-sm"
              key={r.label}
            >
              <span className="text-muted-foreground">{r.label}</span>
              <div className="relative h-5">
                <div className="absolute inset-y-0 left-1/2 w-px bg-border" />
                <div
                  className="absolute inset-y-0.5 rounded-md"
                  style={{
                    background: COLOR,
                    opacity: r.pct >= 0 ? 1 : 0.45,
                    width: w,
                    ...(r.pct >= 0 ? { left: "50%" } : { right: "50%" }),
                  }}
                />
              </div>
              <span
                className={cn(
                  "text-right font-semibold tabular-nums",
                  r.pct >= 0 ? "text-up" : "text-down"
                )}
              >
                {signed(r.pct)}
              </span>
            </div>
          );
        })}
      </div>
    </Card>
  );
}

/** Month columns above / below zero (heatmap-like strip under them). */
function Months({ s }: { s: PriceStats }) {
  if (s.months.length < 3) {
    return null;
  }
  const max = Math.max(...s.months.map((m) => Math.abs(m.pct)), 1);
  const up = s.months.filter((m) => m.pct > 0).length;
  return (
    <Card
      aside={`${up} de ${s.months.length} meses em alta`}
      title="Retorno por mês"
    >
      <div className="flex h-40 items-stretch gap-1">
        {s.months.map((m) => {
          const h = `${(Math.abs(m.pct) / max) * 50}%`;
          return (
            <div
              className="group relative flex flex-1 flex-col"
              key={m.label + m.pct}
              title={`${m.label}: ${signed(m.pct)}`}
            >
              <div className="relative flex-1">
                <div className="absolute inset-x-0 top-1/2 h-px bg-border" />
                <div
                  className="absolute inset-x-0.5 rounded-sm"
                  style={{
                    background: COLOR,
                    opacity: m.pct >= 0 ? 1 : 0.45,
                    height: h,
                    ...(m.pct >= 0 ? { bottom: "50%" } : { top: "50%" }),
                  }}
                />
              </div>
              <span className="mt-1 text-center text-[10px] text-muted-foreground">
                {m.label}
              </span>
            </div>
          );
        })}
      </div>
      <div className="mt-3 grid grid-cols-2 gap-2">
        {(() => {
          const sorted = [...s.months].sort((a, b) => b.pct - a.pct);
          const best = sorted[0];
          const worst = sorted.at(-1);
          return (
            <>
              {best ? (
                <Tile
                  label={`Melhor mês (${best.label})`}
                  tone={best.pct}
                  value={signed(best.pct)}
                />
              ) : null}
              {worst ? (
                <Tile
                  label={`Pior mês (${worst.label})`}
                  tone={worst.pct}
                  value={signed(worst.pct)}
                />
              ) : null}
            </>
          );
        })()}
      </div>
    </Card>
  );
}

function Volatility({ s, digits }: { s: PriceStats; digits: number }) {
  const ditherId = `vol-dither-${useId().replace(/:/g, "")}`;
  // 0–60 % a year fills the gauge (crypto goes past it)
  const fill = Math.min(100, (s.volatility / 60) * 100);
  let level = "Baixa";
  if (s.volatility > 35) {
    level = "Alta";
  } else if (s.volatility > 18) {
    level = "Média";
  }
  const data = s.months.map((m) => ({
    mes: m.label,
    Amplitude: Math.round(m.range * 100) / 100,
  }));
  return (
    <Card
      aside={`volatilidade ${level.toLowerCase()}`}
      title="Volatilidade e risco"
    >
      <div className="mx-auto max-w-[260px]">
        {/* Dither: a flat dither tone as the sector, progress ring outside */}
        <Gauge
          arcStyle="none"
          centerValue={s.volatility}
          defaultLabel="ao ano"
          formatOptions={{ maximumFractionDigits: 1 }}
          progressRing={{ color: COLOR, trackColor: COLOR, trackOpacity: 0.15 }}
          sector={{
            gradient: "none",
            color: `url(#${ditherId})`,
            innerRadius: 0.5,
            opacity: 1,
          }}
          suffix="%"
          value={fill}
        >
          <DitherPattern color={COLOR} from={0.5} id={ditherId} kind="flat" />
        </Gauge>
      </div>
      <div className="mt-3 grid grid-cols-3 gap-2">
        <Tile label="ATR (14d)" value={formatPx(s.atr, digits)} />
        <Tile label="Amplitude média" value={`${s.avgRange.toFixed(2)}%`} />
        <Tile
          label="Maior queda"
          tone={s.maxDrawdown}
          value={signed(s.maxDrawdown)}
        />
      </div>
      {data.length > 2 ? (
        <div className="mt-4">
          <p className="mb-1 text-muted-foreground text-xs">
            Amplitude média do dia por mês (%)
          </p>
          <BarChart aspectRatio="5 / 2" data={data} xDataKey="mes">
            <Grid horizontal />
            <Bar dataKey="Amplitude" fill={COLOR} lineCap={3} />
            <BarXAxis maxLabels={6} />
            <ChartTooltip />
          </BarChart>
        </div>
      ) : null}
    </Card>
  );
}

function Range52({ s, digits }: { s: PriceStats; digits: number }) {
  return (
    <Card
      aside={`${Math.round(s.rangePos)}% da faixa`}
      title="Faixa de 52 semanas"
    >
      <div className="pb-14">
        <Gauge
          activeFill={COLOR}
          centerValue={s.rangePos}
          defaultLabel="posição entre a mínima e a máxima"
          formatOptions={{ maximumFractionDigits: 0 }}
          inactiveFill={COLOR}
          inactiveFillOpacity={0.15}
          labelAlign="center"
          labelPlacement="bottom"
          linearHeight={22}
          notchCornerRadius={3}
          orientation="linear"
          spacing={0}
          suffix="%"
          totalNotches={36}
          value={Math.max(0, Math.min(100, s.rangePos))}
        />
      </div>
      <div className="mt-2 flex justify-between text-sm">
        <div>
          <p className="text-muted-foreground text-xs">Mínima</p>
          <p className="font-semibold tabular-nums">
            {formatPx(s.low, digits)}
          </p>
        </div>
        <div className="text-right">
          <p className="text-muted-foreground text-xs">Máxima</p>
          <p className="font-semibold tabular-nums">
            {formatPx(s.high, digits)}
          </p>
        </div>
      </div>
      <div className="mt-3 grid grid-cols-2 gap-2">
        <Tile
          label="Abaixo da máxima"
          tone={s.fromHigh}
          value={signed(s.fromHigh)}
        />
        <Tile
          label="Acima da mínima"
          tone={s.fromLow}
          value={signed(s.fromLow)}
        />
      </div>
    </Card>
  );
}

function UpDown({ s }: { s: PriceStats }) {
  const patternId = `updown-pattern-${useId().replace(/:/g, "")}`;
  const total = s.upDays + s.downDays || 1;
  const upPct = (s.upDays / total) * 100;
  const day = (t: number) =>
    new Date(t).toLocaleDateString(appLocale(), {
      day: "2-digit",
      month: "short",
    });
  return (
    <Card aside="último ano" title="Dias de alta × baixa">
      <div className="mx-auto max-w-[260px]">
        {/* Patterned sector (PatternPreset as the paint), progress ring outside */}
        <Gauge
          arcStyle="none"
          centerValue={upPct}
          defaultLabel="em alta"
          formatOptions={{ maximumFractionDigits: 0 }}
          progressRing={{ color: COLOR, trackColor: COLOR, trackOpacity: 0.15 }}
          sector={{
            gradient: "none",
            color: `url(#${patternId})`,
            innerRadius: 0.5,
            opacity: 1,
          }}
          suffix="%"
          value={upPct}
        >
          <PatternPreset color={COLOR} id={patternId} preset="diagonal-up" />
        </Gauge>
      </div>
      <div className="mt-3 grid grid-cols-2 gap-2">
        <Tile label="Dias em alta" value={String(s.upDays)} />
        <Tile label="Dias em baixa" value={String(s.downDays)} />
        <Tile
          label={`Melhor dia (${day(s.bestDay.t)})`}
          tone={s.bestDay.pct}
          value={signed(s.bestDay.pct, 2)}
        />
        <Tile
          label={`Pior dia (${day(s.worstDay.t)})`}
          tone={s.worstDay.pct}
          value={signed(s.worstDay.pct, 2)}
        />
      </div>
    </Card>
  );
}

function Averages({ s, digits }: { s: PriceStats; digits: number }) {
  if (s.sma.length === 0) {
    return null;
  }
  const above = s.sma.filter((m) => m.pct >= 0).length;
  return (
    <Card aside={`acima de ${above} de ${s.sma.length}`} title="Médias móveis">
      <div className="flex flex-col gap-3">
        {s.sma.map((m) => (
          <div className="flex items-center justify-between gap-3" key={m.n}>
            <div>
              <p className="font-medium text-sm">Média de {m.n} dias</p>
              <p className="text-muted-foreground text-xs tabular-nums">
                {formatPx(m.value, digits)}
              </p>
            </div>
            <span
              className={cn(
                "rounded-full px-2.5 py-1 font-semibold text-sm tabular-nums",
                m.pct >= 0 ? "bg-muted text-up" : "bg-muted text-down"
              )}
            >
              {m.pct >= 0 ? "Acima " : "Abaixo "}
              {signed(m.pct)}
            </span>
          </div>
        ))}
      </div>
    </Card>
  );
}

export function SymbolStats({
  points,
  price,
  digits,
}: {
  points: HistoryPoint[] | undefined;
  price: number | null;
  digits: number;
}) {
  const s = useMemo(
    () => (points ? priceStats(points, price, appLocale()) : null),
    [points, price]
  );
  if (!s) {
    return null;
  }
  return (
    <div className="flex flex-col gap-4">
      <Deferred minHeight={300}>
        <Performance s={s} />
      </Deferred>
      <Deferred minHeight={300}>
        <Months s={s} />
      </Deferred>
      <Deferred minHeight={360}>
        <Volatility digits={digits} s={s} />
      </Deferred>
      <Deferred minHeight={200}>
        <Range52 digits={digits} s={s} />
      </Deferred>
      <Deferred minHeight={320}>
        <UpDown s={s} />
      </Deferred>
      <Deferred minHeight={220}>
        <Averages digits={digits} s={s} />
      </Deferred>
    </div>
  );
}
