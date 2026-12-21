"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { SelectField } from "@/components/ui/select-field";
import { type GroupStats, groupStats, netSeries } from "@/lib/cot/analytics";
import {
  COT_GROUPS,
  COT_INSTRUMENTS,
  type CotGroup,
  type CotInstrument,
} from "@/lib/cot/instruments";
import { useCotBoard } from "@/lib/cot/use-cot";
import { Icon } from "@/lib/icons";
import { cn } from "@/lib/utils";
import {
  CotStyle,
  DivergingBar,
  fmtDay,
  fmtSigned,
  IndexMeter,
  MarketIcon,
  nextRelease,
  SentimentPill,
  SourceBadge,
  Sparkline,
} from "./cot-ui";

/**
 * /cot: the positioning board. Every market in one list (legacy report,
 * speculators): sentiment, net, weekly change, net ÷ open interest, COT
 * index and the last 6 months. Each row opens the market's own page.
 */

type Sort = "group" | "index" | "change" | "pct";

const SORTS: [Sort, string][] = [
  ["group", "Classe"],
  ["index", "Índice COT"],
  ["pct", "% dos contratos"],
  ["change", "Variação da semana"],
];

interface Row {
  inst: CotInstrument;
  s: GroupStats | null;
  spark: number[];
}

function Highlight({
  title,
  row,
  value,
  hint,
}: {
  title: string;
  row: Row | undefined;
  value: string;
  hint: string;
}) {
  if (!row) {
    return null;
  }
  return (
    <Link
      className="group flex items-center gap-3 rounded-2xl border bg-card p-3.5 transition-colors hover:bg-muted/50"
      href={`/cot/${row.inst.key}/`}
    >
      <MarketIcon className="size-10" inst={row.inst} />
      <div className="min-w-0 flex-1">
        <p className="text-muted-foreground text-xs">{title}</p>
        <p className="truncate font-semibold">{row.inst.name}</p>
        <p className="text-muted-foreground text-xs tabular-nums">{hint}</p>
      </div>
      <span className="font-semibold text-lg tabular-nums">{value}</span>
    </Link>
  );
}

function BoardRow({ r }: { r: Row }) {
  const s = r.s;
  return (
    <Link
      className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-2 px-3 py-3 transition-colors hover:bg-muted/50 md:grid-cols-[minmax(11rem,1.3fr)_8.5rem_minmax(7rem,0.8fr)_minmax(9rem,1fr)_minmax(9rem,1fr)_7rem_1rem] md:px-4"
      href={`/cot/${r.inst.key}/`}
    >
      <div className="flex min-w-0 items-center gap-3">
        <MarketIcon inst={r.inst} />
        <div className="min-w-0">
          <p className="truncate font-medium">{r.inst.name}</p>
          <p className="text-muted-foreground text-xs">
            {r.inst.ticker} · {r.inst.exchange}
          </p>
        </div>
      </div>
      <div className="justify-self-end md:justify-self-start">
        {s ? <SentimentPill s={s.sentiment} /> : null}
      </div>
      {s ? (
        <>
          <div className="tabular-nums max-md:hidden">
            <p className="font-semibold">{fmtSigned(s.net)}</p>
            <p
              className={cn(
                "text-xs",
                s.chg1 > 0 && "text-[var(--cot-long)]",
                s.chg1 < 0 && "text-[var(--cot-short)]",
                s.chg1 === 0 && "text-muted-foreground"
              )}
            >
              {s.chg1 >= 0 ? "▲" : "▼"} {fmtSigned(s.chg1)} na semana
            </p>
          </div>
          <div className="max-md:col-span-2">
            <p className="mb-1 text-[11px] text-muted-foreground md:hidden">
              Líquido ÷ contratos em aberto
            </p>
            <DivergingBar pct={s.pctOi} />
          </div>
          <div className="max-md:col-span-2">
            <p className="mb-1 text-[11px] text-muted-foreground md:hidden">
              Índice COT (3 anos)
            </p>
            <IndexMeter value={s.idx156} />
          </div>
          <Sparkline className="h-8 w-full text-foreground max-md:hidden" values={r.spark} />
          <Icon className="size-4 text-muted-foreground max-md:hidden" name="IconChevronRightSmall" />
        </>
      ) : (
        <p className="text-muted-foreground text-xs md:col-span-5">Sem dados.</p>
      )}
    </Link>
  );
}

export function CotBoardPage() {
  const { data, error, loading } = useCotBoard();
  const [group, setGroup] = useState<CotGroup | "Todos">("Todos");
  const [sort, setSort] = useState<Sort>("group");

  const rows = useMemo<Row[]>(() => {
    const byKey = new Map((data?.markets ?? []).map((m) => [m.key, m.weeks]));
    return COT_INSTRUMENTS.map((inst) => {
      const weeks = byKey.get(inst.key) ?? [];
      return {
        inst,
        s: groupStats(weeks, 0),
        spark: netSeries(weeks.slice(-26), 0),
      };
    });
  }, [data]);

  const shown = useMemo(() => {
    const list = rows.filter((r) => group === "Todos" || r.inst.group === group);
    const val = (r: Row) => {
      if (!r.s) {
        return Number.NEGATIVE_INFINITY;
      }
      if (sort === "index") {
        return r.s.idx156 ?? 0;
      }
      return sort === "pct" ? r.s.pctOi : r.s.chg1;
    };
    return sort === "group" ? list : [...list].sort((a, b) => val(b) - val(a));
  }, [rows, group, sort]);

  const ranked = rows.filter((r) => r.s?.idx156 !== null && r.s);
  const top = [...ranked].sort((a, b) => (b.s?.idx156 ?? 0) - (a.s?.idx156 ?? 0));
  const shock = [...ranked].sort(
    (a, b) => Math.abs(b.s?.shock ?? 0) - Math.abs(a.s?.shock ?? 0)
  )[0];
  const extremes = ranked.filter((r) => r.s?.extreme);
  const last = Math.max(0, ...rows.map((r) => r.s?.date ?? 0));

  const sections =
    sort === "group"
      ? COT_GROUPS.map((g) => ({ g, items: shown.filter((r) => r.inst.group === g) })).filter(
          (x) => x.items.length
        )
      : [{ g: null, items: shown }];

  return (
    <div className="cot-viz flex w-full flex-col gap-5 px-3 py-4 md:px-4 md:py-5">
      <CotStyle />
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div className="max-w-2xl">
          <p className="mb-1 font-medium text-muted-foreground text-xs uppercase tracking-wider">
            Commitments of Traders · CFTC
          </p>
          <h1 className="font-semibold text-3xl tracking-tight">
            Posicionamento dos grandes
          </h1>
          <p className="mt-1 text-muted-foreground text-sm">
            Como fundos, bancos e hedgers estão posicionados em cada mercado,
            semana a semana. Toque num ativo para a análise completa.
          </p>
        </div>
        <div className="flex flex-col items-end gap-1.5 text-xs">
          {data ? <SourceBadge source={data.source} stale={data.stale} /> : null}
          {last ? (
            <span className="text-muted-foreground">
              Relatório de {fmtDay(last)} · próximo {nextRelease()}
            </span>
          ) : null}
        </div>
      </header>

      {ranked.length ? (
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          <Highlight
            hint="índice COT de 3 anos"
            row={top[0]}
            title="Mais comprado"
            value={String(Math.round(top[0]?.s?.idx156 ?? 0))}
          />
          <Highlight
            hint="índice COT de 3 anos"
            row={top.at(-1)}
            title="Mais vendido"
            value={String(Math.round(top.at(-1)?.s?.idx156 ?? 0))}
          />
          <Highlight
            hint={`${fmtSigned(shock?.s?.chg1 ?? 0)} contratos`}
            row={shock}
            title="Maior movimento da semana"
            value={`${Math.abs(shock?.s?.shock ?? 0).toFixed(1)}×`}
          />
          <div className="flex flex-col gap-2 rounded-2xl border bg-card p-3.5">
            <p className="text-muted-foreground text-xs">
              Em extremo de 3 anos ({extremes.length})
            </p>
            <div className="flex flex-wrap gap-1.5">
              {extremes.length ? (
                extremes.map((r) => (
                  <Link
                    className={cn(
                      "rounded-full border px-2 py-0.5 text-xs hover:bg-muted",
                      r.s?.extreme === "long"
                        ? "border-[var(--cot-long)]/40"
                        : "border-[var(--cot-short)]/40"
                    )}
                    href={`/cot/${r.inst.key}/`}
                    key={r.inst.key}
                  >
                    {r.s?.extreme === "long" ? "▲" : "▼"} {r.inst.key}
                  </Link>
                ))
              ) : (
                <span className="text-muted-foreground text-sm">Nenhum agora.</span>
              )}
            </div>
          </div>
        </div>
      ) : null}

      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap gap-1 rounded-xl bg-muted/60 p-1">
          {(["Todos", ...COT_GROUPS] as const).map((g) => (
            <button
              className={cn(
                "rounded-lg px-3 py-1 text-sm transition-colors",
                group === g ? "bg-card font-medium shadow-sm" : "text-muted-foreground hover:text-foreground"
              )}
              key={g}
              onClick={() => setGroup(g)}
              type="button"
            >
              {g}
            </button>
          ))}
        </div>
        <label className="flex items-center gap-2 text-muted-foreground text-sm">
          Ordenar por
          <SelectField
            className="rounded-lg border bg-card px-2 py-1 text-foreground text-sm"
            onChange={(e) => setSort(e.target.value as Sort)}
            value={sort}
          >
            {SORTS.map(([k, l]) => (
              <option key={k} value={k}>
                {l}
              </option>
            ))}
          </SelectField>
        </label>
      </div>

      {error && !data ? (
        <div className="rounded-2xl border border-dashed p-6 text-center text-muted-foreground text-sm">
          A CFTC não respondeu ({error}) e ainda não há cópia salva na
          plataforma. Tente de novo em alguns minutos.
        </div>
      ) : null}

      <div className="overflow-hidden rounded-2xl border bg-card">
        <div className="hidden grid-cols-[minmax(11rem,1.3fr)_8.5rem_minmax(7rem,0.8fr)_minmax(9rem,1fr)_minmax(9rem,1fr)_7rem_1rem] gap-x-4 border-b px-4 py-2 text-[11px] text-muted-foreground uppercase tracking-wide md:grid">
          <span>Mercado</span>
          <span>Especuladores</span>
          <span>Líquido</span>
          <span title="Posição líquida dos especuladores ÷ contratos em aberto">
            Vendido ← % OI → Comprado
          </span>
          <span title="0 = o mais vendido em 3 anos, 100 = o mais comprado">
            Índice COT (3 anos)
          </span>
          <span>6 meses</span>
          <span />
        </div>
        {loading && !data
          ? Array.from({ length: 8 }, (_, i) => (
              <div className="flex items-center gap-3 border-b px-4 py-3" key={i}>
                <div className="size-9 animate-pulse rounded-full bg-muted" />
                <div className="h-4 flex-1 animate-pulse rounded bg-muted" />
              </div>
            ))
          : sections.map(({ g, items }) => (
              <div key={g ?? "all"}>
                {g ? (
                  <p className="border-b bg-muted/40 px-4 py-1.5 font-medium text-muted-foreground text-xs">
                    {g}
                  </p>
                ) : null}
                <div className="divide-y border-b last:border-b-0">
                  {items.map((r) => (
                    <BoardRow key={r.inst.key} r={r} />
                  ))}
                </div>
              </div>
            ))}
      </div>

      <p className="text-muted-foreground text-xs">
        Especuladores = posição “não comercial” do relatório Legacy. Na página
        de cada ativo há o relatório detalhado (fundos alavancados, gestores,
        bancos, produtores…). Fonte: CFTC, posições de terça publicadas na
        sexta às 15h30 de Nova York.
      </p>
    </div>
  );
}
