"use client";

import {
  Bar,
  BarChart,
  BarXAxis,
  ChartTooltip,
  Grid,
} from "@bklitui/ui/charts";
import { useEffect, useMemo, useState } from "react";
import { ChartCard } from "@/components/dashboard/chart-card";
import { KpiCard } from "@/components/dashboard/kpi-card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { api } from "@/convex/_generated/api";
import { appLocale } from "@/lib/i18n/locale";
import { Icon } from "@/lib/icons";
import {
  businessToday,
  type DayRange,
  daysIn,
  fixedPeriod,
  monthName,
  PRESETS,
  type Preset,
  rangeOf,
  stepRange,
  weekdayName,
} from "@/lib/lightspeed/ranges";
import { useCompany, usePosQuery } from "@/lib/pos/store";
import { cn } from "@/lib/utils";
import { LightspeedLogin } from "./lightspeed-login";
import { ProductSales } from "./overview-products";
import { GoogleReviews } from "./overview-reviews";
import { TableoReservations } from "./tableo-reservations";

/**
 * Dashboard: the bar's real numbers from the Lightspeed K-Series Backoffice
 * (services/lightspeed-sync → convex/lsbackoffice.ts, refreshed every 5
 * minutes). Money arrives in cents.
 */

const PERIODS = [
  { id: "today", label: "Hoje" },
  { id: "yesterday", label: "Ontem" },
  { id: "week", label: "Semana" },
  { id: "month", label: "Mês" },
  { id: "year", label: "Ano" },
] as const;
type Period = (typeof PERIODS)[number]["id"];

const ALL = "__all__";
const BASE = process.env.NEXT_PUBLIC_BASE_PATH ?? "";

const SUM_KEYS = [
  "gross",
  "grossWithCovers",
  "net",
  "orders",
  "covers",
  "ordersNoCovers",
  "comps",
  "discounts",
  "voids",
  "refunds",
  "losses",
  "taxes",
  "tips",
  "surcharges",
  "total",
  "paid",
] as const;
type SumKey = (typeof SUM_KEYS)[number];

type Day = Record<SumKey, number> & {
  day: string;
  closed: boolean;
  sodUnpaid: number;
  eodUnpaid: number;
  sodUnpaidChecks: number;
  eodUnpaidChecks: number;
  staffMinutes: number;
};
type Row = Record<string, unknown>;
type Overview = {
  sync: {
    takenAt: number;
    lastOk: number | null;
    ok: boolean;
    needsLogin: boolean;
    error: string | null;
    location: { name?: string; currency?: string; city?: string } | null;
    sessionExpiresAt?: number | null;
  };
  range: { from: string; to: string } | null;
  firstDay?: string | null;
  coverage?: { days: number; withReports: number };
  days: Day[];
  prevDays: Day[];
  reports: Record<string, { data: unknown; takenAt: number }>;
  config: Record<string, unknown>;
};
type Money = {
  fmt: (cents: number) => string;
  short: (cents: number) => string;
  options: {
    style: "currency";
    currency: string;
    maximumFractionDigits: number;
  };
};

function sum(days: Day[]) {
  const t = Object.fromEntries(SUM_KEYS.map((k) => [k, 0])) as Record<
    SumKey,
    number
  >;
  for (const d of days) {
    for (const k of SUM_KEYS) {
      t[k] += d[k] ?? 0;
    }
  }
  return t;
}

const n = (x: unknown) => Number(x) || 0;

function useMoney(currency: string): Money {
  return useMemo(() => {
    const whole = new Intl.NumberFormat(appLocale(), {
      style: "currency",
      currency,
      maximumFractionDigits: 0,
    });
    const exact = new Intl.NumberFormat(appLocale(), {
      style: "currency",
      currency,
    });
    return {
      fmt: (cents: number) => exact.format(cents / 100),
      short: (cents: number) => whole.format(cents / 100),
      options: { style: "currency", currency, maximumFractionDigits: 0 },
    };
  }, [currency]);
}

function pct(now: number, before: number) {
  if (!before) {
    return undefined;
  }
  return Math.round(((now - before) / before) * 1000) / 10;
}

function ago(ms: number) {
  const m = Math.round((Date.now() - ms) / 60_000);
  if (m < 1) {
    return "agora";
  }
  if (m < 60) {
    return `há ${m} min`;
  }
  const h = Math.round(m / 60);
  return h < 24 ? `há ${h} h` : `há ${Math.round(h / 24)} d`;
}

const dayDate = (day: string) => new Date(`${day}T12:00:00`);
const label = (day: string) => `${day.slice(8, 10)}/${day.slice(5, 7)}`;
const rangeText = ({ from, to }: { from: string; to: string }) =>
  from === to ? label(from) : `${label(from)} – ${label(to)}`;

export function OverviewPage() {
  const [preset, setPreset] = useState<Preset>("today");
  const [custom, setCustom] = useState<DayRange | null>(null);
  const today = businessToday();
  const appCompany = useCompany();
  const companies = usePosQuery(api.lsbackoffice.companies, {}) as
    | { company: string; name: string }[]
    | null
    | undefined;
  const [picked, setPicked] = useState<string | null>(null);
  const all = picked === ALL && (companies?.length ?? 0) > 1;
  const company =
    (picked && picked !== ALL ? picked : null) ??
    companies?.find((c) => c.company === appCompany)?.company ??
    companies?.[0]?.company ??
    appCompany;
  const [firstDay, setFirstDay] = useState<string | null>(null);
  const range = rangeOf(preset, today, firstDay, custom ?? undefined);
  const period = fixedPeriod(preset);
  const data = usePosQuery(api.lsbackoffice.range, {
    company,
    from: range.from,
    to: range.to,
    ...(period ? { period } : {}),
  }) as Overview | null | undefined;
  useEffect(() => {
    if (data?.firstDay && data.firstDay !== firstDay) {
      setFirstDay(data.firstDay);
    }
  }, [data?.firstDay, firstDay]);
  const bars = usePosQuery(
    api.lsbackoffice.overviewAll,
    all ? { from: range.from, to: range.to } : { period: "none" }
  ) as AllBar[] | null | undefined;
  const money = useMoney(data?.sync.location?.currency ?? "EUR");
  const barItems = [
    ...(companies ?? []).map((c) => ({ value: c.company, label: c.name })),
    ...((companies?.length ?? 0) > 1
      ? [{ value: ALL, label: "Todos os bares" }]
      : []),
  ];
  // How the period behaves for the cards (hourly chart, trend, Tempo…)
  const mode: Period =
    range.from === range.to
      ? range.from === today
        ? "today"
        : "yesterday"
      : daysIn(range) > 62
        ? "year"
        : "month";
  const step = (dir: 1 | -1) => {
    setCustom(stepRange(range, dir, today));
    setPreset("custom");
  };
  const report = () => {
    const q = new URLSearchParams({ company, from: range.from, to: range.to });
    window.open(`${BASE}/relatorio/?${q}`, "_blank", "noopener");
  };

  return (
    <div className="flex flex-col gap-4 md:gap-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <BarLogos
          bars={
            all
              ? (companies ?? []).map((c) => ({
                  company: c.company,
                  name: c.name,
                }))
              : [
                  {
                    company,
                    name:
                      companies?.find((c) => c.company === company)?.name ??
                      company,
                  },
                ]
          }
        />
        <div className="flex flex-wrap items-center gap-2">
          {data && !all ? <SyncBadge sync={data.sync} /> : null}
          {barItems.length ? (
            <Select
              items={barItems}
              onValueChange={(v) => setPicked(String(v))}
              value={all ? ALL : company}
            >
              <SelectTrigger className="min-w-44" size="sm">
                <BarOption
                  companies={(companies ?? []).map((c) => c.company)}
                  company={all ? ALL : company}
                  label={
                    barItems.find((b) => b.value === (all ? ALL : company))
                      ?.label ?? company
                  }
                />
              </SelectTrigger>
              <SelectContent>
                {barItems.map((b) => (
                  <SelectItem key={b.value} value={b.value}>
                    <BarOption
                      companies={(companies ?? []).map((c) => c.company)}
                      company={b.value}
                      label={b.label}
                    />
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          ) : null}
          <Button disabled={all} onClick={report} size="sm" variant="outline">
            <Icon className="size-4" name="IconFileDownload" />
            Gerar relatório
          </Button>
        </div>
      </div>

      {!all && data ? (
        <LightspeedLogin
          barName={data.sync.location?.name ?? company}
          company={company}
          needsLogin={data.sync.needsLogin}
          sessionExpiresAt={data.sync.sessionExpiresAt ?? null}
        />
      ) : null}

      <RangeBar
        onCustom={(r) => {
          setCustom(r);
          setPreset("custom");
        }}
        onPreset={(p) => {
          if (p === "custom") {
            setCustom(range);
          }
          setPreset(p);
        }}
        onStep={step}
        preset={preset}
        range={range}
        today={today}
      />
      {!all &&
      data?.coverage &&
      data.coverage.withReports < data.coverage.days ? (
        <p className="text-muted-foreground text-xs">
          Carregando o histórico dos relatórios da Lightspeed:{" "}
          {data.coverage.withReports} de {data.coverage.days} dias deste
          período. Pagamentos, equipe, IVA e reduções ficam completos em alguns
          minutos.
        </p>
      ) : null}

      {all ? (
        <AllBars bars={bars} money={money} period={mode} />
      ) : data === undefined ? (
        <p className="text-muted-foreground text-sm">Carregando…</p>
      ) : data === null ? (
        <Card>
          <CardContent className="py-8 text-center text-muted-foreground text-sm">
            Ainda não há dados da Lightspeed para este bar, ou você não tem
            acesso aos relatórios.
          </CardContent>
        </Card>
      ) : (
        <>
          <Body company={company} data={data} money={money} period={mode} />
          <TableoReservations
            company={company}
            day={range.from === range.to ? range.from : today}
          />
        </>
      )}
    </div>
  );
}

/** Period presets, arrows to move a period back/forward, custom dates. */
export function RangeBar({
  preset,
  range,
  today,
  onPreset,
  onStep,
  onCustom,
}: {
  preset: Preset;
  range: DayRange;
  today: string;
  onPreset: (p: Preset) => void;
  onStep: (dir: 1 | -1) => void;
  onCustom: (r: DayRange) => void;
}) {
  return (
    <div className="flex flex-wrap items-center gap-2">
      <Select
        items={PRESETS.map((p) => ({ value: p.id, label: p.label }))}
        onValueChange={(v) => onPreset(v as Preset)}
        value={preset}
      >
        <SelectTrigger className="min-w-40" size="sm">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {PRESETS.map((p) => (
            <SelectItem key={p.id} value={p.id}>
              {p.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      <div className="flex items-center gap-1">
        <Button
          aria-label="Período anterior"
          onClick={() => onStep(-1)}
          size="icon-sm"
          variant="outline"
        >
          ‹
        </Button>
        <Button
          aria-label="Próximo período"
          disabled={range.to >= today}
          onClick={() => onStep(1)}
          size="icon-sm"
          variant="outline"
        >
          ›
        </Button>
      </div>
      <div className="flex items-center gap-1.5 text-sm">
        <input
          aria-label="De"
          className="h-8 rounded-md border bg-background px-2 text-sm"
          max={range.to}
          onChange={(e) =>
            e.target.value && onCustom({ from: e.target.value, to: range.to })
          }
          type="date"
          value={range.from}
        />
        <span className="text-muted-foreground">até</span>
        <input
          aria-label="Até"
          className="h-8 rounded-md border bg-background px-2 text-sm"
          max={today}
          min={range.from}
          onChange={(e) =>
            e.target.value && onCustom({ from: range.from, to: e.target.value })
          }
          type="date"
          value={range.to}
        />
      </div>
    </div>
  );
}

function SyncBadge({ sync }: { sync: Overview["sync"] }) {
  if (sync.needsLogin) {
    return (
      <Badge variant="destructive">
        Sessão da Lightspeed expirou: entrar de novo
      </Badge>
    );
  }
  const stale = !sync.lastOk || Date.now() - sync.lastOk > 20 * 60_000;
  return (
    <Badge
      className="gap-1.5"
      title={sync.error ?? undefined}
      variant="outline"
    >
      <span
        className={cn(
          "size-1.5 rounded-full",
          stale ? "bg-amber-500" : "animate-pulse bg-success"
        )}
      />
      {sync.lastOk ? `Atualizado ${ago(sync.lastOk)}` : "Sincronizando…"}
    </Badge>
  );
}

type Point = {
  date: Date;
  label: string;
  gross: number;
  net: number;
  orders: number;
  covers: number;
};

function chartSeries(data: Overview, period: Period): Point[] {
  if (period === "today" || period === "yesterday") {
    const hours = (data.reports.hours?.data as Row[] | undefined) ?? [];
    return hours
      .filter((h) => n(h.gross) || n(h.orders))
      .map((h) => {
        const date = new Date(String(h.at));
        const hh = date.toLocaleTimeString(appLocale(), {
          hour: "2-digit",
          hour12: false,
          timeZone: "Europe/Malta",
        });
        return {
          date,
          label: `${hh.slice(0, 2)}h`,
          gross: n(h.gross) / 100,
          net: n(h.net) / 100,
          orders: n(h.orders),
          covers: n(h.covers),
        };
      });
  }
  if (period === "year") {
    return byMonth(data.days);
  }
  return data.days.map((d) => ({
    date: dayDate(d.day),
    label: label(d.day),
    gross: d.gross / 100,
    net: d.net / 100,
    orders: d.orders,
    covers: d.covers,
  }));
}

function Body({
  company,
  data,
  money,
  period,
}: {
  company: string;
  data: Overview;
  money: Money;
  period: Period;
}) {
  const t = sum(data.days);
  const p = sum(data.prevDays);
  const showTrend = period !== "today";
  const lastDay = data.days.at(-1);
  const firstDay = data.days[0];
  const series = chartSeries(data, period);
  const spark = series.length > 2 ? series : undefined;

  const avgOrder = t.orders ? t.gross / t.orders : 0;
  const avgCover = t.covers ? t.grossWithCovers / t.covers : 0;
  const pAvgOrder = p.orders ? p.gross / p.orders : 0;
  const pAvgCover = p.covers ? p.grossWithCovers / p.covers : 0;
  const staffHours =
    data.days.reduce((a, d) => a + (d.staffMinutes ?? 0), 0) / 60;
  const pStaffHours =
    data.prevDays.reduce((a, d) => a + (d.staffMinutes ?? 0), 0) / 60;
  const perHour = staffHours ? t.gross / staffHours : 0;
  const pPerHour = pStaffHours ? p.gross / pStaffHours : 0;
  const openNow =
    period === "today" && lastDay
      ? Math.max(0, lastDay.total - lastDay.paid)
      : 0;
  const vs = period === "yesterday" ? "vs. mesmo dia da semana passada" : "";

  return (
    <>
      <section className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <KpiCard
          dataKey="gross"
          formatOptions={money.options}
          icon="IconCoins"
          label="Com IVA, antes de descontos"
          series={spark}
          title="Vendas brutas"
          trend={showTrend ? pct(t.gross, p.gross) : undefined}
          value={t.gross / 100}
        />
        <KpiCard
          color="var(--kpi-2)"
          dataKey="net"
          formatOptions={money.options}
          icon="IconBank"
          label="Sem IVA, descontos e cortesias"
          series={spark}
          title="Vendas líquidas"
          trend={showTrend ? pct(t.net, p.net) : undefined}
          value={t.net / 100}
        />
        <KpiCard
          color="var(--kpi-3)"
          dataKey="orders"
          icon="IconReceiptBill"
          label={`${t.ordersNoCovers} sem cover`}
          series={spark}
          title="Pedidos"
          trend={showTrend ? pct(t.orders, p.orders) : undefined}
          value={t.orders}
        />
        <KpiCard
          dataKey="covers"
          icon="IconUserGroup"
          label="Pessoas atendidas"
          series={spark}
          title="Covers"
          trend={showTrend ? pct(t.covers, p.covers) : undefined}
          value={t.covers}
        />
      </section>

      <section className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <MiniStat
          hint="bruto por pedido"
          title="Média por pedido"
          trend={showTrend ? pct(avgOrder, pAvgOrder) : undefined}
          value={money.fmt(avgOrder)}
        />
        <MiniStat
          hint="bruto por cover"
          title="Média por cover"
          trend={showTrend ? pct(avgCover, pAvgCover) : undefined}
          value={money.fmt(avgCover)}
        />
        <MiniStat
          hint={
            staffHours
              ? `${Math.round(staffHours)} h trabalhadas`
              : "horas ainda não fechadas"
          }
          title="Vendas por hora de equipe"
          trend={showTrend && staffHours ? pct(perHour, pPerHour) : undefined}
          value={staffHours ? money.fmt(perHour) : "—"}
        />
        {period === "today" ? (
          <MiniStat
            hint="pedidos ainda não pagos"
            title="Em aberto agora"
            value={money.fmt(openNow)}
          />
        ) : (
          <MiniStat
            hint={`${lastDay?.eodUnpaidChecks ?? 0} pedidos no fim do período`}
            title="Não liquidadas"
            value={money.fmt(lastDay?.eodUnpaid ?? 0)}
          />
        )}
      </section>

      <section className="grid gap-4 xl:grid-cols-3">
        <ChartCard
          className="xl:col-span-2"
          description={
            period === "today" || period === "yesterday"
              ? "Vendas brutas por hora"
              : period === "year"
                ? "Vendas brutas por mês"
                : "Vendas brutas por dia"
          }
          title="Vendas"
        >
          {series.length ? (
            <BarChart aspectRatio="2 / 1" data={series} xDataKey="label">
              <Grid horizontal />
              <Bar dataKey="gross" fill="var(--chart-1)" lineCap={4} />
              <BarXAxis maxLabels={7} />
              <ChartTooltip
                rows={(r) => [
                  {
                    color: "var(--chart-1)",
                    label: "Brutas",
                    value: money.fmt(n(r.gross) * 100),
                  },
                  {
                    color: "var(--chart-3)",
                    label: "Líquidas",
                    value: money.fmt(n(r.net) * 100),
                  },
                  {
                    color: "var(--chart-4)",
                    label: "Pedidos",
                    value: String(n(r.orders)),
                  },
                ]}
                showCrosshair={false}
              />
            </BarChart>
          ) : (
            <Empty />
          )}
        </ChartCard>

        <ChartCard
          description="Como no Resumo de vendas da Lightspeed"
          title="Resumo de vendas"
        >
          <Lines
            rows={[
              ["Vendas brutas", money.fmt(t.gross), true],
              ["Cortesias", money.fmt(-t.comps)],
              ["Descontos", money.fmt(-t.discounts)],
              ["Vendas", money.fmt(t.gross - t.comps - t.discounts), true],
              ["Impostos", money.fmt(-t.taxes)],
              ["Vendas líquidas", money.fmt(t.net), true],
              ["Reembolsos", money.fmt(t.refunds)],
              ["Perdas", money.fmt(t.losses)],
              ["Anulações (voids)", money.fmt(t.voids)],
              ["Gorjetas recolhidas", money.fmt(t.tips)],
              ["Taxas de serviço", money.fmt(t.surcharges)],
              ["Não liquidadas no início", money.fmt(firstDay?.sodUnpaid ?? 0)],
              ["Não liquidadas no fim", money.fmt(lastDay?.eodUnpaid ?? 0)],
            ]}
          />
        </ChartCard>
      </section>

      <section className="grid gap-4 lg:grid-cols-2 xl:grid-cols-3">
        <ChartCard
          description="Pedidos já fechados, por forma de pagamento"
          title="Pagamentos"
        >
          <Bars
            items={((data.reports.payments?.data as Row[] | null) ?? []).map(
              (x) => ({
                name: String(x.name || x.code || "—"),
                value: n(x.total),
                note: `${n(x.guest_checks)} pedidos`,
              })
            )}
            money={money}
          />
        </ChartCard>
        <ChartCard
          description="Grupos contabilísticos, pedidos já fechados"
          title="Por grupo"
        >
          <Bars
            items={((data.reports.groups?.data as Row[] | null) ?? []).map(
              (x) => ({
                name: String(x.product_group_name || "—"),
                value: n(x.gross_sales),
                note: `líquido ${money.short(n(x.net_sales))}`,
              })
            )}
            money={money}
          />
        </ChartCard>
        <ChartCard
          description="Por quantidade vendida no período"
          title="Mais vendidos"
        >
          <TopItems
            items={(data.reports.items?.data as Row[] | undefined) ?? []}
            money={money}
          />
        </ChartCard>
      </section>

      <section className="grid gap-4 lg:grid-cols-2 xl:grid-cols-3">
        <ChartCard
          description="Cortesias, descontos e anulações por motivo"
          title="Reduções"
        >
          <Reductions
            data={data.reports.reductions?.data as Row | null | undefined}
            money={money}
          />
        </ChartCard>
        <ChartCard
          description="Perfis de pedido, pedidos já fechados"
          title="Perfis"
        >
          <Bars
            items={((data.reports.profiles?.data as Row[] | null) ?? []).map(
              (x) => ({
                name: profileName(x, data.config.profiles),
                value: n(x.gross_sales),
                note: `${n(x.guest_checks)} pedidos · ${n(x.covers)} covers`,
              })
            )}
            money={money}
          />
        </ChartCard>
        <ChartCard
          description="Imposto por taxa, pedidos já fechados"
          title="IVA por taxa"
        >
          <Bars
            items={((data.reports.taxes?.data as Row[] | null) ?? []).map(
              (x) => ({
                name: taxName(x, data.config.taxes),
                value: n(x.total),
                note: `${n(x.guest_checks)} pedidos`,
              })
            )}
            money={money}
          />
        </ChartCard>
      </section>

      <section className="grid gap-4 lg:grid-cols-2 xl:grid-cols-3">
        <ChartCard
          description="Média de vendas brutas por dia da semana"
          title="Dia da semana"
        >
          <Bars
            items={((data.reports.dow?.data as Row[] | undefined) ?? [])
              .slice()
              .sort((a, b) => n(a.day_of_week) - n(b.day_of_week))
              .map((x) => ({
                name: weekdayName((n(x.day_of_week) + 1) % 7),
                value: n(x.trading_day_count)
                  ? n(x.total_gross_sales) / n(x.trading_day_count)
                  : 0,
                note: `${n(x.total_transactions)} pedidos`,
              }))}
            money={money}
            sorted={false}
          />
        </ChartCard>
        <ChartCard
          description="Vendas brutas somadas por hora do dia"
          title="Por hora"
        >
          <Bars
            items={byHour((data.reports.tod?.data as Row[] | undefined) ?? [])}
            money={money}
            sorted={false}
          />
        </ChartCard>
        <ChartCard
          description="Pedidos, vendas e média por turno"
          title="Turnos"
        >
          <Shifts
            data={data.reports.shifts?.data as Row | undefined}
            money={money}
          />
        </ChartCard>
      </section>

      <ChartCard
        description="Quantidade e valores de cada produto, como no Products report da Lightspeed"
        title="Vendas por produto"
      >
        <ProductSales
          company={company}
          fmt={money.fmt}
          from={data.range?.from ?? ""}
          to={data.range?.to ?? ""}
        />
      </ChartCard>

      <section className="grid gap-4 xl:grid-cols-3">
        <ChartCard
          className="xl:col-span-2"
          description="Vendas, pedidos e horas por funcionário (Staff performance)"
          title="Equipe"
        >
          <a
            className="mb-2 inline-block text-sm underline underline-offset-2"
            href={`${BASE}/staff/`}
          >
            Abrir staff report completo ›
          </a>
          <Staff
            config={data.config.staff}
            data={data.reports.staff?.data as Row[] | undefined}
            money={money}
          />
        </ChartCard>
        <ChartCard
          description="Tempo das mesas, do Tempo da Lightspeed"
          title="Serviço"
        >
          {period === "today" || period === "yesterday" ? (
            <Service
              data={data.reports.tempo?.data as Tempo | null | undefined}
            />
          ) : (
            <p className="py-6 text-center text-muted-foreground text-sm">
              Disponível em Hoje e Ontem.
            </p>
          )}
        </ChartCard>
      </section>
      {vs ? (
        <p className="text-muted-foreground text-xs">
          As variações de Ontem comparam com o mesmo dia da semana passada.
        </p>
      ) : null}
      <GoogleReviews
        bars={[{ company, name: data.sync.location?.name ?? company }]}
      />
    </>
  );
}

function byMonth(days: Day[]): Point[] {
  const m = new Map<string, Point>();
  for (const d of days) {
    const k = d.day.slice(0, 7);
    const cur = m.get(k) ?? {
      date: dayDate(`${k}-01`),
      label: monthName(Number(k.slice(5, 7)) - 1),
      gross: 0,
      net: 0,
      orders: 0,
      covers: 0,
    };
    cur.gross += d.gross / 100;
    cur.net += d.net / 100;
    cur.orders += d.orders;
    cur.covers += d.covers;
    m.set(k, cur);
  }
  return [...m.values()];
}

function byHour(rows: Row[]) {
  const h = new Map<number, { value: number; orders: number }>();
  for (const r of rows) {
    const k = n(r.hour);
    const cur = h.get(k) ?? { value: 0, orders: 0 };
    cur.value += n(r.total_gross_sales);
    cur.orders += n(r.total_guest_checks);
    h.set(k, cur);
  }
  return [...h.entries()]
    .filter(([, v]) => v.value > 0)
    .sort((a, b) => a[0] - b[0])
    .map(([k, v]) => ({
      name: `${String(k % 24).padStart(2, "0")}h`,
      value: v.value,
      note: `${v.orders} pedidos`,
    }));
}

function profileName(x: Row, config: unknown) {
  if (x.id === "NONE") {
    return "Sem perfil";
  }
  const c = (config as { id: number; name: string }[] | undefined)?.find(
    (p) => String(p.id) === String(x.id)
  );
  return String(x.name || c?.name || x.id);
}

function taxName(x: Row, config: unknown) {
  const c = (config as { id: number; code: string }[] | undefined)?.find(
    (p) => String(p.id) === String(x.id)
  );
  const code = String(x.name || x.code || c?.code || x.id);
  return code.replace(/^VAT(\d+)$/, "IVA $1%");
}

function MiniStat({
  title,
  value,
  hint,
  trend,
}: {
  title: string;
  value: string;
  hint: string;
  trend?: number;
}) {
  return (
    <Card className="gap-1 px-4 py-3">
      <span className="text-muted-foreground text-xs">{title}</span>
      <span className="font-semibold text-lg tabular-nums leading-tight">
        {value}
      </span>
      <span className="flex flex-wrap items-center gap-x-1.5 text-muted-foreground text-xs">
        {trend === undefined ? null : (
          <span
            className={cn(
              "font-medium",
              trend >= 0 ? "text-success" : "text-destructive"
            )}
          >
            {trend >= 0 ? "+" : ""}
            {trend}%
          </span>
        )}
        {hint}
      </span>
    </Card>
  );
}

function Lines({ rows }: { rows: [string, string, boolean?][] }) {
  return (
    <dl className="flex flex-col text-sm">
      {rows.map(([k, v, strong]) => (
        <div
          className={cn(
            "flex items-baseline justify-between gap-3 border-b py-1.5 last:border-b-0",
            strong ? "font-medium" : "text-muted-foreground"
          )}
          key={k}
        >
          <dt>{k}</dt>
          <dd className={cn("tabular-nums", strong && "text-foreground")}>
            {v}
          </dd>
        </div>
      ))}
    </dl>
  );
}

function Empty() {
  return (
    <p className="py-6 text-center text-muted-foreground text-sm">
      Sem movimento neste período.
    </p>
  );
}

function Bars({
  items,
  money,
  sorted = true,
}: {
  items: { name: string; value: number; note?: string }[];
  money: Money;
  sorted?: boolean;
}) {
  const list = (
    sorted ? [...items].sort((a, b) => b.value - a.value) : items
  ).filter((i) => i.value !== 0);
  if (!list.length) {
    return <Empty />;
  }
  const total = list.reduce((a, i) => a + i.value, 0);
  const max = Math.max(...list.map((i) => i.value));
  return (
    <ul className="flex flex-col gap-2.5">
      {list.map((i) => (
        <li className="flex flex-col gap-1" key={i.name}>
          <div className="flex items-baseline justify-between gap-3 text-sm">
            <span className="truncate">{i.name}</span>
            <span className="shrink-0 tabular-nums">
              {money.fmt(i.value)}
              {sorted && total ? (
                <span className="ml-1.5 text-muted-foreground text-xs">
                  {Math.round((i.value / total) * 100)}%
                </span>
              ) : null}
            </span>
          </div>
          <div className="h-1.5 overflow-hidden rounded-full bg-muted">
            <div
              className="h-full rounded-full bg-chart-1"
              style={{ width: `${max ? (i.value / max) * 100 : 0}%` }}
            />
          </div>
          {i.note ? (
            <span className="text-muted-foreground text-xs">{i.note}</span>
          ) : null}
        </li>
      ))}
    </ul>
  );
}

function TopItems({ items, money }: { items: Row[]; money: Money }) {
  const list = [...items]
    .sort((a, b) => n(b.total_sold) - n(a.total_sold))
    .slice(0, 10);
  if (!list.length) {
    return <Empty />;
  }
  return (
    <ol className="flex flex-col">
      {list.map((i, k) => (
        <li
          className="flex items-center gap-3 border-b py-2 text-sm last:border-b-0"
          key={String(i.item_id)}
        >
          <span className="w-5 shrink-0 text-muted-foreground tabular-nums">
            {k + 1}
          </span>
          <span className="min-w-0 flex-1 truncate">{String(i.item_name)}</span>
          <span className="shrink-0 text-muted-foreground tabular-nums">
            {n(i.total_sold)}×
          </span>
          <span className="w-24 shrink-0 text-right tabular-nums">
            {money.fmt(n(i.total_gross_sales))}
          </span>
        </li>
      ))}
    </ol>
  );
}

function Reductions({
  data,
  money,
}: {
  data: Row | null | undefined;
  money: Money;
}) {
  const groups: [string, string][] = [
    ["comps", "Cortesias"],
    ["discounts", "Descontos"],
    ["voids", "Anulações"],
    ["refunds", "Reembolsos"],
    ["losses", "Perdas"],
  ];
  const blocks = groups
    .map(([k, name]) => {
      const g =
        (data?.[k] as
          | { items?: Row[]; total_reduction?: number }
          | undefined) ?? {};
      return { name, total: n(g.total_reduction), items: g.items ?? [] };
    })
    .filter((b) => b.total);
  if (!blocks.length) {
    return <Empty />;
  }
  return (
    <div className="flex flex-col gap-3 text-sm">
      {blocks.map((b) => (
        <div key={b.name}>
          <div className="flex justify-between font-medium">
            <span>{b.name}</span>
            <span className="tabular-nums">{money.fmt(b.total)}</span>
          </div>
          <ul className="mt-1 flex flex-col gap-0.5 text-muted-foreground">
            {b.items.map((i) => {
              const desc = String(i.description ?? "").trim();
              const ref = String(i.reference ?? "").trim();
              return (
                <li
                  className="flex justify-between gap-3"
                  key={`${ref}-${desc}`}
                >
                  <span className="truncate">
                    {ref && ref !== desc ? `${desc} · ${ref}` : desc}
                  </span>
                  <span className="shrink-0 tabular-nums">
                    {money.fmt(n(i.total_reduction))}
                  </span>
                </li>
              );
            })}
          </ul>
        </div>
      ))}
    </div>
  );
}

function Shifts({ data, money }: { data: Row | undefined; money: Money }) {
  const rows = ((data?.items as Row[] | undefined) ?? [])
    .flatMap((it) =>
      ((it.totals as Row[] | undefined) ?? []).map((s) => ({
        day: String(it.business_day_from ?? ""),
        to: String(it.business_day_to ?? ""),
        name: String(s.name || s.title || ""),
        orders: n(s.guest_checks),
        gross: n(s.gross_sales),
        avg: n(s.gross_order_average),
      }))
    )
    .filter((r) => r.orders || r.gross)
    .reverse();
  if (!rows.length) {
    return <Empty />;
  }
  return (
    <div className="max-h-80 overflow-auto">
      <table className="w-full text-sm">
        <thead className="text-muted-foreground text-xs">
          <tr>
            <th className="py-1 text-left font-normal">Turno</th>
            <th className="py-1 text-right font-normal">Pedidos</th>
            <th className="py-1 text-right font-normal">Vendas</th>
            <th className="py-1 text-right font-normal">Média</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr className="border-t" key={`${r.day}-${r.to}-${r.name}`}>
              <td className="py-1.5">
                {r.day === r.to || !r.to
                  ? label(r.day)
                  : `${label(r.day)}–${label(r.to)}`}
                {r.name ? (
                  <span className="text-muted-foreground"> · {r.name}</span>
                ) : null}
              </td>
              <td className="py-1.5 text-right tabular-nums">{r.orders}</td>
              <td className="py-1.5 text-right tabular-nums">
                {money.short(r.gross)}
              </td>
              <td className="py-1.5 text-right tabular-nums">
                {money.fmt(r.avg)}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/* ----------------------------- all the bars ------------------------------ */

type AllBar = {
  company: string;
  name: string;
  currency: string;
  lastOk: number | null;
  needsLogin: boolean;
  range: { from: string; to: string };
  days: Day[];
  prevDays: Day[];
};

function AllBars({
  bars,
  money,
  period,
}: {
  bars: AllBar[] | null | undefined;
  money: Money;
  period: Period;
}) {
  if (bars === undefined) {
    return <p className="text-muted-foreground text-sm">Carregando…</p>;
  }
  if (!bars?.length) {
    return <Empty />;
  }
  const rows = bars.map((b) => ({ ...b, t: sum(b.days), p: sum(b.prevDays) }));
  const t = sum(bars.flatMap((b) => b.days));
  const p = sum(bars.flatMap((b) => b.prevDays));
  const showTrend = period !== "today";
  return (
    <>
      <section className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <KpiCard
          formatOptions={money.options}
          icon="IconCoins"
          label="Todos os bares"
          title="Vendas brutas"
          trend={showTrend ? pct(t.gross, p.gross) : undefined}
          value={t.gross / 100}
        />
        <KpiCard
          color="var(--kpi-2)"
          formatOptions={money.options}
          icon="IconBank"
          label="Todos os bares"
          title="Vendas líquidas"
          trend={showTrend ? pct(t.net, p.net) : undefined}
          value={t.net / 100}
        />
        <KpiCard
          color="var(--kpi-3)"
          icon="IconReceiptBill"
          label="Todos os bares"
          title="Pedidos"
          trend={showTrend ? pct(t.orders, p.orders) : undefined}
          value={t.orders}
        />
        <KpiCard
          icon="IconUserGroup"
          label="Todos os bares"
          title="Covers"
          trend={showTrend ? pct(t.covers, p.covers) : undefined}
          value={t.covers}
        />
      </section>
      <section className="grid gap-4 xl:grid-cols-3">
        <ChartCard
          className="xl:col-span-2"
          description="Lado a lado, no mesmo período"
          title="Comparativo dos bares"
        >
          <div className="overflow-x-auto">
            <table className="w-full min-w-[520px] text-sm">
              <thead className="text-muted-foreground text-xs">
                <tr>
                  <th className="py-1 text-left font-normal">Bar</th>
                  <th className="py-1 text-right font-normal">Brutas</th>
                  <th className="py-1 text-right font-normal">Líquidas</th>
                  <th className="py-1 text-right font-normal">Pedidos</th>
                  <th className="py-1 text-right font-normal">Covers</th>
                  <th className="py-1 text-right font-normal">Média</th>
                  <th className="py-1 text-right font-normal">Variação</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => {
                  const tr = showTrend ? pct(r.t.gross, r.p.gross) : undefined;
                  return (
                    <tr className="border-t" key={r.company}>
                      <td className="py-1.5">
                        {r.name}
                        {r.needsLogin ? (
                          <span className="ml-1.5 text-destructive text-xs">
                            sessão expirou
                          </span>
                        ) : null}
                      </td>
                      <td className="py-1.5 text-right tabular-nums">
                        {money.short(r.t.gross)}
                      </td>
                      <td className="py-1.5 text-right tabular-nums">
                        {money.short(r.t.net)}
                      </td>
                      <td className="py-1.5 text-right tabular-nums">
                        {r.t.orders}
                      </td>
                      <td className="py-1.5 text-right tabular-nums">
                        {r.t.covers}
                      </td>
                      <td className="py-1.5 text-right tabular-nums">
                        {money.fmt(r.t.orders ? r.t.gross / r.t.orders : 0)}
                      </td>
                      <td
                        className={cn(
                          "py-1.5 text-right tabular-nums",
                          tr === undefined
                            ? "text-muted-foreground"
                            : tr >= 0
                              ? "text-success"
                              : "text-destructive"
                        )}
                      >
                        {tr === undefined ? "—" : `${tr >= 0 ? "+" : ""}${tr}%`}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </ChartCard>
        <ChartCard description="Participação nas vendas brutas" title="Por bar">
          <Bars
            items={rows.map((r) => ({
              name: r.name,
              value: r.t.gross,
              note: `${r.t.orders} pedidos · ${r.t.covers} covers`,
            }))}
            money={money}
          />
        </ChartCard>
      </section>
      <GoogleReviews
        bars={bars.map((b) => ({ company: b.company, name: b.name }))}
      />
    </>
  );
}

/* --------------------------------- staff --------------------------------- */

function Staff({
  data,
  config,
  money,
}: {
  data: Row[] | undefined;
  config: unknown;
  money: Money;
}) {
  const names = new Map(
    ((config as { id: string; name: string }[] | undefined) ?? []).map((s) => [
      String(s.id),
      s.name,
    ])
  );
  const rows = [...(data ?? [])]
    .map((s) => ({
      id: String(s.id),
      name: names.get(String(s.id)) || String(s.title || s.id),
      gross: n(s.gross),
      orders: n(s.orders),
      covers: n(s.covers),
      hours: n(s.minutes) / 60,
      reductions: n(s.comps) + n(s.discounts) + n(s.voids),
    }))
    .sort((a, b) => b.gross - a.gross);
  if (!rows.length) {
    return <Empty />;
  }
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[560px] text-sm">
        <thead className="text-muted-foreground text-xs">
          <tr>
            <th className="py-1 text-left font-normal">Funcionário</th>
            <th className="py-1 text-right font-normal">Vendas</th>
            <th className="py-1 text-right font-normal">Pedidos</th>
            <th className="py-1 text-right font-normal">Média</th>
            <th className="py-1 text-right font-normal">Horas</th>
            <th className="py-1 text-right font-normal">Por hora</th>
            <th
              className="py-1 text-right font-normal"
              title="Cortesias, descontos e anulações"
            >
              Reduções
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr className="border-t" key={r.id}>
              <td className="py-1.5">{r.name}</td>
              <td className="py-1.5 text-right tabular-nums">
                {money.short(r.gross)}
              </td>
              <td className="py-1.5 text-right tabular-nums">{r.orders}</td>
              <td className="py-1.5 text-right tabular-nums">
                {money.fmt(r.orders ? r.gross / r.orders : 0)}
              </td>
              <td className="py-1.5 text-right tabular-nums">
                {r.hours ? r.hours.toFixed(1) : "—"}
              </td>
              <td className="py-1.5 text-right tabular-nums">
                {r.hours ? money.short(r.gross / r.hours) : "—"}
              </td>
              <td className="py-1.5 text-right text-muted-foreground tabular-nums">
                {money.short(r.reductions)}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/* -------------------------------- service -------------------------------- */

type Metric = { value: number; comparison?: number } | null;
type Tempo = {
  avgTurn: Metric;
  betweenTurns: Metric;
  occupied: Metric;
  empty: Metric;
  emptiest: { table: string; seconds: number }[];
  delays: {
    stage: string;
    seconds: number;
    expected: number;
    table: string;
    at: string;
  }[];
  orders: {
    table: string;
    area: string;
    covers: number;
    amount: number;
    minutes: number | null;
  }[];
};

const mins = (sec: number) => {
  const m = Math.round(Math.abs(sec) / 60);
  return m >= 60 ? `${Math.floor(m / 60)} h ${m % 60} min` : `${m} min`;
};

function Service({ data }: { data: Tempo | null | undefined }) {
  if (!data) {
    return (
      <p className="py-6 text-center text-muted-foreground text-sm">
        Sem dados do Tempo para este dia.
      </p>
    );
  }
  const delta = (m: Metric, fasterIsGood = true) => {
    if (!m?.comparison) {
      return null;
    }
    const good = fasterIsGood ? m.comparison < 0 : m.comparison > 0;
    return (
      <span
        className={cn("text-xs", good ? "text-success" : "text-destructive")}
      >
        {mins(m.comparison)} {m.comparison < 0 ? "a menos" : "a mais"} que na
        semana passada
      </span>
    );
  };
  const areas = new Map<
    string,
    { n: number; minutes: number; covers: number }
  >();
  for (const o of data.orders) {
    if (o.minutes === null) {
      continue;
    }
    const k = o.area || "Mesas";
    const a = areas.get(k) ?? { n: 0, minutes: 0, covers: 0 };
    a.n++;
    a.minutes += o.minutes;
    a.covers += o.covers;
    areas.set(k, a);
  }
  return (
    <div className="flex flex-col gap-3 text-sm">
      <div className="grid grid-cols-2 gap-3">
        <div className="flex flex-col">
          <span className="text-muted-foreground text-xs">
            Tempo médio na mesa
          </span>
          <span className="font-semibold text-lg">
            {data.avgTurn ? mins(data.avgTurn.value) : "—"}
          </span>
          {delta(data.avgTurn)}
        </div>
        <div className="flex flex-col">
          <span className="text-muted-foreground text-xs">
            Até os próximos clientes
          </span>
          <span className="font-semibold text-lg">
            {data.betweenTurns ? mins(data.betweenTurns.value) : "—"}
          </span>
          {delta(data.betweenTurns)}
        </div>
      </div>
      {areas.size ? (
        <div>
          <span className="text-muted-foreground text-xs">Por área</span>
          <ul className="mt-1 flex flex-col gap-0.5">
            {[...areas.entries()].map(([k, a]) => (
              <li className="flex justify-between gap-3" key={k}>
                <span>{k}</span>
                <span className="tabular-nums">
                  {a.n} mesas · {mins((a.minutes / a.n) * 60)} em média
                </span>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
      {data.delays.length ? (
        <div>
          <span className="text-muted-foreground text-xs">Maiores atrasos</span>
          <ul className="mt-1 flex flex-col gap-0.5">
            {[...data.delays]
              .sort((a, b) => b.seconds - b.expected - (a.seconds - a.expected))
              .slice(0, 4)
              .map((d) => (
                <li
                  className="flex justify-between gap-3"
                  key={`${d.table}-${d.at}`}
                >
                  <span className="truncate">
                    {d.table || "Mesa"} ·{" "}
                    {new Date(d.at).toLocaleTimeString(appLocale(), {
                      hour: "2-digit",
                      minute: "2-digit",
                      timeZone: "Europe/Malta",
                    })}
                  </span>
                  <span className="shrink-0 text-destructive tabular-nums">
                    +{mins(d.seconds - d.expected)}
                  </span>
                </li>
              ))}
          </ul>
        </div>
      ) : null}
      {data.emptiest.length ? (
        <div>
          <span className="text-muted-foreground text-xs">
            Mesas mais tempo vazias
          </span>
          <p className="mt-1">
            {data.emptiest
              .slice(0, 5)
              .map((e) => e.table)
              .join(", ")}
          </p>
        </div>
      ) : null}
    </div>
  );
}

/* --------------------------------- logos --------------------------------- */

/** Bars with a logo in /public/brands (VINOMAD also has a dark-theme one). */
const BAR_LOGOS: Record<
  string,
  { light: string; dark?: string; wide?: boolean }
> = {
  vinomad: { light: "/brands/vinomad.png", dark: "/brands/vinomad-dark.png" },
  "the-brew": { light: "/brands/the-brew.png" },
  "ribs-house": { light: "/brands/ribs-house.png", wide: true },
};

/** A bar's logo following the theme (falls back to its name). */
function BarLogo({
  company,
  name,
  className,
}: {
  company: string;
  name: string;
  className?: string;
}) {
  const logo = BAR_LOGOS[company];
  if (!logo) {
    return (
      <span className={cn("font-semibold tracking-tight", className)}>
        {name}
      </span>
    );
  }
  return (
    <>
      {/* biome-ignore lint/performance/noImgElement: small static brand logo */}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        alt={name}
        className={cn(
          "w-auto object-contain",
          logo.dark && "dark:hidden",
          className
        )}
        src={`${BASE}${logo.light}`}
      />
      {logo.dark ? (
        // biome-ignore lint/performance/noImgElement: small static brand logo
        // eslint-disable-next-line @next/next/no-img-element
        <img
          alt={name}
          className={cn("hidden w-auto object-contain dark:block", className)}
          src={`${BASE}${logo.dark}`}
        />
      ) : null}
    </>
  );
}

/** Dashboard header: the bar's logo, or every bar's logo for "Todos os bares". */
function BarLogos({ bars }: { bars: { company: string; name: string }[] }) {
  return (
    // pl-14 on phones: clear of the floating menu button (top left)
    <div className="flex min-w-0 flex-wrap items-center gap-4 pl-14 sm:gap-6 md:pl-0">
      {bars.map((b) => (
        <BarLogo
          className={cn(
            bars.length > 1 ? "h-12 sm:h-14" : "h-16 sm:h-20",
            BAR_LOGOS[b.company]?.wide &&
              (bars.length > 1 ? "max-w-[150px]" : "max-w-[220px]")
          )}
          company={b.company}
          key={b.company}
          name={b.name}
        />
      ))}
    </div>
  );
}

/** One entry of the bar picker: small logo(s) and the name. */
function BarOption({
  company,
  companies,
  label,
}: {
  company: string;
  companies: string[];
  label: string;
}) {
  const list = company === ALL ? companies : [company];
  return (
    <span className="flex min-w-0 items-center gap-2">
      <span className="flex shrink-0 items-center -space-x-1">
        {list.map((c) => (
          <span
            className="flex size-6 items-center justify-center overflow-hidden rounded-full bg-background ring-1 ring-border"
            key={c}
          >
            <BarLogo className="max-h-5 max-w-5" company={c} name="" />
          </span>
        ))}
      </span>
      <span className="truncate">{label}</span>
    </span>
  );
}
