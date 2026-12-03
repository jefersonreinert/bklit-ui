"use client";

import { useEffect, useState } from "react";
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
import { RangeBar } from "./overview-page";
import {
  dayLabel,
  type MirrorSync,
  SyncLine,
  TableoReservations,
  Tile,
} from "./tableo-reservations";

/**
 * Reservations report from the Tableo mirror: any period per bar —
 * covers, bookings, cancellations, no-shows, channels, weekdays, hours,
 * areas, new vs returning guests and Tableo's own monthly insights
 * (countries, comparison with the month before).
 */

const NAMES: Record<string, string> = {
  vinomad: "VINOMAD",
  "the-brew": "The Brew",
  "ribs-house": "Ribs House",
};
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
  const today = businessToday();
  const companies = usePosQuery(api.tbmirror.companies, {}) as
    | string[]
    | null
    | undefined;
  const [company, setCompany] = useState<string>("");
  useEffect(() => {
    const fromUrl = new URLSearchParams(window.location.search).get("company");
    if (!company && companies?.length) {
      setCompany(
        fromUrl && companies.includes(fromUrl) ? fromUrl : (companies[0] ?? "")
      );
    }
  }, [companies, company]);
  const [preset, setPreset] = useState<Preset>("thisMonth");
  const [custom, setCustom] = useState<DayRange | null>(null);
  const range = rangeOf(preset, today, null, custom ?? undefined);
  const data = usePosQuery(api.tbmirror.report, {
    company: company || "vinomad",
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
  const total = s.bookings + s.cancelled + s.noShows;
  const pct = (n: number) =>
    total ? `${Math.round((n / total) * 100)}%` : "—";
  return (
    <div className="space-y-4">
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
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6">
        <Tile label="Pessoas" value={String(s.covers)} />
        <Tile label="Reservas" value={String(s.bookings)} />
        <Tile label="Média por mesa" value={String(s.avgParty || "—")} />
        <Tile
          label="Canceladas"
          sub={`${pct(s.cancelled)} · ${s.cancelledCovers} pessoas`}
          value={String(s.cancelled)}
        />
        <Tile
          label="No-shows"
          sub={`${pct(s.noShows)} · ${s.noShowCovers} pessoas`}
          value={String(s.noShows)}
        />
        <Tile
          label="Clientes que voltaram"
          sub={`${s.firstTime} primeira vez`}
          value={String(s.returning)}
        />
      </div>
      <div className="grid gap-4 lg:grid-cols-2">
        {multiDay ? (
          <Panel title="Pessoas por dia">
            <Bars
              rows={s.byDay.map((d) => ({
                label: dayLabel(d.day, { day: "2-digit", month: "2-digit" }),
                value: d.covers,
              }))}
            />
          </Panel>
        ) : null}
        <Panel title="Canais">
          <Shares
            rows={s.byChannel.map((c) => ({
              label: c.channel,
              value: c.covers,
              sub: `${c.bookings} reservas`,
            }))}
          />
        </Panel>
        {multiDay ? (
          <Panel title="Dia da semana · pessoas">
            <Bars
              rows={s.byWeekday.map((w) => ({
                label: WEEKDAYS[w.weekday] ?? "",
                value: w.covers,
              }))}
            />
          </Panel>
        ) : null}
        <Panel title="Horário · pessoas">
          <Bars
            rows={s.byHour.map((h) => ({
              label: `${String(h.hour).padStart(2, "0")}h`,
              value: h.covers,
            }))}
          />
        </Panel>
        <Panel title="Áreas · pessoas">
          <Shares
            rows={s.byArea.map((a) => ({ label: a.area, value: a.covers }))}
          />
        </Panel>
      </div>
      {data.insights.length ? <Insights months={data.insights} /> : null}
    </div>
  );
}

function Panel({
  title,
  children,
}: {
  title: string;
  children: React.ReactNode;
}) {
  return (
    <Card>
      <CardContent className="space-y-3 p-4">
        <p className="font-medium text-sm">{title}</p>
        {children}
      </CardContent>
    </Card>
  );
}

function Bars({ rows }: { rows: { label: string; value: number }[] }) {
  const max = Math.max(1, ...rows.map((r) => r.value));
  if (!rows.length) {
    return <p className="text-muted-foreground text-sm">Sem reservas.</p>;
  }
  return (
    <div className="flex h-36 items-end gap-1 overflow-x-auto">
      {rows.map((r) => (
        <div
          className="flex min-w-6 flex-1 flex-col items-center gap-1"
          key={r.label}
        >
          <span className="text-[10px] tabular-nums">{r.value}</span>
          <div
            className="w-full rounded-t bg-emerald-500/80"
            style={{ height: `${(r.value / max) * 90}px` }}
          />
          <span className="text-[10px] text-muted-foreground">{r.label}</span>
        </div>
      ))}
    </div>
  );
}

function Shares({
  rows,
}: {
  rows: { label: string; value: number; sub?: string }[];
}) {
  const total = rows.reduce((a, r) => a + r.value, 0) || 1;
  if (!rows.length) {
    return <p className="text-muted-foreground text-sm">Sem reservas.</p>;
  }
  return (
    <ul className="space-y-2 text-sm">
      {rows.map((r) => (
        <li className="space-y-1" key={r.label}>
          <div className="flex justify-between gap-2">
            <span className="truncate">
              {r.label}
              {r.sub ? (
                <span className="ml-1.5 text-muted-foreground text-xs">
                  {r.sub}
                </span>
              ) : null}
            </span>
            <span className="tabular-nums">
              {r.value} · {Math.round((r.value / total) * 100)}%
            </span>
          </div>
          <div className="h-1.5 rounded-full bg-muted">
            <div
              className="h-full rounded-full bg-emerald-500"
              style={{ width: `${(r.value / total) * 100}%` }}
            />
          </div>
        </li>
      ))}
    </ul>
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
    <Card>
      <CardContent className="space-y-3 p-4">
        <p className="font-medium text-sm">
          Booking Insights do Tableo, por mês
        </p>
        <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
          {[...months].reverse().map((m) => {
            const o = m.overview ?? {};
            const d = m.details ?? {};
            return (
              <div
                className="space-y-2 rounded-xl border p-3 text-sm"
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
      </CardContent>
    </Card>
  );
}
