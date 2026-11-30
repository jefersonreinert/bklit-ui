/**
 * Opening hours of a bar for stock counts: whether the bar is open or
 * closed right now, from a configurable weekly schedule in the bar's time
 * zone. A closing time at or before the opening time runs past midnight
 * (18:00–02:00 closes at 2 am the next day). Pure functions only.
 */

export interface DayHours {
  /** Closed the whole day. */
  closed: boolean;
  /** "HH:MM", 24 h. */
  open: string;
  close: string;
}

export interface BarHours {
  /** Index 0 = Sunday … 6 = Saturday. */
  days: DayHours[];
  timeZone: string;
}

export const BAR_TZ = "Europe/Malta";

export const DEFAULT_BAR_HOURS: BarHours = {
  days: Array.from({ length: 7 }, () => ({
    closed: false,
    open: "12:00",
    close: "00:00",
  })),
  timeZone: BAR_TZ,
};

export const WEEKDAYS_PT = [
  "Domingo",
  "Segunda",
  "Terça",
  "Quarta",
  "Quinta",
  "Sexta",
  "Sábado",
];

const HHMM = /^([01]\d|2[0-3]):([0-5]\d)$/;

export const validTime = (s: string) => HHMM.test(s);

/** "18:30" → 1110 (minutes after midnight). */
export function minutes(s: string) {
  const m = HHMM.exec(s);
  return m ? Number(m[1]) * 60 + Number(m[2]) : 0;
}

/** Checks and normalises a schedule (throws a message to show). */
export function checkHours(h: BarHours): BarHours {
  if (h.days.length !== 7) {
    throw new Error("O horário precisa dos 7 dias da semana.");
  }
  for (const d of h.days) {
    if (!(d.closed || (validTime(d.open) && validTime(d.close)))) {
      throw new Error("Use horas no formato HH:MM, por exemplo 18:00.");
    }
  }
  return {
    timeZone: h.timeZone || BAR_TZ,
    days: h.days.map((d) => ({
      closed: Boolean(d.closed),
      open: d.open,
      close: d.close,
    })),
  };
}

const WEEKDAY: Record<string, number> = {
  Sun: 0,
  Mon: 1,
  Tue: 2,
  Wed: 3,
  Thu: 4,
  Fri: 5,
  Sat: 6,
};

/** Weekday and minutes after midnight of an instant in a time zone. */
export function localTime(at: number, timeZone: string) {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone,
    weekday: "short",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(new Date(at));
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? "";
  return {
    day: WEEKDAY[get("weekday")] ?? 0,
    minute: Number(get("hour")) * 60 + Number(get("minute")),
  };
}

const overnight = (d: DayHours) => minutes(d.close) <= minutes(d.open);

export interface BarStatus {
  open: boolean;
  /** "aberto até 02:00" / "abre às 18:00" / "abre sexta às 18:00". */
  label: string;
}

/** Whether the bar is open at an instant, and until / from when. */
export function barStatus(h: BarHours, at: number): BarStatus {
  const { day, minute } = localTime(at, h.timeZone || BAR_TZ);
  const today = h.days[day];
  const yesterday = h.days[(day + 6) % 7];

  // Still open from yesterday's late shift
  if (
    yesterday &&
    !yesterday.closed &&
    overnight(yesterday) &&
    minute < minutes(yesterday.close)
  ) {
    return { open: true, label: `aberto até ${yesterday.close}` };
  }
  if (
    today &&
    !today.closed &&
    minute >= minutes(today.open) &&
    (overnight(today) || minute < minutes(today.close))
  ) {
    return { open: true, label: `aberto até ${today.close}` };
  }
  // Closed: when it opens next
  if (today && !today.closed && minute < minutes(today.open)) {
    return { open: false, label: `abre às ${today.open}` };
  }
  for (let i = 1; i <= 7; i++) {
    const d = h.days[(day + i) % 7];
    if (d && !d.closed) {
      const when =
        i === 1 ? "amanhã" : WEEKDAYS_PT[(day + i) % 7]?.toLowerCase();
      return { open: false, label: `abre ${when} às ${d.open}` };
    }
  }
  return { open: false, label: "fechado todos os dias" };
}
