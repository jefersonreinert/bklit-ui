"use client";

import { useEffect, useState } from "react";
import { ChartCard } from "@/components/dashboard/chart-card";
import { Card, CardContent } from "@/components/ui/card";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { api } from "@/convex/_generated/api";
import {
  businessToday,
  type DayRange,
  daysIn,
  type Preset,
  rangeLabel,
  rangeOf,
  stepRange,
} from "@/lib/lightspeed/ranges";
import { usePosQuery } from "@/lib/pos/store";
import type { Summary } from "@/lib/reservations/tableo-mirror";
import { useScopePick } from "@/lib/scope";
import { useVenueNames } from "@/lib/venues";
import { RangeBar } from "./overview-page";
import {
  CoversChart,
  dayLabel,
  type MirrorSync,
  ReservationKpis,
  ShareBars,
  SyncLine,
  TableoReservations,
} from "./tableo-reservations";

/**
 * Reservations report from the Tableo mirror: any period per bar —
 * covers, bookings, cancellations, no-shows, channels, weekdays, hours,
 * areas, new vs returning guests and Tableo's own monthly insights
 * (countries, comparison with the month before).
 */

const WEEKDAYS = ["Seg", "Ter", "Qua", "Qui", "Sex", "Sáb", "Dom"];

interface Insight {
  month: string;
  period?: { label?: string; comparisonName?: string };
  overview?: Record<
    string,
    {
      value?: number;
      previous?: number;
      change?: { percent?: number; direction?: string } | null;
    }
  >;
  details?: {
    countries?: { code: string; name: string; count: number; share: number }[];
    firstTimeVsReturning?: { firstTime: number; returning: number };
    localVsForeign?: { local: number; foreign: number; unknown: number };
  };
}

interface Report {
  sync: MirrorSync;
  summary: Summary;
  truncated: boolean;
  firstDay: string | null;
  insights: Insight[];
}

export function TableoPage() {
  const NAMES = useVenueNames();
  const today = businessToday();
  const companies = usePosQuery(api.tbmirror.companies, {}) as
    | string[]
    | null
    | undefined;
  // The bar chosen at the top of the sidebar; old ?company= links still work
  const [scoped, setCompany] = useScopePick("");
  useEffect(() => {
    const fromUrl = new URLSearchParams(window.location.search).get("company");
    if (fromUrl) {
      setCompany(fromUrl);
    }
  }, [setCompany]);
  const company =
    scoped && companies?.includes(scoped) ? scoped : (companies?.[0] ?? "");
  const [preset, setPreset] = useState<Preset>("thisMonth");
  const [custom, setCustom] = useState<DayRange | null>(null);
  const range = rangeOf(preset, today, null, custom ?? undefined);
  const data = usePosQuery(api.tbmirror.report, {
    company: company || (companies?.[0] ?? ""),
    from: range.from,
    to: range.to,
  }) as Report | null | undefined;

  return (
    <div className="flex flex-col gap-4 md:gap-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-semibold text-2xl tracking-tight">
            Reservas · Tableo
          </h1>
          <p className="text-muted-foreground text-sm">
            {NAMES[company] ?? company} · {rangeLabel(range)} · somente leitura
          </p>
        </div>
        {companies && companies.length > 1 ? (
          <Select
            items={companies.map((c) => ({ value: c, label: NAMES[c] ?? c }))}
            onValueChange={(v) => setCompany(String(v))}
            value={company}
          >
            <SelectTrigger className="min-w-44" size="sm">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {companies.map((c) => (
                <SelectItem key={c} value={c}>
                  {NAMES[c] ?? c}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        ) : null}
      </div>
      <RangeBar
        onCustom={(r) => {
          setCustom(r);
          setPreset("custom");
        }}
        onPreset={(p) => {
          setPreset(p);
          setCustom(null);
        }}
        onStep={(dir) => {
          setCustom(stepRange(range, dir, today));
          setPreset("custom");
        }}
        preset={preset}
        range={range}
        today={today}
      />
      {companies?.length === 0 ? (
        <Card>
          <CardContent className="py-10 text-center text-muted-foreground text-sm">
            Ainda não há reservas do Tableo para os seus bares.
          </CardContent>
        </Card>
      ) : null}
      {company && daysIn(range) === 1 ? (
        <TableoReservations company={company} day={range.from} />
      ) : null}
      {data ? <ReportBody data={data} multiDay={daysIn(range) > 1} /> : null}
    </div>
  );
}

function ReportBody({ data, multiDay }: { data: Report; multiDay: boolean }) {
  const s = data.summary;
  return (
    <div className="flex flex-col gap-4 md:gap-6">
      <SyncLine sync={data.sync} />
      {data.firstDay ? (
        <p className="text-muted-foreground text-xs">
          Histórico no app desde{" "}
          {dayLabel(data.firstDay, {
            day: "2-digit",
            month: "short",
            year: "numeric",
          })}{" "}
          (o restante entra aos poucos, um mês por leitura).
        </p>
      ) : null}
      {multiDay ? <ReservationKpis s={s} /> : null}
      <section className="grid gap-4 xl:grid-cols-3">
        {multiDay ? (
          <ChartCard
            className="xl:col-span-2"
            description="Confirmadas, chegadas e pendentes"
            title="Pessoas por dia"
          >
            <CoversChart
              maxLabels={6}
              rows={s.byDay.map((d) => ({
                label: dayLabel(d.day, { day: "2-digit", month: "2-digit" }),
                covers: d.covers,
                bookings: d.bookings,
              }))}
            />
          </ChartCard>
        ) : null}
        <ChartCard description="Pessoas por canal da reserva" title="Canais">
          <ShareBars
            items={s.byChannel.map((c) => ({
              name: c.channel,
              value: c.covers,
              note: `${c.bookings} reservas`,
            }))}
          />
        </ChartCard>
      </section>
      <section className="grid gap-4 xl:grid-cols-3">
        {multiDay ? (
          <ChartCard
            description="Pessoas em cada dia da semana"
            title="Dia da semana"
          >
            <CoversChart
              rows={s.byWeekday.map((w) => ({
                label: WEEKDAYS[w.weekday] ?? "",
                covers: w.covers,
                bookings: w.bookings,
              }))}
            />
          </ChartCard>
        ) : null}
        <ChartCard
          description="Pessoas pelo horário da reserva"
          title="Horário"
        >
          <CoversChart
            rows={s.byHour.map((h) => ({
              label: `${String(h.hour).padStart(2, "0")}h`,
              covers: h.covers,
            }))}
          />
        </ChartCard>
        <ChartCard description="Pessoas por área do salão" title="Áreas">
          <ShareBars
            items={s.byArea.map((a) => ({ name: a.area, value: a.covers }))}
          />
        </ChartCard>
      </section>
      {data.insights.length ? <Insights months={data.insights} /> : null}
    </div>
  );
}

function change(
  m: { change?: { percent?: number; direction?: string } | null } | undefined
) {
  const c = m?.change;
  if (!c?.percent) {
    return "";
  }
  return ` (${c.direction === "down" ? "−" : "+"}${c.percent}%)`;
}

/** Tableo's own Booking Insights for the months in the period. */
function Insights({ months }: { months: Insight[] }) {
  return (
    <ChartCard
      description="Os números do próprio Tableo, com países e comparação com o mês anterior"
      title="Booking Insights do Tableo"
    >
      <div className="space-y-3">
        <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
          {[...months].reverse().map((m) => {
            const o = m.overview ?? {};
            const d = m.details ?? {};
            return (
              <div
                className="space-y-2 rounded-lg border bg-muted/30 p-3 text-sm"
                key={m.month}
              >
                <p className="font-medium">{m.period?.label ?? m.month}</p>
                <p className="text-muted-foreground text-xs">
                  {o.confirmedBookings?.value ?? 0} reservas
                  {change(o.confirmedBookings)} ·{" "}
                  {o.confirmedCovers?.value ?? 0} pessoas
                  {change(o.confirmedCovers)} · vs{" "}
                  {m.period?.comparisonName ?? "mês anterior"}
                </p>
                <p className="text-muted-foreground text-xs">
                  {o.cancelled?.value ?? 0} canceladas · {o.noShows?.value ?? 0}{" "}
                  no-shows
                  {d.firstTimeVsReturning
                    ? ` · ${d.firstTimeVsReturning.returning} voltaram / ${d.firstTimeVsReturning.firstTime} novos`
                    : ""}
                </p>
                {d.countries?.length ? (
                  <p className="text-xs">
                    {d.countries
                      .slice(0, 5)
                      .map((c) => `${c.name} ${c.share}%`)
                      .join(" · ")}
                  </p>
                ) : null}
              </div>
            );
          })}
        </div>
      </div>
    </ChartCard>
  );
}
