"use client";

import { appLocale } from "@/lib/i18n/locale";
import type { StockReport } from "@/lib/server/stock-research";
import { type Impact, Swatch, useImpactPaint } from "./ai-paint";
import { Card, COLOR } from "./fundamentals-ui";

/**
 * Extra cards of the IA tab, from Claude's report: 12-month scenarios,
 * bull × bear case, revenue mix, technical levels, news themes and
 * competitors. Reports saved before these fields existed simply skip them.
 */

const num = (v: number) =>
  v.toLocaleString(appLocale(), { maximumFractionDigits: 2 });

const SCENARIO: Record<
  StockReport["scenarios"][number]["kind"],
  { label: string; impact: Impact }
> = {
  bull: { label: "Otimista", impact: "positive" },
  base: { label: "Base", impact: "neutral" },
  bear: { label: "Pessimista", impact: "negative" },
};
const ORDER = ["bear", "base", "bull"] as const;

/** Price axis with the current price and the three 12-month targets. */
export function Scenarios({
  r,
  price,
}: {
  r: StockReport;
  price: number | null;
}) {
  const paint = useImpactPaint();
  const list = [...(r.scenarios ?? [])].sort(
    (a, b) => ORDER.indexOf(a.kind) - ORDER.indexOf(b.kind)
  );
  if (list.length === 0) {
    return null;
  }
  const values = [
    ...list.map((s) => s.target).filter((t): t is number => t != null),
    ...(price ? [price] : []),
  ];
  const lo = Math.min(...values);
  const hi = Math.max(...values);
  const pad = (hi - lo) * 0.12 || hi * 0.05 || 1;
  const x = (v: number) => ((v - (lo - pad)) / (hi - lo + 2 * pad)) * 100;
  return (
    <Card aside="12 meses" title="Cenários">
      {paint.defs}
      {values.length > 0 ? (
        <div className="relative mt-6 mb-8 h-2 rounded-full bg-muted">
          {price ? (
            <div
              className="absolute -top-6 flex -translate-x-1/2 flex-col items-center"
              style={{ left: `${x(price)}%` }}
            >
              <span className="whitespace-nowrap text-[11px] tabular-nums">
                Hoje {num(price)}
              </span>
              <span className="h-6 w-0.5 bg-foreground" />
            </div>
          ) : null}
          {list.map((s) =>
            s.target == null ? null : (
              <div
                className="absolute top-1/2 flex -translate-x-1/2 -translate-y-1/2 flex-col items-center"
                key={s.kind}
                style={{ left: `${x(s.target)}%` }}
              >
                <Swatch
                  className="size-4 overflow-hidden rounded-full ring-2 ring-card"
                  impact={SCENARIO[s.kind].impact}
                  paint={paint}
                />
                <span className="absolute top-5 whitespace-nowrap text-[11px] tabular-nums">
                  {num(s.target)}
                </span>
              </div>
            )
          )}
        </div>
      ) : null}
      <p className="mb-1 text-muted-foreground text-xs">Probabilidade</p>
      <div className="flex h-4 gap-0.5 overflow-hidden rounded-md">
        {list.map((s) => (
          <Swatch
            className="h-full"
            impact={SCENARIO[s.kind].impact}
            key={s.kind}
            paint={paint}
            style={{ width: `${Math.max(2, s.probability)}%` }}
          />
        ))}
      </div>
      <ul className="mt-3 flex flex-col gap-2.5">
        {list.map((s) => (
          <li className="flex gap-2.5 text-sm" key={s.kind}>
            <Swatch
              className="mt-0.5 size-3 shrink-0 overflow-hidden rounded-[3px]"
              impact={SCENARIO[s.kind].impact}
              paint={paint}
            />
            <span>
              <span className="font-medium">
                {SCENARIO[s.kind].label} · {Math.round(s.probability)}%
                {s.target == null ? "" : ` · ${num(s.target)}`}
              </span>
              <span className="block text-muted-foreground leading-snug">
                {s.rationale}
              </span>
            </span>
          </li>
        ))}
      </ul>
    </Card>
  );
}

/** Optimists × pessimists, side by side, with the weight of each side. */
export function BullBear({ r }: { r: StockReport }) {
  const paint = useImpactPaint();
  const bull = r.bullCase ?? [];
  const bear = r.bearCase ?? [];
  if (bull.length + bear.length === 0) {
    return null;
  }
  const col = (title: string, items: string[], impact: Impact) => (
    <div className="flex-1">
      <p className="mb-2 flex items-center gap-1.5 font-medium text-sm">
        <Swatch
          className="size-3 overflow-hidden rounded-[3px]"
          impact={impact}
          paint={paint}
        />
        {title}
      </p>
      <ol className="flex flex-col gap-2">
        {items.map((t, i) => (
          <li className="flex gap-2 text-sm leading-snug" key={t}>
            <span className="font-semibold text-muted-foreground tabular-nums">
              {i + 1}
            </span>
            {t}
          </li>
        ))}
      </ol>
    </div>
  );
  return (
    <Card title="Tese otimista × pessimista">
      {paint.defs}
      <div className="flex flex-col gap-4 sm:flex-row">
        {col("Otimistas", bull, "positive")}
        {col("Pessimistas", bear, "negative")}
      </div>
    </Card>
  );
}

const SEGMENT_COLORS = [
  COLOR,
  "var(--art-1)",
  "var(--art-2)",
  "var(--art-3)",
  "var(--art-4)",
  "var(--art-5)",
];

/** Revenue mix as one proportion bar plus the list. */
export function Segments({ r }: { r: StockReport }) {
  const list = [...(r.segments ?? [])]
    .filter((s) => s.share > 0)
    .sort((a, b) => b.share - a.share)
    .slice(0, 6);
  if (list.length === 0) {
    return null;
  }
  const data = list.map((s, i) => ({
    label: s.name,
    value: Math.round(s.share * 10) / 10,
    maxValue: 100,
    color: SEGMENT_COLORS[i % SEGMENT_COLORS.length],
  }));
  return (
    <Card aside="% da receita" title="De onde vem a receita">
      <div className="flex flex-col gap-3">
        <div className="flex h-5 gap-0.5 overflow-hidden rounded-md">
          {data.map((d) => (
            <div
              key={d.label}
              style={{ width: `${d.value}%`, background: d.color }}
              title={`${d.label}: ${d.value}%`}
            />
          ))}
        </div>
        <ul className="flex w-full flex-col gap-1.5 text-sm">
          {data.map((d) => (
            <li className="flex items-center gap-2" key={d.label}>
              <span
                className="size-2.5 shrink-0 rounded-[3px]"
                style={{ background: d.color }}
              />
              <span className="flex-1">{d.label}</span>
              <span className="font-medium tabular-nums">{d.value}%</span>
            </li>
          ))}
        </ul>
      </div>
    </Card>
  );
}

const TREND = {
  up: "Tendência de alta",
  down: "Tendência de baixa",
  sideways: "Lateral",
} as const;

/** Support, price and resistance on one vertical scale. */
export function Technical({
  r,
  price,
}: {
  r: StockReport;
  price: number | null;
}) {
  const t = r.technical;
  if (!t) {
    return null;
  }
  const levels = [
    { label: "Resistência", value: t.resistance },
    { label: "Preço", value: price },
    { label: "Suporte", value: t.support },
  ].filter((l): l is { label: string; value: number } => l.value != null);
  const lo = Math.min(...levels.map((l) => l.value));
  const hi = Math.max(...levels.map((l) => l.value));
  const y = (v: number) => (hi === lo ? 50 : 8 + ((hi - v) / (hi - lo)) * 84);
  return (
    <Card aside={TREND[t.trend]} title="Leitura técnica">
      {levels.length > 1 ? (
        <div className="relative mb-3 h-36">
          {levels.map((l) => {
            const isPrice = l.label === "Preço";
            return (
              <div
                className="absolute inset-x-0 flex -translate-y-1/2 items-center gap-2"
                key={l.label}
                style={{ top: `${y(l.value)}%` }}
              >
                <span className="w-20 text-muted-foreground text-xs">
                  {l.label}
                </span>
                <span
                  className="h-0 flex-1 border-t-2"
                  style={{
                    borderColor: COLOR,
                    borderStyle: isPrice ? "solid" : "dashed",
                    opacity: isPrice ? 1 : 0.6,
                  }}
                />
                <span className="w-16 text-right font-medium text-sm tabular-nums">
                  {num(l.value)}
                </span>
              </div>
            );
          })}
        </div>
      ) : null}
      <p className="text-[15px] leading-relaxed">{t.comment}</p>
    </Card>
  );
}

/** Recurring themes of the news, bar length = mentions. */
export function Themes({ r }: { r: StockReport }) {
  const paint = useImpactPaint();
  const list = [...(r.themes ?? [])].sort((a, b) => b.mentions - a.mentions);
  if (list.length === 0) {
    return null;
  }
  const most = Math.max(1, ...list.map((t) => t.mentions));
  return (
    <Card aside="nas notícias" title="Temas">
      {paint.defs}
      <ul className="flex flex-col gap-2.5">
        {list.map((t) => (
          <li key={t.topic}>
            <div className="mb-1 flex justify-between text-sm">
              <span>{t.topic}</span>
              <span className="text-muted-foreground tabular-nums">
                {t.mentions}
              </span>
            </div>
            <div className="h-2.5 overflow-hidden rounded-full bg-muted">
              <Swatch
                className="h-full rounded-full"
                impact={t.impact}
                paint={paint}
                style={{ width: `${(t.mentions / most) * 100}%` }}
              />
            </div>
          </li>
        ))}
      </ul>
    </Card>
  );
}

export function Competitors({
  r,
  onPick,
}: {
  r: StockReport;
  onPick?: (ticker: string) => void;
}) {
  const list = r.competitors ?? [];
  if (list.length === 0) {
    return null;
  }
  return (
    <Card title="Concorrentes">
      <ul className="flex flex-col">
        {list.map((c) => (
          <li
            className="flex items-start gap-3 border-t py-2.5 first:border-t-0"
            key={c.name}
          >
            <div className="min-w-0 flex-1">
              <p className="font-medium text-sm">
                {c.name}
                {c.ticker ? (
                  <span className="ml-1.5 text-muted-foreground text-xs">
                    {c.ticker}
                  </span>
                ) : null}
              </p>
              <p className="text-muted-foreground text-sm leading-snug">
                {c.note}
              </p>
            </div>
            {c.ticker && onPick ? (
              <button
                className="shrink-0 rounded-full border px-2.5 py-1 text-xs"
                onClick={() => onPick(c.ticker)}
                type="button"
              >
                Comparar
              </button>
            ) : null}
          </li>
        ))}
      </ul>
    </Card>
  );
}
