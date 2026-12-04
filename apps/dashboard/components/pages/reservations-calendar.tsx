"use client";

import {
  DayFill,
  solidFill,
  useCalendarFill,
} from "@/components/calendar/day-fill";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { api } from "@/convex/_generated/api";
import { appLocale } from "@/lib/i18n/locale";
import { usePosQuery } from "@/lib/pos/store";
import { cn } from "@/lib/utils";

/**
 * Month calendar of a bar's Tableo reservations: pick any day, past or
 * future; each day shows how many people are booked. Today is a square
 * in the calendar look the user picked (Configurações → Calendário).
 */

const WEEK = ["S", "T", "Q", "Q", "S", "S", "D"];

function addMonths(month: string, n: number) {
  const d = new Date(`${month}-01T12:00:00Z`);
  d.setUTCMonth(d.getUTCMonth() + n);
  return d.toISOString().slice(0, 7);
}

/** Days of the month grid, Monday first, null for the blanks. */
function grid(month: string): (string | null)[] {
  const first = new Date(`${month}-01T12:00:00Z`);
  const lead = (first.getUTCDay() + 6) % 7;
  const last = new Date(first);
  last.setUTCMonth(last.getUTCMonth() + 1);
  last.setUTCDate(0);
  const days = last.getUTCDate();
  const cells: (string | null)[] = Array.from({ length: lead }, () => null);
  for (let d = 1; d <= days; d++) {
    cells.push(`${month}-${String(d).padStart(2, "0")}`);
  }
  while (cells.length % 7) {
    cells.push(null);
  }
  return cells;
}

export function ReservationsCalendar({
  company,
  value,
  month,
  today,
  onChange,
  onMonth,
}: {
  company: string;
  value: string;
  month: string;
  today: string;
  onChange: (day: string) => void;
  onMonth: (month: string) => void;
}) {
  const fill = useCalendarFill();
  const counts = (usePosQuery(api.tbmirror.month, { company, month }) ??
    {}) as Record<string, { bookings: number; covers: number }>;
  const title = new Date(`${month}-01T12:00:00Z`).toLocaleDateString(
    appLocale(),
    { month: "long", year: "numeric", timeZone: "UTC" }
  );
  return (
    <Card className="gap-3 px-3 py-3 sm:px-4">
      <div className="flex items-center justify-between gap-2">
        <Button
          aria-label="Mês anterior"
          onClick={() => onMonth(addMonths(month, -1))}
          size="icon-sm"
          variant="outline"
        >
          ‹
        </Button>
        <button
          className="font-medium text-sm capitalize"
          onClick={() => {
            onMonth(today.slice(0, 7));
            onChange(today);
          }}
          title="Voltar para hoje"
          type="button"
        >
          {title}
        </button>
        <Button
          aria-label="Próximo mês"
          onClick={() => onMonth(addMonths(month, 1))}
          size="icon-sm"
          variant="outline"
        >
          ›
        </Button>
      </div>
      <div className="grid grid-cols-7 gap-1 text-center">
        {WEEK.map((w, i) => (
          <span
            className="py-1 text-[11px] text-muted-foreground"
            // biome-ignore lint/suspicious/noArrayIndexKey: fixed week header
            key={i}
          >
            {w}
          </span>
        ))}
        {grid(month).map((day, i) =>
          day ? (
            <DayCell
              count={counts[day]?.covers ?? 0}
              day={day}
              fill={fill}
              isToday={day === today}
              key={day}
              onClick={() => onChange(day)}
              past={day < today}
              selected={day === value}
            />
          ) : (
            // biome-ignore lint/suspicious/noArrayIndexKey: blank cells
            <span key={`b${i}`} />
          )
        )}
      </div>
    </Card>
  );
}

function DayCell({
  day,
  count,
  isToday,
  selected,
  past,
  fill,
  onClick,
}: {
  day: string;
  count: number;
  isToday: boolean;
  selected: boolean;
  past: boolean;
  fill: ReturnType<typeof useCalendarFill>;
  onClick: () => void;
}) {
  const onFill = isToday && solidFill(fill);
  return (
    <button
      aria-current={isToday ? "date" : undefined}
      aria-pressed={selected}
      className={cn(
        "relative flex aspect-square min-h-10 flex-col items-center justify-center overflow-hidden rounded-md text-sm tabular-nums transition-colors hover:bg-muted/60",
        past && !isToday && "text-muted-foreground",
        isToday && "border-2 border-chart-1 font-semibold",
        selected &&
          "ring-2 ring-foreground ring-offset-1 ring-offset-background"
      )}
      onClick={onClick}
      type="button"
    >
      {isToday ? <DayFill fill={fill} /> : null}
      <span
        className="relative leading-none"
        style={onFill ? { color: "var(--background)" } : undefined}
      >
        {Number(day.slice(8))}
      </span>
      {count ? (
        <span
          className={cn(
            "relative mt-0.5 text-[10px] leading-none",
            onFill ? "" : "text-muted-foreground"
          )}
          style={onFill ? { color: "var(--background)" } : undefined}
        >
          {count}p
        </span>
      ) : null}
    </button>
  );
}
