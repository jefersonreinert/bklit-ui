"use client";

import { useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import { api } from "@/convex/_generated/api";
import { appLocale } from "@/lib/i18n/locale";
import { usePosQuery } from "@/lib/pos/store";
import {
  type MirrorBooking,
  type StatusGroup,
  type Summary,
  statusGroup,
} from "@/lib/reservations/tableo-mirror";
import { cn } from "@/lib/utils";

/**
 * Reservations read from Tableo (read-only mirror, convex/tbmirror.ts):
 * the Dashboard card of one bar and day, and the pieces the /tableo page
 * shares with it.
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
  next: { day: string; bookings: number; covers: number; prevCovers: number }[];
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
      <p className="rounded-xl border border-destructive/40 bg-destructive/5 px-3 py-2 text-sm">
        O Tableo deste bar está bloqueado por faturas em atraso: as reservas não
        atualizam até o pagamento ser feito no Tableo.
      </p>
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
      Tableo · atualizado {when}
      {sync.ok ? "" : ` · última leitura falhou: ${sync.error ?? ""}`}
    </p>
  );
}

export function Tile({
  label,
  value,
  sub,
}: {
  label: string;
  value: string;
  sub?: string;
}) {
  return (
    <div className="rounded-xl border bg-card px-3 py-2">
      <p className="text-muted-foreground text-xs">{label}</p>
      <p className="font-semibold text-lg tabular-nums">{value}</p>
      {sub ? (
        <p className="text-muted-foreground text-xs tabular-nums">{sub}</p>
      ) : null}
    </div>
  );
}

const TONE: Record<StatusGroup, string> = {
  booked: "bg-emerald-500",
  arrived: "bg-sky-500",
  pending: "bg-amber-500",
  cancelled: "bg-rose-500",
  noShow: "bg-rose-700",
  waiting: "bg-violet-500",
};

/** One reservation: time, party, guest, area/tables, channel, note. */
export function BookingRow({ b }: { b: MirrorBooking }) {
  const g = statusGroup(b);
  const out = g === "cancelled" || g === "noShow";
  return (
    <li
      className={cn(
        "flex items-start gap-3 px-3 py-2.5",
        out && "text-muted-foreground line-through decoration-1"
      )}
    >
      <span className="w-12 shrink-0 font-semibold tabular-nums">{b.time}</span>
      <span className="flex w-10 shrink-0 items-center gap-1 tabular-nums">
        <span className={cn("size-2 rounded-full", TONE[g])} />
        {b.covers}
      </span>
      <span className="min-w-0 flex-1">
        <span className="flex flex-wrap items-center gap-1.5">
          <span className="truncate font-medium">{b.guest || "—"}</span>
          {b.visits > 1 ? (
            <Badge className="text-[10px]" variant="secondary">
              {b.visits}ª visita
            </Badge>
          ) : null}
          <span className="text-muted-foreground text-xs">{b.statusLabel}</span>
        </span>
        <span className="block truncate text-muted-foreground text-xs">
          {[b.area, b.tables.join(", "), b.channel].filter(Boolean).join(" · ")}
        </span>
        {b.comment ? (
          <span className="mt-0.5 block text-xs italic">“{b.comment}”</span>
        ) : null}
      </span>
    </li>
  );
}

/** Covers per hour as small bars. */
export function HourBars({
  rows,
}: {
  rows: { hour: number; covers: number }[];
}) {
  const max = Math.max(1, ...rows.map((r) => r.covers));
  if (!rows.length) {
    return null;
  }
  return (
    <div className="flex h-28 items-end gap-1">
      {rows.map((r) => (
        <div className="flex flex-1 flex-col items-center gap-1" key={r.hour}>
          <span className="text-[10px] tabular-nums">{r.covers}</span>
          <div
            className="w-full rounded-t bg-emerald-500/80"
            style={{ height: `${(r.covers / max) * 70}px` }}
          />
          <span className="text-[10px] text-muted-foreground tabular-nums">
            {String(r.hour).padStart(2, "0")}h
          </span>
        </div>
      ))}
    </div>
  );
}

function NextDays({ next }: { next: Board["next"] }) {
  const max = Math.max(1, ...next.map((d) => Math.max(d.covers, d.prevCovers)));
  return (
    <div className="grid grid-cols-7 gap-1.5">
      {next.map((d) => (
        <div className="flex flex-col items-center gap-1" key={d.day}>
          <div className="flex h-20 w-full items-end justify-center gap-0.5">
            <div
              className="w-2 rounded-t bg-muted-foreground/30"
              style={{ height: `${(d.prevCovers / max) * 100}%` }}
              title={`Semana passada: ${d.prevCovers}`}
            />
            <div
              className="w-3 rounded-t bg-emerald-500"
              style={{ height: `${(d.covers / max) * 100}%` }}
            />
          </div>
          <span className="font-medium text-xs tabular-nums">{d.covers}</span>
          <span className="text-[10px] text-muted-foreground">
            {dayLabel(d.day, { weekday: "short", day: "2-digit" })}
          </span>
        </div>
      ))}
    </div>
  );
}

/** Dashboard card: the day's reservations of one bar from Tableo. */
export function TableoReservations({
  company,
  day,
}: {
  company: string;
  day: string;
}) {
  const data = usePosQuery(api.tbmirror.board, { company, day }) as
    | Board
    | null
    | undefined;
  const [showAll, setShowAll] = useState(false);
  if (!data) {
    return null;
  }
  const s = data.summary;
  const seats = data.sync.kpis?.day === day ? data.sync.kpis.seats : 0;
  const list = showAll ? data.bookings : data.bookings.slice(0, 12);
  return (
    <Card>
      <CardContent className="space-y-4 p-4">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <div>
            <p className="font-semibold">Reservas · Tableo</p>
            <p className="text-muted-foreground text-xs">
              {dayLabel(day, {
                weekday: "long",
                day: "numeric",
                month: "long",
              })}
            </p>
          </div>
          <a
            className="text-sm underline underline-offset-2"
            href={`${BASE}/tableo/?company=${company}`}
          >
            Relatório de reservas ›
          </a>
        </div>
        <SyncLine sync={data.sync} />
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6">
          <Tile
            label="Pessoas"
            sub={
              seats
                ? `${Math.round((s.covers / seats) * 100)}% de ${seats} lugares`
                : undefined
            }
            value={String(s.covers)}
          />
          <Tile label="Reservas" value={String(s.bookings)} />
          <Tile label="Média por mesa" value={String(s.avgParty || "—")} />
          <Tile label="Pendentes" value={String(s.pending)} />
          <Tile
            label="Canceladas"
            sub={`${s.cancelledCovers} pessoas`}
            value={String(s.cancelled)}
          />
          <Tile
            label="No-shows"
            sub={`${s.noShowCovers} pessoas`}
            value={String(s.noShows)}
          />
        </div>
        <div className="grid gap-4 lg:grid-cols-2">
          <div className="space-y-2">
            <p className="text-muted-foreground text-xs">Pessoas por hora</p>
            {s.byHour.length ? (
              <HourBars rows={s.byHour} />
            ) : (
              <p className="py-6 text-center text-muted-foreground text-sm">
                Nenhuma reserva neste dia.
              </p>
            )}
          </div>
          <div className="space-y-2">
            <p className="text-muted-foreground text-xs">
              Próximos 7 dias · pessoas (cinza: mesma semana passada)
            </p>
            <NextDays next={data.next} />
          </div>
        </div>
        {data.bookings.length ? (
          <ul className="divide-y rounded-xl border text-sm">
            {list.map((b) => (
              <BookingRow b={b} key={b.tid} />
            ))}
          </ul>
        ) : null}
        {data.bookings.length > 12 ? (
          <button
            className="text-sm underline underline-offset-2"
            onClick={() => setShowAll(!showAll)}
            type="button"
          >
            {showAll ? "Mostrar menos" : `Ver todas as ${data.bookings.length}`}
          </button>
        ) : null}
      </CardContent>
    </Card>
  );
}
