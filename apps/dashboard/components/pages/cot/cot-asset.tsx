"use client";

import {
  ChartTooltip,
  Grid,
  Line,
  LineChart,
  XAxis,
  YAxis,
} from "@bklitui/ui/charts";
import { curveMonotoneX } from "@visx/curve";
import Link from "next/link";
import { useMemo, useState } from "react";
import {
  type GroupStats,
  groupStats,
  indexSeries,
  insights,
  net,
  netSeries,
} from "@/lib/cot/analytics";
import { type CotInstrument, cotInstrument } from "@/lib/cot/instruments";
import {
  type CotReport,
  type CotWeek,
  REPORT_GROUPS,
  REPORT_NAME,
  roleIndex,
} from "@/lib/cot/reports";
import { useCotSeries } from "@/lib/cot/use-cot";
import { Icon } from "@/lib/icons";
import { useHistory } from "@/lib/markets/use-overview";
import { cn } from "@/lib/utils";
import {
  ChartArea,
  ChartBand,
  CotStyle,
  fmtCompact,
  fmtDay,
  fmtPct,
  fmtSigned,
  IndexMeter,
  LongShortBar,
  MarketIcon,
  nextRelease,
  Panel,
  ROLE_COLOR,
  ROLE_DASH,
  ROLE_WIDTH,
  RoleLine,
  SentimentPill,
  SourceBadge,
  ToneIcon,
} from "./cot-ui";

/**
 * /cot/<key>: one market in depth. Price and positioning on the same time
 * axis, every trader group of the detailed report (TFF / Disaggregated)
 * or the Legacy one, COT index history, plain-language readings and the
 * weekly table.
 */

const RANGES = [1, 3, 5, 10, 20] as const;

function Kpi({
  label,
  children,
  foot,
}: {
  label: string;
  children: React.ReactNode;
  foot?: React.ReactNode;
}) {
  return (
    <div className="flex flex-col gap-1 rounded-2xl border bg-card p-4">
      <p className="text-muted-foreground text-xs">{label}</p>
      <div className="font-semibold text-2xl tabular-nums tracking-tight">
        {children}
      </div>
      {foot ? <div className="text-muted-foreground text-xs">{foot}</div> : null}
    </div>
  );
}

function Delta({ n, suffix = "" }: { n: number; suffix?: string }) {
  return (
    <span
      className={cn(
        "tabular-nums",
        n > 0 && "text-[var(--cot-long)]",
        n < 0 && "text-[var(--cot-short)]"
      )}
    >
      {n >= 0 ? "▲" : "▼"} {fmtSigned(n)}
      {suffix}
    </span>
  );
}

function zText(z: number | null) {
  if (z === null) {
    return "—";
  }
  const a = Math.abs(z);
  if (a >= 2) {
    return "muito fora do normal";
  }
  if (a >= 1) {
    return "acima do normal";
  }
  return "dentro do normal";
}

/** Group chips that show / hide lines (colour follows the group). */
function GroupToggles({
  report,
  hidden,
  onToggle,
}: {
  report: CotReport;
  hidden: Set<string>;
  onToggle: (k: string) => void;
}) {
  return (
    <div className="flex flex-wrap gap-1.5">
      {REPORT_GROUPS[report].map((g) => {
        const off = hidden.has(g.key);
        return (
          <button
            className={cn(
              "flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs transition-opacity",
              off && "opacity-45"
            )}
            key={g.key}
            onClick={() => onToggle(g.key)}
            title={g.about}
            type="button"
          >
            <RoleLine role={g.role} />
            {g.short}
          </button>
        );
      })}
    </div>
  );
}

function PriceChart({
  inst,
  years,
  domain,
}: {
  inst: CotInstrument;
  years: number;
  domain: [Date, Date] | null;
}) {
  const hist = useHistory(inst.yahoo, years <= 5 ? "5Y" : "ALL");
  // The chart anchors all-positive series at 0, which flattens a price
  // line: plot it shifted by a base just under its low and add the base
  // back in the axis and tooltip.
  const { data, base } = useMemo(() => {
    const pts = hist.data?.points ?? [];
    const from = domain?.[0].getTime() ?? 0;
    const kept = pts.filter((p) => p.t >= from && Number.isFinite(p.c));
    let lo = Number.POSITIVE_INFINITY;
    let hi = Number.NEGATIVE_INFINITY;
    for (const p of kept) {
      lo = Math.min(lo, p.c);
      hi = Math.max(hi, p.c);
    }
    const b = kept.length ? lo - (hi - lo) * 0.08 : 0;
    return {
      base: b,
      data: kept.map((p) => ({ date: new Date(p.t), price: p.c - b, real: p.c })),
    };
  }, [hist.data, domain]);
  if (data.length < 3) {
    return (
      <div className="flex h-28 items-center justify-center rounded-xl bg-muted/40 text-muted-foreground text-xs">
        {hist.loading ? "Carregando preço…" : "Preço indisponível."}
      </div>
    );
  }
  const digits = (data.at(-1)?.real ?? 0) < 10 ? 4 : 2;
  return (
    <LineChart
      aspectRatio="5 / 1"
      data={data}
      margin={{ top: 8, right: 12, bottom: 4, left: 64 }}
      xDataKey="date"
      {...(domain ? { xDomain: domain } : {})}
    >
      <Grid horizontal />
      <ChartArea dataKey="price" />
      <Line
        curve={curveMonotoneX}
        fadeEdges={false}
        dataKey="price"
        stroke="var(--cot-ink)"
        strokeWidth={1.75}
      />
      <YAxis formatValue={(n) => (n + base).toFixed(digits)} numTicks={3} />
      <ChartTooltip
        rows={(p: Record<string, unknown>) => [
          {
            color: "var(--cot-ink)",
            label: inst.ticker,
            value: Number(p.real).toFixed(digits),
          },
        ]}
      />
    </LineChart>
  );
}

function GroupCard({
  report,
  index,
  g,
}: {
  report: CotReport;
  index: number;
  g: GroupStats;
}) {
  const def = REPORT_GROUPS[report][index];
  if (!def) {
    return null;
  }
  return (
    <div className="flex flex-col gap-3 rounded-2xl border bg-card p-4">
      <div className="flex items-start gap-2">
        <span className="mt-1.5">
          <RoleLine role={def.role} />
        </span>
        <div className="min-w-0 flex-1">
          <p className="font-medium">{def.label}</p>
          <p className="text-muted-foreground text-xs">{def.about}</p>
        </div>
      </div>
      <div className="flex items-end justify-between gap-2">
        <div>
          <p className="text-[11px] text-muted-foreground">Líquido</p>
          <p className="font-semibold text-xl tabular-nums">{fmtSigned(g.net)}</p>
        </div>
        <div className="text-right text-xs">
          <Delta n={g.chg1} />
          <p className="text-muted-foreground">
            {fmtPct(g.pctOi)} dos contratos
          </p>
        </div>
      </div>
      <LongShortBar g={g} />
      <div>
        <p className="mb-1 text-[11px] text-muted-foreground">
          Índice COT (3 anos)
        </p>
        <IndexMeter value={g.idx156} />
      </div>
    </div>
  );
}

function WeeksTable({ report, weeks }: { report: CotReport; weeks: CotWeek[] }) {
  const groups = REPORT_GROUPS[report];
  const rows = [...weeks].reverse().slice(0, 104);
  return (
    <div className="max-h-[28rem] overflow-auto rounded-xl border">
      <table className="w-full text-right text-xs tabular-nums">
        <thead className="sticky top-0 bg-card text-muted-foreground">
          <tr>
            <th className="px-3 py-2 text-left font-medium">Semana</th>
            {groups.map((g) => (
              <th className="px-3 py-2 font-medium" key={g.key} title={g.label}>
                {g.short}
              </th>
            ))}
            <th className="px-3 py-2 font-medium">Em aberto</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((w, i) => {
            const prev = rows[i + 1];
            return (
              <tr className="border-t" key={w.t}>
                <td className="px-3 py-1.5 text-left">{fmtDay(w.t)}</td>
                {groups.map((g, gi) => {
                  const n = net(w, gi);
                  const d = prev ? n - net(prev, gi) : 0;
                  return (
                    <td className="px-3 py-1.5" key={g.key}>
                      <span className="font-medium">{fmtSigned(n)}</span>
                      {prev ? (
                        <span
                          className={cn(
                            "ml-1.5 text-[10px]",
                            d > 0 && "text-[var(--cot-long)]",
                            d < 0 && "text-[var(--cot-short)]",
                            d === 0 && "text-muted-foreground"
                          )}
                        >
                          {fmtSigned(d)}
                        </span>
                      ) : null}
                    </td>
                  );
                })}
                <td className="px-3 py-1.5">{fmtCompact(w.oi)}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

export function CotAssetPage({ marketKey }: { marketKey: string }) {
  const inst = cotInstrument(marketKey);
  const [years, setYears] = useState(5);
  const [mode, setMode] = useState<"detail" | "legacy">("detail");
  const [hidden, setHidden] = useState<Set<string>>(() => new Set(["nr"]));
  const [view, setView] = useState<"chart" | "table">("chart");
  const { data, error, loading } = useCotSeries(inst?.key ?? "", years);

  const report: CotReport =
    mode === "detail" && inst && (data?.detail.length ?? 0) > 0
      ? inst.report
      : "legacy";
  const weeks = (report === "legacy" ? data?.legacy : data?.detail) ?? [];
  const groups = REPORT_GROUPS[report];
  const specI = roleIndex(report, "spec");
  const hedgeI = roleIndex(report, "hedge");
  const smallI = roleIndex(report, "small");

  const stats = useMemo(
    () => groups.map((_, i) => groupStats(weeks, i)),
    [groups, weeks]
  );
  const specs = stats[specI] ?? null;

  const chart = useMemo(
    () =>
      weeks.map((w) => {
        const row: Record<string, unknown> = { date: new Date(w.t) };
        groups.forEach((g, i) => {
          row[g.key] = net(w, i);
        });
        return row;
      }),
    [weeks, groups]
  );
  const domain = useMemo<[Date, Date] | null>(() => {
    const a = weeks[0]?.t;
    const b = weeks.at(-1)?.t;
    return a && b ? [new Date(a), new Date(b)] : null;
  }, [weeks]);
  const idxData = useMemo(() => {
    const spec = indexSeries(netSeries(weeks, specI), 156);
    const hedge = indexSeries(netSeries(weeks, hedgeI), 156);
    return weeks
      .map((w, i) => ({ date: new Date(w.t), spec: spec[i], hedge: hedge[i] }))
      .filter((r, i) => i >= 52 && r.spec !== null && r.hedge !== null);
  }, [weeks, specI, hedgeI]);

  const reading = useMemo(
    () =>
      inst && specs
        ? insights(
            inst,
            specs,
            groups[specI]?.short ?? "Especuladores",
            stats[hedgeI] ?? null,
            stats[smallI] ?? null
          )
        : [],
    [inst, specs, groups, specI, stats, hedgeI, smallI]
  );

  if (!inst) {
    return (
      <div className="p-6">
        <p className="text-muted-foreground">Mercado não encontrado.</p>
        <Link className="underline" href="/cot/">
          Voltar ao COT
        </Link>
      </div>
    );
  }

  const shownGroups = groups.filter((g) => !hidden.has(g.key));

  return (
    <div className="cot-viz flex w-full flex-col gap-5 px-3 py-4 md:px-4 md:py-5">
      <CotStyle />
      <Link
        className="flex w-fit items-center gap-1 text-muted-foreground text-sm hover:text-foreground"
        href="/cot/"
      >
        <Icon className="size-4" name="IconChevronLeft" />
        Todos os mercados
      </Link>

      <header className="flex flex-wrap items-center gap-4">
        <MarketIcon className="size-14" inst={inst} />
        <div className="min-w-0 flex-1">
          <h1 className="font-semibold text-3xl tracking-tight">{inst.name}</h1>
          <p className="text-muted-foreground text-sm">
            {inst.ticker} · {inst.exchange} · {REPORT_NAME[report]}
            {specs ? ` · relatório de ${fmtDay(specs.date)}` : ""} · próximo{" "}
            {nextRelease()}
          </p>
        </div>
        <div className="flex flex-col items-end gap-2">
          {specs ? <SentimentPill s={specs.sentiment} size="lg" /> : null}
          {data ? <SourceBadge source={data.source} stale={data.stale} /> : null}
        </div>
      </header>

      {error && !data ? (
        <div className="rounded-2xl border border-dashed p-6 text-center text-muted-foreground text-sm">
          A CFTC não respondeu ({error}) e ainda não há cópia salva na
          plataforma. Tente de novo em alguns minutos.
        </div>
      ) : null}

      {specs ? (
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <Kpi
            foot={
              <>
                <Delta n={specs.chg1} /> na semana · <Delta n={specs.chg4} /> em
                4 sem.
              </>
            }
            label={`${groups[specI]?.short ?? "Especuladores"} · líquido`}
          >
            {fmtSigned(specs.net)}
          </Kpi>
          <Kpi
            foot={`6 meses ${Math.round(specs.idx26 ?? 0)} · 1 ano ${Math.round(specs.idx52 ?? 0)}`}
            label="Índice COT (3 anos)"
          >
            <IndexMeter className="mt-2" value={specs.idx156} />
          </Kpi>
          <Kpi foot={zText(specs.z52)} label="Desvio do normal (z, 1 ano)">
            {specs.z52 === null ? "—" : `${specs.z52 > 0 ? "+" : ""}${specs.z52.toFixed(2)}`}
          </Kpi>
          <Kpi
            foot={
              <>
                {fmtPct(specs.oiChg4)} em 4 semanas · líquido = {fmtPct(specs.pctOi)}
              </>
            }
            label="Contratos em aberto"
          >
            {fmtCompact(specs.oi)}
          </Kpi>
        </div>
      ) : loading ? (
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          {[0, 1, 2, 3].map((i) => (
            <div className="h-28 animate-pulse rounded-2xl bg-muted" key={i} />
          ))}
        </div>
      ) : null}

      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_22rem]">
        <Panel
          aside={
            <div className="flex flex-wrap items-center gap-1">
              {RANGES.map((y) => (
                <button
                  className={cn(
                    "rounded-lg px-2.5 py-1 text-xs",
                    years === y ? "bg-muted font-medium" : "text-muted-foreground hover:bg-muted/60"
                  )}
                  key={y}
                  onClick={() => setYears(y)}
                  type="button"
                >
                  {y}A
                </button>
              ))}
              <span className="mx-1 h-4 w-px bg-border" />
              {(["chart", "table"] as const).map((v) => (
                <button
                  className={cn(
                    "flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs",
                    view === v ? "bg-muted font-medium" : "text-muted-foreground hover:bg-muted/60"
                  )}
                  key={v}
                  onClick={() => setView(v)}
                  type="button"
                >
                  <Icon className="size-3.5" name={v === "chart" ? "IconChart1" : "IconTable"} />
                  {v === "chart" ? "Gráfico" : "Tabela"}
                </button>
              ))}
            </div>
          }
          title="Preço × posicionamento"
        >
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div className="flex rounded-lg bg-muted/60 p-0.5 text-xs">
              {(
                [
                  ["detail", REPORT_NAME[inst.report]],
                  ["legacy", "Legacy"],
                ] as const
              ).map(([m, l]) => (
                <button
                  className={cn(
                    "rounded-md px-2.5 py-1",
                    mode === m ? "bg-card font-medium shadow-sm" : "text-muted-foreground"
                  )}
                  disabled={m === "detail" && !(data?.detail.length ?? 0)}
                  key={m}
                  onClick={() => {
                    setMode(m);
                    setHidden(new Set(["nr"]));
                  }}
                  type="button"
                >
                  {l}
                </button>
              ))}
            </div>
            {view === "chart" ? (
              <GroupToggles
                hidden={hidden}
                onToggle={(k) =>
                  setHidden((h) => {
                    const n = new Set(h);
                    if (n.has(k)) {
                      n.delete(k);
                    } else if (shownGroups.length > 1) {
                      n.add(k);
                    }
                    return n;
                  })
                }
                report={report}
              />
            ) : null}
          </div>

          {view === "table" ? (
            <WeeksTable report={report} weeks={weeks} />
          ) : chart.length > 2 ? (
            <div className="flex flex-col gap-1">
              <p className="text-[11px] text-muted-foreground">
                Preço semanal · {inst.ticker}
              </p>
              <PriceChart domain={domain} inst={inst} years={years} />
              <p className="mt-2 text-[11px] text-muted-foreground">
                Posição líquida (contratos)
              </p>
              <LineChart
                aspectRatio="5 / 2"
                data={chart}
                margin={{ top: 8, right: 12, bottom: 32, left: 64 }}
                xDataKey="date"
                {...(domain ? { xDomain: domain } : {})}
              >
                <Grid horizontal />
                {shownGroups.some((g) => g.role === "spec") ? (
                  <ChartArea dataKey={groups[specI]?.key ?? ""} />
                ) : null}
                {shownGroups.map((g) => {
                  const dash = ROLE_DASH[g.role];
                  return (
                    <Line
                      curve={curveMonotoneX}
                      fadeEdges={false}
                      {...(dash ? { dashArray: dash, dashFromIndex: 0 } : {})}
                      dataKey={g.key}
                      key={g.key}
                      stroke={ROLE_COLOR[g.role]}
                      strokeWidth={ROLE_WIDTH[g.role]}
                    />
                  );
                })}
                <YAxis formatValue={(n) => fmtCompact(n)} />
                <XAxis />
                <ChartTooltip
                  rows={(p: Record<string, unknown>) =>
                    shownGroups.map((g) => ({
                      color: ROLE_COLOR[g.role],
                      label: g.short,
                      value: fmtSigned(Number(p[g.key])),
                    }))
                  }
                />
              </LineChart>
            </div>
          ) : (
            <div className="h-72 animate-pulse rounded-xl bg-muted" />
          )}
        </Panel>

        <Panel title="Leitura da semana">
          {reading.length ? (
            <ul className="flex flex-col gap-3.5">
              {reading.map((r) => (
                <li className="flex gap-3" key={r.title}>
                  <ToneIcon tone={r.tone} />
                  <div className="min-w-0">
                    <p className="font-medium text-sm">{r.title}</p>
                    <p className="text-muted-foreground text-xs leading-relaxed">
                      {r.text}
                    </p>
                  </div>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-muted-foreground text-sm">
              {loading ? "Analisando…" : "Sem dados suficientes."}
            </p>
          )}
          <p className="mt-4 border-t pt-3 text-[11px] text-muted-foreground">
            Leitura automática por regras (extremos, viradas, sequências,
            contratos em aberto). Não é recomendação de investimento.
          </p>
        </Panel>
      </div>

      {stats.some(Boolean) ? (
        <div>
          <h2 className="mb-3 font-semibold text-base">Quem está posicionado</h2>
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-5">
            {stats.map((g, i) =>
              g ? (
                <GroupCard g={g} index={i} key={groups[i]?.key ?? i} report={report} />
              ) : null
            )}
          </div>
        </div>
      ) : null}

      {idxData.length > 10 ? (
        <Panel
          aside={
            <div className="flex gap-3 text-muted-foreground text-xs">
              <span className="flex items-center gap-1.5">
                <RoleLine role="spec" />
                {groups[specI]?.short}
              </span>
              <span className="flex items-center gap-1.5">
                <RoleLine role="hedge" />
                {groups[hedgeI]?.short}
              </span>
            </div>
          }
          title="Índice COT ao longo do tempo (janela de 3 anos)"
        >
          <LineChart
            aspectRatio="4 / 1"
            data={idxData}
            margin={{ top: 8, right: 12, bottom: 32, left: 40 }}
            xDataKey="date"
          >
            <ChartBand y1={90} y2={100} />
            <ChartBand y1={0} y2={10} />
            <Grid horizontal />
            <Line curve={curveMonotoneX} dataKey="spec" fadeEdges={false} stroke={ROLE_COLOR.spec} strokeWidth={2.25} />
            <Line
              curve={curveMonotoneX}
              dashArray={ROLE_DASH.hedge}
              dashFromIndex={0}
              dataKey="hedge"
              fadeEdges={false}
              stroke={ROLE_COLOR.hedge}
              strokeWidth={1.75}
            />
            <YAxis formatValue={(n) => String(Math.round(n))} numTicks={3} />
            <XAxis />
            <ChartTooltip
              rows={(p: Record<string, unknown>) => [
                { color: ROLE_COLOR.spec, label: groups[specI]?.short ?? "", value: String(Math.round(Number(p.spec))) },
                { color: ROLE_COLOR.hedge, label: groups[hedgeI]?.short ?? "", value: String(Math.round(Number(p.hedge))) },
              ]}
            />
          </LineChart>
          <p className="mt-2 text-[11px] text-muted-foreground">
            Faixas: acima de 90 = extremo comprado, abaixo de 10 = extremo
            vendido. Especuladores e hedgers costumam andar em lados opostos.
          </p>
        </Panel>
      ) : null}
    </div>
  );
}
