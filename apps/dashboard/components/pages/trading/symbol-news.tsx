"use client";

import { useMemo, useState } from "react";
import { Spinner } from "@/components/ui/spinner";
import { appLocale } from "@/lib/i18n/locale";
import { type NewsItem, useSymbolNews } from "@/lib/markets/use-overview";
import { cn } from "@/lib/utils";

/**
 * News tab of the symbol overview: the symbol's Yahoo Finance feed plus
 * Google News searches across Bloomberg, MarketWatch, Investing.com,
 * Reuters, CNBC, WSJ and the rest (markets Worker). Sort by date, filter by
 * period and by outlet.
 */

type Sort = "new" | "old";
type Period = "1d" | "7d" | "all";

const PERIOD_MS: Record<Period, number> = {
  "1d": 86_400_000,
  "7d": 7 * 86_400_000,
  all: Number.POSITIVE_INFINITY,
};
const PERIODS: [Period, string][] = [
  ["1d", "24 h"],
  ["7d", "7 dias"],
  ["all", "Tudo"],
];
const SORTS: [Sort, string][] = [
  ["new", "Mais recentes"],
  ["old", "Mais antigas"],
];
const PAGE = 25;

function Pill({
  on,
  onClick,
  children,
}: {
  on: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      aria-pressed={on}
      className={cn(
        "shrink-0 whitespace-nowrap rounded-full border px-3 py-1 text-[13px]",
        on
          ? "border-foreground bg-foreground text-background"
          : "text-muted-foreground"
      )}
      onClick={onClick}
      type="button"
    >
      {children}
    </button>
  );
}

function ago(t: number) {
  const m = Math.round((Date.now() - t) / 60_000);
  if (m < 60) {
    return `há ${Math.max(1, m)} min`;
  }
  if (m < 24 * 60) {
    return `há ${Math.round(m / 60)} h`;
  }
  return new Date(t).toLocaleDateString(appLocale(), {
    day: "numeric",
    month: "short",
  });
}

function Item({ n }: { n: NewsItem }) {
  return (
    <li className="border-b">
      <a
        className="flex flex-col gap-1 py-3"
        href={n.link}
        rel="noreferrer"
        target="_blank"
      >
        <span className="flex items-center gap-2 text-xs">
          <span className="rounded-md bg-muted px-1.5 py-0.5 font-medium">
            {n.source || "Yahoo Finance"}
          </span>
          <span className="text-muted-foreground">
            {n.date ? ago(n.date) : ""}
          </span>
        </span>
        <span className="font-medium text-[15px] leading-snug">{n.title}</span>
        {n.summary ? (
          <span className="line-clamp-2 text-muted-foreground text-sm leading-snug">
            {n.summary}
          </span>
        ) : null}
      </a>
    </li>
  );
}

export function SymbolNews({ symbol }: { symbol: string }) {
  const news = useSymbolNews(symbol, true);
  const [sort, setSort] = useState<Sort>("new");
  const [period, setPeriod] = useState<Period>("all");
  const [source, setSource] = useState<string | null>(null);
  const [shown, setShown] = useState(PAGE);

  const all = news.data ?? [];
  // Outlets by number of headlines
  const sources = useMemo(() => {
    const count = new Map<string, number>();
    for (const n of all) {
      const s = n.source || "Yahoo Finance";
      count.set(s, (count.get(s) ?? 0) + 1);
    }
    return [...count.entries()].sort((a, b) => b[1] - a[1]);
  }, [all]);
  const list = useMemo(() => {
    const since = Date.now() - PERIOD_MS[period];
    const out = all.filter(
      (n) =>
        (period === "all" || n.date >= since) &&
        (!source || (n.source || "Yahoo Finance") === source)
    );
    return sort === "new"
      ? out.sort((a, b) => b.date - a.date)
      : out.sort((a, b) => a.date - b.date);
  }, [all, period, source, sort]);

  if (news.loading && all.length === 0) {
    return (
      <div className="flex justify-center py-8">
        <Spinner />
      </div>
    );
  }
  if (all.length === 0) {
    return (
      <p className="py-8 text-center text-muted-foreground text-sm">
        {news.error ?? "Sem notícias recentes para este ativo."}
      </p>
    );
  }
  const pick = (f: () => void) => {
    f();
    setShown(PAGE);
  };
  return (
    <div className="flex flex-col">
      <div className="flex flex-col gap-2 pb-2">
        <div className="flex items-center justify-between gap-2">
          <div className="flex gap-1.5">
            {SORTS.map(([k, label]) => (
              <Pill
                key={k}
                on={sort === k}
                onClick={() => pick(() => setSort(k))}
              >
                {label}
              </Pill>
            ))}
          </div>
          <span className="text-muted-foreground text-xs tabular-nums">
            {list.length} notícias
          </span>
        </div>
        <div className="flex gap-1.5">
          {PERIODS.map(([k, label]) => (
            <Pill
              key={k}
              on={period === k}
              onClick={() => pick(() => setPeriod(k))}
            >
              {label}
            </Pill>
          ))}
        </div>
        <div className="no-scrollbar -mx-4 flex gap-1.5 overflow-x-auto px-4">
          <Pill
            on={source === null}
            onClick={() => pick(() => setSource(null))}
          >
            Todas as fontes
          </Pill>
          {sources.map(([s, n]) => (
            <Pill
              key={s}
              on={source === s}
              onClick={() => pick(() => setSource(source === s ? null : s))}
            >
              {s} <span className="opacity-60">{n}</span>
            </Pill>
          ))}
        </div>
      </div>
      {list.length === 0 ? (
        <p className="py-8 text-center text-muted-foreground text-sm">
          Nenhuma notícia com esses filtros.
        </p>
      ) : (
        <ul className="flex flex-col">
          {list.slice(0, shown).map((n) => (
            <Item key={n.link} n={n} />
          ))}
        </ul>
      )}
      {list.length > shown ? (
        <button
          className="mt-3 rounded-full border py-2 text-sm"
          onClick={() => setShown((s) => s + PAGE)}
          type="button"
        >
          Mostrar mais ({list.length - shown})
        </button>
      ) : null}
    </div>
  );
}
