"use client";

import { Gauge } from "@bklitui/ui/charts";
import { useState } from "react";
import {
  RATING_LABEL,
  type Rating,
  type Signal,
  type Technicals,
} from "@/lib/markets/technicals";
import { cn } from "@/lib/utils";

/** Technical rating: needle gauge + signal tables. */

const RATING_COLOR: Record<Rating, string> = {
  strong_sell: "text-[var(--down)]",
  sell: "text-[var(--down)]",
  neutral: "text-muted-foreground",
  buy: "text-[var(--up)]",
  strong_buy: "text-[var(--up)]",
};

/** Dashboard chart colour of the theme (same as the other gauges). */
const COLOR = "var(--kpi-1)";

const SCALE: Rating[] = ["strong_sell", "sell", "neutral", "buy", "strong_buy"];

/**
 * Half-dial in the dashboard colour (bklit Gauge): notches lit up to the
 * score, a tapered gradient needle and a ruler; the verdict and the five
 * steps of the scale underneath.
 */
function Dial({ score, rating }: { score: number; rating: Rating }) {
  const value = Math.round(((Math.max(-1, Math.min(1, score)) + 1) / 2) * 100);
  return (
    <div className="flex flex-col items-center">
      <div className="relative mx-auto aspect-[5/2] w-full max-w-[300px] overflow-hidden">
        <div className="absolute inset-x-0 top-0 aspect-square">
          <Gauge
            activeFill={COLOR}
            endAngle={360}
            inactiveFill={COLOR}
            inactiveFillOpacity={0.15}
            needle={{ variant: "gradient", color: COLOR }}
            notchCornerRadius={2}
            notchLengthPercent={30}
            ruler
            spacing={36}
            startAngle={180}
            totalNotches={33}
            value={value}
          />
        </div>
        <span className="absolute bottom-0 left-1 text-[11px] text-muted-foreground">
          Venda
        </span>
        <span className="absolute right-1 bottom-0 text-[11px] text-muted-foreground">
          Compra
        </span>
      </div>
      <p className={cn("mt-1 font-semibold text-xl", RATING_COLOR[rating])}>
        {RATING_LABEL[rating]}
      </p>
      <div className="mt-2 flex w-full max-w-[320px] gap-1">
        {SCALE.map((r) => (
          <div className="flex flex-1 flex-col items-center gap-1" key={r}>
            <span
              className="h-1.5 w-full rounded-full"
              style={{
                background: COLOR,
                opacity: r === rating ? 1 : 0.15,
              }}
            />
            <span
              className={cn(
                "text-center text-[10px] leading-tight",
                r === rating
                  ? "font-medium text-foreground"
                  : "text-muted-foreground"
              )}
            >
              {RATING_LABEL[r]}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}

const VOTE_LABEL = { 1: "Compra", 0: "Neutro", "-1": "Venda" } as const;

function SignalTable({
  signals,
  digits,
}: {
  signals: Signal[];
  digits: number;
}) {
  return (
    <table className="w-full text-sm">
      <thead>
        <tr className="text-left text-muted-foreground text-xs">
          <th className="py-1 font-normal">Nome</th>
          <th className="py-1 text-right font-normal">Valor</th>
          <th className="py-1 text-right font-normal">Ação</th>
        </tr>
      </thead>
      <tbody>
        {signals.map((s) => (
          <tr className="border-t" key={s.name}>
            <td className="py-1.5">{s.name}</td>
            <td className="py-1.5 text-right tabular-nums">
              {s.value == null ? "—" : s.value.toFixed(Math.min(digits, 5))}
            </td>
            <td
              className={cn(
                "py-1.5 text-right",
                s.vote === 1 && "text-[var(--up)]",
                s.vote === -1 && "text-[var(--down)]",
                s.vote === 0 && "text-muted-foreground"
              )}
            >
              {s.value == null ? "—" : VOTE_LABEL[s.vote]}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

type View = "summary" | "ma" | "osc";

export function TechnicalsGauge({
  data,
  digits,
}: {
  data: Technicals;
  digits: number;
}) {
  const [view, setView] = useState<View>("summary");
  const [details, setDetails] = useState(false);
  const shown =
    view === "summary"
      ? { score: data.score, rating: data.rating }
      : data[view];
  return (
    <div className="flex flex-col gap-2">
      <div className="flex justify-center gap-1">
        {(
          [
            ["summary", "Resumo"],
            ["ma", "Médias móveis"],
            ["osc", "Osciladores"],
          ] as [View, string][]
        ).map(([v, label]) => (
          <button
            className={cn(
              "rounded-full px-3 py-1 text-xs",
              view === v ? "bg-foreground text-background" : "bg-muted"
            )}
            key={v}
            onClick={() => setView(v)}
            type="button"
          >
            {label}
          </button>
        ))}
      </div>
      <Dial rating={shown.rating} score={shown.score} />
      <p className="text-center text-muted-foreground text-xs">
        Venda {data.counts.sell} · Neutro {data.counts.neutral} · Compra{" "}
        {data.counts.buy} — gráfico diário
      </p>
      <button
        className="mx-auto font-medium text-sm hover:underline"
        onClick={() => setDetails(!details)}
        type="button"
      >
        {details ? "Menos técnicos" : "Mais técnicos ›"}
      </button>
      {details ? (
        <div className="flex flex-col gap-4">
          <SignalTable digits={digits} signals={data.osc.signals} />
          <SignalTable digits={digits} signals={data.ma.signals} />
          <p className="text-muted-foreground text-xs">
            Indicadores calculados no painel a partir das velas diárias do
            último ano. Não é recomendação de investimento.
          </p>
        </div>
      ) : null}
    </div>
  );
}
