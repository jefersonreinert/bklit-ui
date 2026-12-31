"use client";

import {
  Bar,
  BarChart,
  BarXAxis,
  ChartTooltip,
  Grid,
} from "@bklitui/ui/charts";
import { useEffect, useRef, useState } from "react";
import { ChartCard } from "@/components/dashboard/chart-card";
import { KpiCard } from "@/components/dashboard/kpi-card";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { api } from "@/convex/_generated/api";
import { appLocale } from "@/lib/i18n/locale";
import { businessToday } from "@/lib/lightspeed/ranges";
import { usePosQuery } from "@/lib/pos/store";
import {
  type MirrorBooking,
  type StatusGroup,
  type Summary,
  statusGroup,
} from "@/lib/reservations/tableo-mirror";
import { cn } from "@/lib/utils";
import { ReservationsCalendar } from "./reservations-calendar";
import { ReservationsPrint } from "./reservations-print";

/**
 * Reservations read from Tableo (read-only mirror, convex/tbmirror.ts),
 * drawn with the Dashboard's own pieces (KpiCard, ChartCard and the
 * @bklitui charts), so the user's theme, font, corner radius and chart
 * fill apply here too. A card per reservation with everything Tableo
 * shows about it.
 */

const BASE = process.env.NEXT_PUBLIC_BASE_PATH ?? "";

export interface MirrorSync {
  takenAt: number;
  lastOk: number | null;
  ok: boolean;
  error: string | null;
  billingBlocked: boolean;
  kpis: {
    day: string;
    seats: number;
    covers: number;
    confirmed: number;
    arrived: number;
    waitingList: number;
  } | null;
}

interface Board {
  sync: MirrorSync;
  day: string;
  summary: Summary;
  bookings: MirrorBooking[];
  next: {
    day: string;
    bookings: number;
    covers: number;
    prevCovers: number;
  }[];
  active: number;
}

export const dayLabel = (day: string, opts: Intl.DateTimeFormatOptions) =>
  new Date(`${day}T12:00:00Z`).toLocaleDateString(appLocale(), {
    timeZone: "UTC",
    ...opts,
  });

export function SyncLine({ sync }: { sync: MirrorSync }) {
  if (sync.billingBlocked) {
    return (
      <Card className="border-destructive/40 bg-destructive/5 px-4 py-3 text-sm">
        O Tableo deste bar está bloqueado por faturas em atraso: as reservas não
        atualizam até o pagamento ser feito no Tableo.
      </Card>
    );
  }
  const when = sync.lastOk
    ? new Date(sync.lastOk).toLocaleString(appLocale(), {
        day: "2-digit",
        month: "2-digit",
        hour: "2-digit",
        minute: "2-digit",
      })
    : "—";
  return (
    <p
      className={cn(
        "text-xs",
        sync.ok ? "text-muted-foreground" : "text-destructive"
      )}
    >
      Tableo · somente leitura · atualizado {when}
      {sync.ok ? "" : ` · última leitura falhou: ${sync.error ?? ""}`}
    </p>
  );
}

/** A small number card, as MiniStat on the Dashboard. */
export function Stat({
  title,
  value,
  hint,
}: {
  title: string;
  value: string;
  hint?: string;
}) {
  return (
    <Card className="gap-1 px-4 py-3">
      <span className="text-muted-foreground text-xs">{title}</span>
      <span className="font-semibold text-lg tabular-nums leading-tight">
        {value}
      </span>
      {hint ? (
        <span className="text-muted-foreground text-xs">{hint}</span>
      ) : null}
    </Card>
  );
}

/** Day numbers as the Dashboard's KPI cards. */
export function ReservationKpis({ s, seats }: { s: Summary; seats?: number }) {
  const total = s.bookings + s.cancelled + s.noShows;
  const pct = (n: number) => (total ? Math.round((n / total) * 100) : 0);
  return (
    <>
      <section className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <KpiCard
          icon="IconUserGroup"
          label={
            seats
              ? `${Math.round((s.covers / seats) * 100)}% de ${seats} lugares`
              : "Confirmadas, chegadas e pendentes"
          }
          title="Pessoas"
          value={s.covers}
        />
        <KpiCard
          color="var(--kpi-2)"
          icon="IconCalendar1"
          label={`${s.avgParty || 0} pessoas por mesa em média`}
          title="Reservas"
          value={s.bookings}
        />
        <KpiCard
          color="var(--kpi-3)"
          icon="IconBookmark"
          label={`${pct(s.cancelled)}% · ${s.cancelledCovers} pessoas`}
          title="Canceladas"
          value={s.cancelled}
        />
        <KpiCard
          color="var(--kpi-4)"
          icon="IconBookmarkCheck"
          label={`${pct(s.noShows)}% · ${s.noShowCovers} pessoas`}
          title="No-shows"
          value={s.noShows}
        />
      </section>
      <section className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat
          hint="aguardando confirmação"
          title="Pendentes"
          value={String(s.pending)}
        />
        <Stat
          hint={`${s.firstTime} primeira vez`}
          title="Clientes que voltaram"
          value={String(s.returning)}
        />
        <Stat
          hint="na lista de espera"
          title="Espera"
          value={String(s.waiting)}
        />
        <Stat
          hint={s.byChannel[0] ? `${s.byChannel[0].covers} pessoas` : "—"}
          title="Canal principal"
          value={s.byChannel[0]?.channel ?? "—"}
        />
      </section>
    </>
  );
}

/** Columns with the Dashboard chart (theme, radius and fill follow). */
export function CoversChart({
  rows,
  label = "Pessoas",
  maxLabels = 7,
}: {
  /** Labels shown under the bars (the rest only in the tooltip). */
  maxLabels?: number;
  rows: { label: string; covers: number; bookings?: number; prev?: number }[];
  label?: string;
}) {
  if (!rows.length) {
    return (
      <p className="py-8 text-center text-muted-foreground text-sm">
        Nenhuma reserva.
      </p>
    );
  }
  const hasPrev = rows.some((r) => r.prev !== undefined);
  return (
    <BarChart aspectRatio="2 / 1" data={rows} xDataKey="label">
      <Grid horizontal />
      {hasPrev ? (
        <Bar dataKey="prev" fill="var(--chart-5)" lineCap={4} />
      ) : null}
      <Bar dataKey="covers" fill="var(--chart-1)" lineCap={4} />
      <BarXAxis maxLabels={maxLabels} />
      <ChartTooltip
        rows={(r) => [
          { color: "var(--chart-1)", label, value: String(r.covers ?? 0) },
          ...(r.bookings === undefined
            ? []
            : [
                {
                  color: "var(--chart-3)",
                  label: "Reservas",
                  value: String(r.bookings),
                },
              ]),
          ...(hasPrev
            ? [
                {
                  color: "var(--chart-5)",
                  label: "Semana passada",
                  value: String(r.prev ?? 0),
                },
              ]
            : []),
        ]}
        showCrosshair={false}
      />
    </BarChart>
  );
}

/** Share bars, as the Dashboard's lists (payments, groups…). */
export function ShareBars({
  items,
}: {
  items: { name: string; value: number; note?: string }[];
}) {
  const list = items.filter((i) => i.value);
  if (!list.length) {
    return (
      <p className="py-8 text-center text-muted-foreground text-sm">
        Nenhuma reserva.
      </p>
    );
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
              {i.value}
              <span className="ml-1.5 text-muted-foreground text-xs">
                {Math.round((i.value / total) * 100)}%
              </span>
            </span>
          </div>
          <div className="h-1.5 overflow-hidden rounded-full bg-muted">
            <div
              className="h-full rounded-full bg-chart-1"
              style={{ width: `${(i.value / max) * 100}%` }}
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

const STATUS_STYLE: Record<StatusGroup, string> = {
  booked: "var(--chart-1)",
  arrived: "var(--chart-2)",
  pending: "var(--chart-4)",
  cancelled: "var(--destructive)",
  noShow: "var(--destructive)",
  waiting: "var(--chart-3)",
};

function Field({ label, value }: { label: string; value: string }) {
  if (!value) {
    return null;
  }
  return (
    <div className="min-w-0">
      <p className="text-muted-foreground text-xs">{label}</p>
      <p className="truncate text-sm">{value}</p>
    </div>
  );
}

const createdText = (ts: number) =>
  ts
    ? new Date(ts).toLocaleString(appLocale(), {
        day: "2-digit",
        month: "2-digit",
        year: "numeric",
        hour: "2-digit",
        minute: "2-digit",
      })
    : "";

/** Everything Tableo shows about one reservation, as a card. */
export function BookingCard({
  b,
  showDate = false,
}: {
  b: MirrorBooking;
  showDate?: boolean;
}) {
  const g = statusGroup(b);
  const out = g === "cancelled" || g === "noShow";
  const color = STATUS_STYLE[g];
  return (
    <Card
      className={cn("gap-3 overflow-hidden px-4 py-4", out && "opacity-70")}
      style={{ borderLeft: `4px solid ${color}` }}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="font-semibold text-2xl tabular-nums leading-none">
            {b.time}
          </p>
          {showDate ? (
            <p className="mt-1 text-muted-foreground text-xs capitalize">
              {dayLabel(b.day, {
                weekday: "short",
                day: "2-digit",
                month: "short",
              })}
            </p>
          ) : null}
        </div>
        <div className="text-right">
          <p className="font-semibold text-2xl tabular-nums leading-none">
            {b.covers}
          </p>
          <p className="mt-1 text-muted-foreground text-xs">
            {b.covers === 1 ? "pessoa" : "pessoas"}
          </p>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-1.5">
        <span className="truncate font-medium text-base">
          {b.guest || "Sem nome"}
        </span>
        <Badge
          className="text-[11px]"
          style={{ backgroundColor: color, color: "var(--background)" }}
        >
          {b.statusLabel || b.status}
        </Badge>
        {b.visits > 1 ? (
          <Badge className="text-[11px]" variant="secondary">
            {b.visits}ª reserva
          </Badge>
        ) : (
          <Badge className="text-[11px]" variant="outline">
            Primeira vez
          </Badge>
        )}
        {b.group ? (
          <Badge className="text-[11px]" variant="outline">
            Grupo
          </Badge>
        ) : null}
        {b.waiting ? (
          <Badge className="text-[11px]" variant="outline">
            Lista de espera
          </Badge>
        ) : null}
      </div>

      <div className="grid grid-cols-2 gap-x-4 gap-y-2 rounded-lg bg-muted/50 p-3">
        <Field label="Área" value={b.area} />
        <Field label="Mesa" value={b.tables.join(", ") || "Sem mesa"} />
        <Field label="Canal" value={b.channel} />
        <Field label="Referência" value={b.ref} />
        <Field label="Reservado em" value={createdText(b.createdTs)} />
      </div>

      {b.comment ? (
        <p className="rounded-lg border px-3 py-2 text-sm italic">
          “{b.comment}”
        </p>
      ) : null}
    </Card>
  );
}

/** Reservation cards in a responsive grid. */
export function BookingCards({
  list,
  showDate = false,
  limit = 0,
}: {
  list: MirrorBooking[];
  showDate?: boolean;
  limit?: number;
}) {
  const [all, setAll] = useState(false);
  const shown = limit && !all ? list.slice(0, limit) : list;
  if (!list.length) {
    return null;
  }
  return (
    <div className="space-y-3">
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        {shown.map((b) => (
          <BookingCard b={b} key={b.tid} showDate={showDate} />
        ))}
      </div>
      {limit && list.length > limit ? (
        <button
          className="text-sm underline underline-offset-2"
          onClick={() => setAll(!all)}
          type="button"
        >
          {all ? "Mostrar menos" : `Ver todas as ${list.length} reservas`}
        </button>
      ) : null}
    </div>
  );
}

/** Dashboard section: the day's reservations of one bar from Tableo. */
export function TableoReservations({
  company,
  day: initial,
}: {
  company: string;
  day: string;
}) {
  const today = businessToday();
  const [day, setDay] = useState(initial);
  const [month, setMonth] = useState(initial.slice(0, 7));
  // Follow the Dashboard's period when it changes
  useEffect(() => {
    setDay(initial);
    setMonth(initial.slice(0, 7));
  }, [initial]);
  const fresh = usePosQuery(api.tbmirror.board, { company, day }) as
    | Board
    | null
    | undefined;
  // Keep showing the last day while the picked one loads (no flicker)
  const last = useRef<Board | null>(null);
  if (fresh) {
    last.current = fresh;
  }
  const data = fresh ?? (fresh === undefined ? last.current : null);
  if (!data) {
    return null;
  }
  const s = data.summary;
  const seats = data.sync.kpis?.day === day ? data.sync.kpis.seats : 0;
  return (
    <section className="flex flex-col gap-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <div>
          <h2 className="font-semibold text-lg">Reservas · Tableo</h2>
          <p className="text-muted-foreground text-sm capitalize">
            {dayLabel(day, { weekday: "long", day: "numeric", month: "long" })}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <ReservationsPrint
            bookings={data.bookings}
            company={company}
            day={data.day}
          />
          <a
            className="text-sm underline underline-offset-2"
            href={`${BASE}/tableo/?company=${company}`}
          >
            Relatório de reservas ›
          </a>
        </div>
      </div>
      <SyncLine sync={data.sync} />
      <ReservationsCalendar
        company={company}
        month={month}
        onChange={(d) => {
          setDay(d);
          setMonth(d.slice(0, 7));
        }}
        onMonth={setMonth}
        today={today}
        value={day}
      />
      <ReservationKpis s={s} seats={seats} />
      <section className="grid gap-4 xl:grid-cols-2">
        <ChartCard
          description="Confirmadas, chegadas e pendentes"
          title="Pessoas por hora"
        >
          <CoversChart
            rows={s.byHour.map((h) => ({
              label: `${String(h.hour).padStart(2, "0")}h`,
              covers: h.covers,
            }))}
          />
        </ChartCard>
        <ChartCard
          description="Pessoas reservadas · cinza: mesmo dia da semana passada"
          title="Próximos 7 dias"
        >
          <CoversChart
            rows={data.next.map((d) => ({
              // Short, so 7 fit side by side on a phone: "Q 3"
              label: `${dayLabel(d.day, { weekday: "narrow" })} ${Number(d.day.slice(8))}`,
              covers: d.covers,
              bookings: d.bookings,
              prev: d.prevCovers,
            }))}
          />
        </ChartCard>
      </section>
      <BookingCards limit={9} list={data.bookings} />
    </section>
  );
}
