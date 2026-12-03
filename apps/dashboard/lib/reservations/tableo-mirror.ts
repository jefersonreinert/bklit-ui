/**
 * Tableo reservations mirror: how a booking's Tableo status counts, and
 * period summaries (covers, channels, hours, weekdays, new vs returning).
 * Pure functions only.
 */

export interface MirrorBooking {
  tid: number;
  ref: string;
  day: string;
  time: string;
  covers: number;
  status: string;
  statusLabel: string;
  area: string;
  tables: string[];
  channel: string;
  guest: string;
  visits: number;
  comment: string;
  createdTs: number;
  waiting: boolean;
  group: boolean;
}

export type StatusGroup =
  | "booked"
  | "arrived"
  | "pending"
  | "cancelled"
  | "noShow"
  | "waiting";

const CANCELLED = /cancel|reject|declin|expired|deleted/;
const NO_SHOW = /no.?show/;
const PENDING = /tentative|^new$|pending|request|awaiting|unconfirmed/;
const ARRIVED = /arrived|seated|departed|finished|completed|left/;

/** What a Tableo status means for the numbers. */
export function statusGroup(
  b: Pick<MirrorBooking, "status" | "waiting">
): StatusGroup {
  const s = b.status.toLowerCase();
  if (b.waiting) {
    return "waiting";
  }
  if (NO_SHOW.test(s)) {
    return "noShow";
  }
  if (CANCELLED.test(s)) {
    return "cancelled";
  }
  if (PENDING.test(s)) {
    return "pending";
  }
  return ARRIVED.test(s) ? "arrived" : "booked";
}

/** Counts as a table that will be (or was) used. */
export const isActive = (b: Pick<MirrorBooking, "status" | "waiting">) => {
  const g = statusGroup(b);
  return g === "booked" || g === "arrived" || g === "pending";
};

export interface Summary {
  bookings: number;
  covers: number;
  cancelled: number;
  cancelledCovers: number;
  noShows: number;
  noShowCovers: number;
  pending: number;
  waiting: number;
  avgParty: number;
  firstTime: number;
  returning: number;
  byChannel: { channel: string; bookings: number; covers: number }[];
  byDay: { day: string; bookings: number; covers: number }[];
  /** 0 = Monday. */
  byWeekday: { weekday: number; bookings: number; covers: number }[];
  byHour: { hour: number; covers: number }[];
  byArea: { area: string; covers: number }[];
}

function bump<K>(
  m: Map<K, { bookings: number; covers: number }>,
  k: K,
  covers: number
) {
  const r = m.get(k) ?? { bookings: 0, covers: 0 };
  r.bookings += 1;
  r.covers += covers;
  m.set(k, r);
}

export const weekdayOf = (day: string) =>
  (new Date(`${day}T12:00:00Z`).getUTCDay() + 6) % 7;

/** Period numbers from the mirrored bookings. */
export function summarize(list: MirrorBooking[]): Summary {
  const s: Summary = {
    bookings: 0,
    covers: 0,
    cancelled: 0,
    cancelledCovers: 0,
    noShows: 0,
    noShowCovers: 0,
    pending: 0,
    waiting: 0,
    avgParty: 0,
    firstTime: 0,
    returning: 0,
    byChannel: [],
    byDay: [],
    byWeekday: [],
    byHour: [],
    byArea: [],
  };
  const ch = new Map<string, { bookings: number; covers: number }>();
  const dy = new Map<string, { bookings: number; covers: number }>();
  const wd = new Map<number, { bookings: number; covers: number }>();
  const hr = new Map<number, number>();
  const ar = new Map<string, number>();
  for (const b of list) {
    const g = statusGroup(b);
    if (g === "cancelled") {
      s.cancelled += 1;
      s.cancelledCovers += b.covers;
      continue;
    }
    if (g === "noShow") {
      s.noShows += 1;
      s.noShowCovers += b.covers;
      continue;
    }
    if (g === "waiting") {
      s.waiting += 1;
      continue;
    }
    if (g === "pending") {
      s.pending += 1;
    }
    s.bookings += 1;
    s.covers += b.covers;
    if (b.visits > 1) {
      s.returning += 1;
    } else {
      s.firstTime += 1;
    }
    bump(ch, b.channel || "Tableo", b.covers);
    bump(dy, b.day, b.covers);
    bump(wd, weekdayOf(b.day), b.covers);
    const h = Number(b.time.slice(0, 2));
    if (Number.isFinite(h)) {
      hr.set(h, (hr.get(h) ?? 0) + b.covers);
    }
    ar.set(b.area || "—", (ar.get(b.area || "—") ?? 0) + b.covers);
  }
  s.avgParty = s.bookings ? Math.round((s.covers / s.bookings) * 10) / 10 : 0;
  s.byChannel = [...ch]
    .map(([channel, v]) => ({ channel, ...v }))
    .sort((a, b) => b.covers - a.covers);
  s.byDay = [...dy]
    .map(([day, v]) => ({ day, ...v }))
    .sort((a, b) => a.day.localeCompare(b.day));
  s.byWeekday = [...wd]
    .map(([weekday, v]) => ({ weekday, ...v }))
    .sort((a, b) => a.weekday - b.weekday);
  s.byHour = [...hr]
    .map(([hour, covers]) => ({ hour, covers }))
    .sort((a, b) => a.hour - b.hour);
  s.byArea = [...ar]
    .map(([area, covers]) => ({ area, covers }))
    .sort((a, b) => b.covers - a.covers);
  return s;
}

/** Bookings of one day in the order of the evening. */
export const byTime = (a: MirrorBooking, b: MirrorBooking) =>
  a.time.localeCompare(b.time) || a.tid - b.tid;
