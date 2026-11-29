import { appLocale } from "@/lib/i18n/locale";

/**
 * Date ranges of the Dashboard and its report, in Lightspeed business days
 * (a day starts at 05:30 Malta time). Days are "YYYY-MM-DD" strings.
 */

export const PRESETS = [
  { id: "today", label: "Hoje" },
  { id: "yesterday", label: "Ontem" },
  { id: "thisWeek", label: "Esta semana" },
  { id: "lastWeek", label: "Semana passada" },
  { id: "thisMonth", label: "Este mês" },
  { id: "lastMonth", label: "Mês passado" },
  { id: "thisYear", label: "Este ano" },
  { id: "all", label: "Todo o histórico" },
  { id: "custom", label: "Personalizado" },
] as const;
export type Preset = (typeof PRESETS)[number]["id"];

export type DayRange = { from: string; to: string };

const TZ = "Europe/Malta";
const START_OF_DAY_MIN = 330;

/** Today's business day in Malta (before 05:30 it is still yesterday). */
export function businessToday(now = Date.now()) {
  const d = new Date(now - START_OF_DAY_MIN * 60_000);
  const p = Object.fromEntries(
    new Intl.DateTimeFormat("en-CA", {
      timeZone: TZ,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    })
      .formatToParts(d)
      .map((x) => [x.type, x.value])
  );
  return `${p.year}-${p.month}-${p.day}`;
}

export function addDays(day: string, n: number) {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

export const daysIn = ({ from, to }: DayRange) =>
  Math.round(
    (Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) /
      86_400_000
  ) + 1;

const monday = (day: string) => {
  const wd = (new Date(`${day}T12:00:00Z`).getUTCDay() + 6) % 7;
  return addDays(day, -wd);
};
const monthStart = (day: string) => `${day.slice(0, 8)}01`;
const monthEnd = (day: string) => {
  const d = new Date(`${monthStart(day)}T00:00:00Z`);
  d.setUTCMonth(d.getUTCMonth() + 1);
  d.setUTCDate(0);
  return d.toISOString().slice(0, 10);
};
const prevMonth = (day: string) => addDays(monthStart(day), -1);

/** The range of a preset (custom keeps the given one). */
export function rangeOf(
  preset: Preset,
  today: string,
  firstDay: string | null,
  custom?: DayRange
): DayRange {
  switch (preset) {
    case "today":
      return { from: today, to: today };
    case "yesterday":
      return { from: addDays(today, -1), to: addDays(today, -1) };
    case "thisWeek":
      return { from: monday(today), to: today };
    case "lastWeek": {
      const m = addDays(monday(today), -7);
      return { from: m, to: addDays(m, 6) };
    }
    case "thisMonth":
      return { from: monthStart(today), to: today };
    case "lastMonth": {
      const p = prevMonth(today);
      return { from: monthStart(p), to: p };
    }
    case "thisYear":
      return { from: `${today.slice(0, 4)}-01-01`, to: today };
    case "all":
      return { from: firstDay ?? `${today.slice(0, 4)}-01-01`, to: today };
    default:
      return custom ?? { from: today, to: today };
  }
}

/** The synced fixed period that has exactly this range (hourly, Tempo). */
export function fixedPeriod(preset: Preset) {
  return (
    {
      today: "today",
      yesterday: "yesterday",
      thisWeek: "week",
      thisMonth: "month",
      thisYear: "year",
    } as Record<string, string>
  )[preset];
}

/**
 * The range before or after: a day, a week, a whole month or year when the
 * range is one; otherwise the same number of days. Never past today.
 */
export function stepRange(r: DayRange, dir: 1 | -1, today: string): DayRange {
  const len = daysIn(r);
  let next: DayRange;
  const wholeMonth =
    r.from === monthStart(r.from) &&
    (r.to === monthEnd(r.from) ||
      (r.to === today && r.from === monthStart(today)));
  const wholeYear =
    r.from.endsWith("-01-01") &&
    (r.to.endsWith("-12-31") || r.to === today) &&
    r.from.slice(0, 4) === r.to.slice(0, 4);
  if (wholeYear && len > 31) {
    const y = Number(r.from.slice(0, 4)) + dir;
    next = { from: `${y}-01-01`, to: `${y}-12-31` };
  } else if (wholeMonth && len > 7) {
    const d = new Date(`${r.from}T00:00:00Z`);
    d.setUTCMonth(d.getUTCMonth() + dir);
    const from = d.toISOString().slice(0, 10);
    next = { from, to: monthEnd(from) };
  } else if (len >= 7 && r.from === monday(r.from)) {
    next = { from: addDays(r.from, 7 * dir), to: addDays(r.from, 7 * dir + 6) };
  } else {
    next = { from: addDays(r.from, len * dir), to: addDays(r.to, len * dir) };
  }
  if (next.to > today) {
    next.to = today;
  }
  if (next.from > today) {
    return r;
  }
  return next;
}

const fmt = (day: string, withYear: boolean) =>
  new Date(`${day}T12:00:00Z`).toLocaleDateString(appLocale(), {
    day: "2-digit",
    month: "2-digit",
    ...(withYear ? { year: "numeric" } : {}),
    timeZone: "UTC",
  });

/** "29/11/2026" or "01/11 – 29/11/2026". */
export function rangeLabel({ from, to }: DayRange) {
  if (from === to) {
    return fmt(from, true);
  }
  return `${fmt(from, from.slice(0, 4) !== to.slice(0, 4))} – ${fmt(to, true)}`;
}

/** Short weekday name in the language on screen (0 = Sunday, as getUTCDay). */
export function weekdayName(sundayFirst: number) {
  // 2026-11-01 was a Sunday
  return new Date(Date.UTC(2026, 10, 1 + sundayFirst, 12)).toLocaleDateString(
    appLocale(),
    {
      weekday: "short",
      timeZone: "UTC",
    }
  );
}

/** Short month name in the language on screen (0 = January). */
export function monthName(month: number) {
  return new Date(Date.UTC(2026, month, 15)).toLocaleDateString(appLocale(), {
    month: "short",
    timeZone: "UTC",
  });
}
