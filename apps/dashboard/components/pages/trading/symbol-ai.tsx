"use client";

import {
  Gauge,
  renderPatternPreset,
  useChartFillStyle,
} from "@bklitui/ui/charts";
import { type CSSProperties, type ReactNode, useId } from "react";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { appLocale } from "@/lib/i18n/locale";
import { useResearch } from "@/lib/markets/use-research";
import type { StockReport } from "@/lib/server/stock-research";
import { cn } from "@/lib/utils";
import { AiCoin } from "./ai-coin";
import { Card, COLOR } from "./fundamentals-ui";

/**
 * IA tab of the symbol overview: a 3D coin with the asset's logo, and
 * Claude's live web research of the asset (Anthropic API with web search):
 * summary and sentiment gauge, news (impact mix, timeline, list with
 * sources), insights, catalysts, risks × opportunities, key numbers and
 * analyst views.
 */

type News = StockReport["news"][number];

const IMPACT_LABEL: Record<News["impact"], string> = {
  positive: "Positiva",
  neutral: "Neutra",
  negative: "Negativa",
};
type Impact = News["impact"];
interface Paint {
  defs: ReactNode;
  grad: string;
  pat: string;
}

/**
 * News impact in the app's chart look instead of green/red: the theme's
 * dashboard colour (--kpi-1) and the fill style chosen in Settings.
 * Positive = full colour (gradient/solid per the setting), neutral = soft
 * wash, negative = the chosen texture (diagonal lines by default).
 */
function useImpactPaint(): Paint {
  const fill = useChartFillStyle();
  const uid = useId().replace(/[^a-zA-Z0-9]/g, "");
  const grad = `ai-imp-g-${uid}`;
  const pat = `ai-imp-p-${uid}`;
  const defs = (
    <svg aria-hidden="true" className="absolute size-0 overflow-hidden">
      <defs>
        <linearGradient id={grad} x1="0" x2="0" y1="0" y2="1">
          <stop offset="0%" stopColor={COLOR} stopOpacity={1} />
          <stop
            offset="100%"
            stopColor={COLOR}
            stopOpacity={fill.mode === "gradient" ? 0.5 : 0.9}
          />
        </linearGradient>
        {renderPatternPreset(
          fill.mode === "pattern" ? fill.pattern : "diagonal-up",
          pat,
          { color: COLOR, scale: fill.scale, opacity: 1 }
        )}
      </defs>
    </svg>
  );
  return { defs, grad, pat };
}

function Swatch({
  impact,
  paint,
  className,
  style,
  title,
}: {
  impact: Impact;
  paint: Paint;
  className?: string;
  style?: CSSProperties;
  title?: string;
}) {
  return (
    <svg aria-hidden="true" className={cn("block", className)} style={style}>
      {title ? <title>{title}</title> : null}
      {impact === "positive" ? (
        <rect fill={`url(#${paint.grad})`} height="100%" width="100%" />
      ) : null}
      {impact === "neutral" ? (
        <rect fill={COLOR} fillOpacity={0.22} height="100%" width="100%" />
      ) : null}
      {impact === "negative" ? (
        <>
          <rect fill={COLOR} fillOpacity={0.08} height="100%" width="100%" />
          <rect fill={`url(#${paint.pat})`} height="100%" width="100%" />
        </>
      ) : null}
    </svg>
  );
}
const SENTIMENT_LABEL = {
  bullish: "Otimista",
  neutral: "Neutro",
  bearish: "Pessimista",
} as const;

const day = (d: string) => {
  const t = Date.parse(d);
  return Number.isFinite(t)
    ? new Date(t).toLocaleDateString(appLocale(), {
        day: "numeric",
        month: "short",
      })
    : d;
};

function Sentiment({ r }: { r: StockReport }) {
  const score = Math.max(-100, Math.min(100, r.sentimentScore));
  return (
    <Card aside="pelas notícias" title="Resumo">
      <div className="mx-auto max-w-[240px]">
        <Gauge
          activeFill={COLOR}
          centerValue={score}
          defaultLabel={SENTIMENT_LABEL[r.sentiment]}
          endAngle={392}
          formatOptions={{ maximumFractionDigits: 0 }}
          inactiveFill={COLOR}
          inactiveFillOpacity={0.15}
          needle={{ variant: "gradient", color: COLOR }}
          notchCornerRadius={2}
          notchLengthPercent={34}
          ruler
          spacing={40}
          startAngle={148}
          totalNotches={48}
          value={(score + 100) / 2}
        />
      </div>
      <p className="-mt-1 mb-3 text-center text-muted-foreground text-xs">
        −100 muito negativo · +100 muito positivo
      </p>
      <p className="text-[15px] leading-relaxed">{r.summary}</p>
    </Card>
  );
}

function NewsMix({ news }: { news: News[] }) {
  const paint = useImpactPaint();
  if (news.length === 0) {
    return null;
  }
  const counts = (["positive", "neutral", "negative"] as const).map((k) => ({
    k,
    n: news.filter((x) => x.impact === k).length,
  }));
  // Items per day, newest on the right
  const byDay = new Map<string, News[]>();
  for (const n of news) {
    byDay.set(n.date, [...(byDay.get(n.date) ?? []), n]);
  }
  const days = [...byDay.entries()].sort(([a], [b]) => a.localeCompare(b));
  const most = Math.max(1, ...days.map(([, l]) => l.length));
  return (
    <Card aside={`${news.length} notícias`} title="Impacto das notícias">
      {paint.defs}
      <div className="flex h-4 gap-0.5 overflow-hidden rounded-md">
        {counts.map(({ k, n }) =>
          n ? (
            <Swatch
              className="h-full"
              impact={k}
              key={k}
              paint={paint}
              style={{ width: `${(n / news.length) * 100}%` }}
            />
          ) : null
        )}
      </div>
      <div className="mt-2 grid grid-cols-3 text-center text-xs">
        {counts.map(({ k, n }) => (
          <div className="flex flex-col items-center" key={k}>
            <p className="font-semibold text-sm tabular-nums">{n}</p>
            <p className="flex items-center gap-1.5 text-muted-foreground">
              <Swatch
                className="size-2.5 overflow-hidden rounded-[3px]"
                impact={k}
                paint={paint}
              />
              {IMPACT_LABEL[k]}
            </p>
          </div>
        ))}
      </div>
      <p className="mt-4 mb-2 text-muted-foreground text-xs">Linha do tempo</p>
      <div className="flex h-24 items-end gap-1">
        {days.map(([d, list]) => (
          <div className="flex flex-1 flex-col items-center gap-1" key={d}>
            <div
              className="flex w-full max-w-6 flex-col-reverse gap-0.5 overflow-hidden rounded-md"
              style={{ height: `${(list.length / most) * 72}px` }}
            >
              {list.map((n) => (
                <Swatch
                  className="w-full flex-1"
                  impact={n.impact}
                  key={n.url + n.title}
                  paint={paint}
                  title={n.title}
                />
              ))}
            </div>
            <span className="text-[9px] text-muted-foreground">{day(d)}</span>
          </div>
        ))}
      </div>
    </Card>
  );
}

function NewsList({ news }: { news: News[] }) {
  const paint = useImpactPaint();
  if (news.length === 0) {
    return null;
  }
  return (
    <Card title="Notícias encontradas">
      {paint.defs}
      <ul className="flex flex-col">
        {news.map((n) => (
          <li className="border-t first:border-t-0" key={n.url + n.title}>
            <a
              className="flex gap-3 py-3"
              href={n.url}
              rel="noreferrer"
              target="_blank"
            >
              <Swatch
                className="mt-1 size-3 shrink-0 overflow-hidden rounded-full"
                impact={n.impact}
                paint={paint}
              />
              <span className="flex min-w-0 flex-col gap-0.5">
                <span className="text-muted-foreground text-xs">
                  {day(n.date)} · {n.source}
                </span>
                <span className="font-medium text-[15px] leading-snug">
                  {n.title}
                </span>
                <span className="text-muted-foreground text-sm leading-snug">
                  {n.summary}
                </span>
              </span>
            </a>
          </li>
        ))}
      </ul>
    </Card>
  );
}

function Insights({ r }: { r: StockReport }) {
  if (r.insights.length === 0) {
    return null;
  }
  return (
    <Card title="Insights">
      <div className="flex flex-col gap-2">
        {r.insights.map((i, k) => (
          <div className="flex gap-3 rounded-xl bg-muted/60 p-3" key={i.title}>
            <span
              className="flex size-6 shrink-0 items-center justify-center rounded-full font-semibold text-background text-xs"
              style={{ background: COLOR }}
            >
              {k + 1}
            </span>
            <div>
              <p className="font-medium">{i.title}</p>
              <p className="text-muted-foreground text-sm">{i.detail}</p>
            </div>
          </div>
        ))}
      </div>
    </Card>
  );
}

function Catalysts({ r }: { r: StockReport }) {
  if (r.catalysts.length === 0) {
    return null;
  }
  return (
    <Card title="Próximos catalisadores">
      <ol className="relative ml-2 border-l pl-4">
        {r.catalysts.map((c) => (
          <li className="relative pb-4 last:pb-0" key={c.date + c.event}>
            <span
              className="absolute top-1 -left-[21px] size-2.5 rounded-full ring-4 ring-card"
              style={{ background: COLOR }}
            />
            <p className="text-muted-foreground text-xs">{day(c.date)}</p>
            <p className="text-[15px]">{c.event}</p>
          </li>
        ))}
      </ol>
    </Card>
  );
}

function RisksOpps({ r }: { r: StockReport }) {
  const paint = useImpactPaint();
  if (r.risks.length + r.opportunities.length === 0) {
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
      <ul className="flex flex-col gap-1.5">
        {items.map((t) => (
          <li className="flex gap-2 text-sm" key={t}>
            <span
              className="mt-1.5 size-1.5 shrink-0 rounded-full"
              style={{ background: COLOR }}
            />
            {t}
          </li>
        ))}
      </ul>
    </div>
  );
  return (
    <Card title="Oportunidades × riscos">
      {paint.defs}
      <div className="flex flex-col gap-4 sm:flex-row">
        {col("Oportunidades", r.opportunities, "positive")}
        {col("Riscos", r.risks, "negative")}
      </div>
    </Card>
  );
}

function Metrics({ r }: { r: StockReport }) {
  if (r.metrics.length === 0) {
    return null;
  }
  return (
    <Card title="Números em destaque">
      <div className="grid grid-cols-2 gap-2">
        {r.metrics.map((m) => (
          <div className="rounded-xl bg-muted/60 px-3 py-2" key={m.label}>
            <p className="text-muted-foreground text-xs">{m.label}</p>
            <p className="font-semibold text-[15px] tabular-nums">{m.value}</p>
            {m.note ? (
              <p className="text-[11px] text-muted-foreground leading-snug">
                {m.note}
              </p>
            ) : null}
          </div>
        ))}
      </div>
    </Card>
  );
}

function Analysts({ r, price }: { r: StockReport; price: number | null }) {
  if (r.analystViews.length === 0) {
    return null;
  }
  const targets = r.analystViews
    .map((a) => a.target)
    .filter((t): t is number => t != null);
  const max = Math.max(price ?? 0, ...targets, 1);
  return (
    <Card aside="encontrado na web" title="Analistas">
      <div className="flex flex-col gap-3">
        {r.analystViews.map((a) => (
          <div key={a.firm + a.date}>
            <div className="flex justify-between gap-2 text-sm">
              <span className="font-medium">{a.firm}</span>
              <span className="text-muted-foreground">
                {a.rating} · {day(a.date)}
              </span>
            </div>
            {a.target == null ? null : (
              <div className="mt-1 flex items-center gap-2">
                <div className="relative h-2 flex-1 rounded-full bg-muted">
                  <div
                    className="absolute inset-y-0 left-0 rounded-full"
                    style={{
                      width: `${(a.target / max) * 100}%`,
                      background: COLOR,
                    }}
                  />
                  {price ? (
                    <span
                      className="absolute -top-1 h-4 w-0.5 bg-foreground"
                      style={{ left: `${(price / max) * 100}%` }}
                      title="Preço atual"
                    />
                  ) : null}
                </div>
                <span className="w-16 text-right text-sm tabular-nums">
                  {a.target.toLocaleString(appLocale(), {
                    maximumFractionDigits: 2,
                  })}
                </span>
              </div>
            )}
          </div>
        ))}
      </div>
      {price ? (
        <p className="mt-2 text-muted-foreground text-xs">
          Traço = preço atual.
        </p>
      ) : null}
    </Card>
  );
}

function Steps({ steps, running }: { steps: string[]; running: boolean }) {
  if (!running && steps.length === 0) {
    return null;
  }
  return (
    <div className="rounded-2xl border bg-card p-3">
      <div className="mb-2 flex items-center gap-2 font-medium text-sm">
        {running ? <Spinner /> : null}
        {running ? "Claude está pesquisando…" : "Pesquisa concluída"}
      </div>
      <ul className="flex max-h-40 flex-col gap-1 overflow-y-auto text-muted-foreground text-xs">
        {steps.map((s, i) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: append-only log
          <li className="truncate" key={i}>
            {s}
          </li>
        ))}
        {running && steps.length === 0 ? <li>Preparando a busca…</li> : null}
      </ul>
    </div>
  );
}

export function SymbolAi({
  symbol,
  label,
  name,
  price,
}: {
  symbol: string;
  label: string;
  name: string;
  price: number | null;
}) {
  const { data, steps, running, error, run } = useResearch(symbol, name, price);
  const r = data?.report;
  let buttonLabel = "Pesquisar agora";
  if (running) {
    buttonLabel = "Pesquisando…";
  } else if (r) {
    buttonLabel = "Atualizar pesquisa";
  }
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col items-center gap-3 pt-2 text-center">
        <AiCoin busy={running} label={label} symbol={symbol} />
        <div>
          <p className="font-semibold text-lg">Pesquisa com Claude</p>
          <p className="text-muted-foreground text-sm">
            Notícias, insights e números de {name} buscados agora na web.
          </p>
        </div>
        <Button
          className="w-full max-w-xs"
          disabled={running}
          onClick={() => run(Boolean(r))}
          size="lg"
        >
          {buttonLabel}
        </Button>
        {data ? (
          <p className="text-muted-foreground text-xs">
            Atualizado às{" "}
            {new Date(data.at).toLocaleTimeString(appLocale(), {
              hour: "2-digit",
              minute: "2-digit",
            })}{" "}
            · {data.searches} buscas na web
          </p>
        ) : null}
      </div>
      <Steps running={running} steps={steps} />
      {error ? (
        <p className={cn("rounded-xl bg-muted p-3 text-center text-sm")}>
          {error}
        </p>
      ) : null}
      {r ? (
        <>
          <Sentiment r={r} />
          <NewsMix news={r.news} />
          <Insights r={r} />
          <Catalysts r={r} />
          <RisksOpps r={r} />
          <Metrics r={r} />
          <Analysts price={price} r={r} />
          <NewsList news={r.news} />
          <p className="text-center text-muted-foreground text-xs">
            Gerado pelo Claude (Anthropic) com busca na web. Confira as fontes;
            não é recomendação de investimento.
          </p>
        </>
      ) : null}
    </div>
  );
}
