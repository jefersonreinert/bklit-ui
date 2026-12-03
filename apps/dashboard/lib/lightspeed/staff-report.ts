/**
 * Staff report (Lightspeed "Staff performance"): one row per employee and
 * business day, as the sync stores it in lsbDayReports (kind "staff"),
 * summed over a period. Money is in cents. Pure functions only.
 */

export const STAFF_FIELDS = [
  "gross",
  "net",
  "orders",
  "covers",
  "comps",
  "discounts",
  "voids",
  "refunds",
  "losses",
  "taxes",
  "surcharges",
  "minutes",
  "paid",
  "tips",
] as const;
export type StaffField = (typeof STAFF_FIELDS)[number];

export type StaffTotals = Record<StaffField, number>;

export interface StaffRow extends StaffTotals {
  id: string;
  name: string;
  /** Lightspeed staff group (Managers, Sales…); "" when not known. */
  group: string;
  /** Business days with a shift or a sale in the period. */
  days: number;
  /** A shared login (delivery app, "STAFF", the company) — not a person. */
  generic: boolean;
}

/** What an employee took with one payment method (Cash, Visa, Wolt…). */
export interface StaffPayment {
  code: string;
  name: string;
  /** Tickets paid this way. */
  checks: number;
  total: number;
  tips: number;
}

/** Payment methods of each employee on one business day. */
export interface StaffPaymentsDay {
  day: string;
  rows: { id?: unknown; methods?: unknown }[];
}

/** Sums the payment methods of each employee over the days. */
export function sumPayments(days: StaffPaymentsDay[]) {
  const out = new Map<string, Map<string, StaffPayment>>();
  for (const d of days) {
    for (const r of d.rows) {
      const id = String(r.id ?? "");
      const methods = (Array.isArray(r.methods) ? r.methods : []) as Record<
        string,
        unknown
      >[];
      const mine = out.get(id) ?? new Map<string, StaffPayment>();
      for (const m of methods) {
        const key = String(m.code || m.name || "?");
        const p = mine.get(key) ?? {
          code: String(m.code ?? ""),
          name: String(m.name ?? m.code ?? ""),
          checks: 0,
          total: 0,
          tips: 0,
        };
        p.checks += num(m.checks);
        p.total += num(m.total);
        p.tips += num(m.tips);
        mine.set(key, p);
      }
      out.set(id, mine);
    }
  }
  return new Map(
    [...out].map(([id, m]) => [
      id,
      [...m.values()].sort((a, b) => b.total - a.total),
    ])
  );
}

const CASH = /^(cash|contanti|dinheiro|efectivo)$/i;

/** Cash or card/other: the cash drawer vs everything else. */
export const isCash = (p: Pick<StaffPayment, "code" | "name">) =>
  CASH.test(p.code) || CASH.test(p.name);

export interface StaffDay {
  day: string;
  rows: Record<string, unknown>[];
}

const num = (x: unknown) => Number(x) || 0;

export const emptyTotals = (): StaffTotals =>
  Object.fromEntries(STAFF_FIELDS.map((f) => [f, 0])) as StaffTotals;

/** Shared logins that are not one person (overridable per employee). */
const GENERIC =
  /^(wolt|bolt|uber|glovo|deliveroo|order anywhere|staff|manager|kiosk|online|delivery)\b|\blimited\b|\bltd\b/i;

export const looksGeneric = (name: string) => GENERIC.test(name.trim());

const LEADING_COMMA = /^,\s*/;

/** "Jose" from ", Jose"; the app name wins when the config has one. */
export function staffName(
  id: string,
  title: unknown,
  names: Map<string, string>
) {
  return names.get(id) || String(title ?? "").replace(LEADING_COMMA, "") || id;
}

/** Sums the per-day rows into one row per employee, biggest sales first. */
export function sumStaff(
  days: StaffDay[],
  names: Map<string, string>,
  generic: Map<string, boolean>,
  /** Current staff group of each employee, for days stored without it. */
  groupOf: Map<string, string> = new Map()
): StaffRow[] {
  const map = new Map<string, StaffRow>();
  for (const d of days) {
    for (const r of d.rows) {
      const id = String(r.id ?? "");
      if (!id) {
        continue;
      }
      const name = staffName(id, r.title, names);
      const row = map.get(id) ?? {
        id,
        name,
        group: groupOf.get(id) ?? "",
        days: 0,
        generic: generic.get(id) ?? looksGeneric(name),
        ...emptyTotals(),
      };
      for (const f of STAFF_FIELDS) {
        row[f] += num(r[f]);
      }
      if (r.group) {
        row.group = String(r.group);
      }
      if (num(r.minutes) || num(r.orders) || num(r.gross)) {
        row.days += 1;
      }
      map.set(id, row);
    }
  }
  return [...map.values()]
    .filter((r) => r.minutes || r.orders || r.gross)
    .sort((a, b) => b.gross - a.gross || b.minutes - a.minutes);
}

export function totalOf(rows: StaffTotals[]): StaffTotals {
  const t = emptyTotals();
  for (const r of rows) {
    for (const f of STAFF_FIELDS) {
      t[f] += r[f];
    }
  }
  return t;
}

/** Subtotals per staff group, in the order the groups first appear. */
export function byGroup(rows: StaffRow[]) {
  const out = new Map<string, StaffTotals & { people: number }>();
  for (const r of rows) {
    const g = r.group || "Sem grupo";
    const t = out.get(g) ?? { ...emptyTotals(), people: 0 };
    for (const f of STAFF_FIELDS) {
      t[f] += r[f];
    }
    t.people += 1;
    out.set(g, t);
  }
  return [...out.entries()].map(([group, t]) => ({ group, ...t }));
}

/** Net sales per hour worked (Lightspeed's "Sales/hr"), in cents. */
export const perHour = (t: Pick<StaffTotals, "net" | "minutes">) =>
  t.minutes ? Math.round((t.net / t.minutes) * 60) : 0;

/** Gross per order. */
export const perOrder = (t: Pick<StaffTotals, "gross" | "orders">) =>
  t.orders ? Math.round(t.gross / t.orders) : 0;

/** Gross per cover (guest). */
export const perCover = (t: Pick<StaffTotals, "gross" | "covers">) =>
  t.covers ? Math.round(t.gross / t.covers) : 0;

/** "7h32" from minutes. */
export const hoursText = (minutes: number) =>
  `${Math.floor(minutes / 60)}h${String(Math.round(minutes % 60)).padStart(2, "0")}`;
