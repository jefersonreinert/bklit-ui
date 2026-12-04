import { ConvexError, v } from "convex/values";
import {
  byTime,
  isActive,
  type MirrorBooking,
  summarize,
} from "../lib/reservations/tableo-mirror";
import type { Doc } from "./_generated/dataModel";
import {
  internalMutation,
  type MutationCtx,
  type QueryCtx,
  query,
} from "./_generated/server";
import { requireStaff } from "./access";

/**
 * Tableo reservations, read-only mirror. services/tableo-sync reads the
 * Tableo admin with GET requests only (nothing is ever changed there) and
 * posts each bar's bookings for a moving window (yesterday … +60 days),
 * today's capacity, monthly Booking Insights and the history month by
 * month to POST /tableo-bo/sync. Shown on the Dashboard and /tableo.
 */

const PERMS = ["reports"] as const;
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const MONTH = /^\d{4}-\d{2}$/;
const COMPANIES = new Set(["vinomad", "the-brew", "ribs-house"]);

const str = (x: unknown, max = 200) => String(x ?? "").slice(0, max);
const num = (x: unknown) => (Number.isFinite(Number(x)) ? Number(x) : 0);

function clean(raw: Record<string, unknown>): MirrorBooking | null {
  const b = {
    tid: num(raw.id),
    ref: str(raw.ref, 60),
    day: str(raw.day, 10),
    time: str(raw.time, 5),
    covers: Math.max(0, Math.round(num(raw.covers))),
    status: str(raw.status, 40),
    statusLabel: str(raw.statusLabel, 60),
    area: str(raw.area, 80),
    tables: (Array.isArray(raw.tables) ? raw.tables : [])
      .slice(0, 12)
      .map((t) => str(t, 30)),
    channel: str(raw.channel, 40) || "Tableo",
    guest: str(raw.guest, 80),
    visits: Math.max(0, Math.round(num(raw.visits))),
    comment: str(raw.comment, 400),
    createdTs: num(raw.createdTs),
    waiting: Boolean(raw.waiting),
    group: Boolean(raw.group),
  };
  return b.tid && DAY.test(b.day) ? b : null;
}

/** Makes the stored bookings of days from … to equal to the given list. */
async function replaceRange(
  ctx: MutationCtx,
  company: string,
  from: string,
  to: string,
  list: MirrorBooking[]
) {
  const now = Date.now();
  const old = await ctx.db
    .query("tbmBookings")
    .withIndex("by_company_day", (q) =>
      q.eq("company", company).gte("day", from).lte("day", to)
    )
    .collect();
  const byTid = new Map(old.map((d) => [d.tid, d]));
  const seen = new Set<number>();
  let written = 0;
  for (const b of list) {
    seen.add(b.tid);
    const doc = { company, ...b, updatedAt: now };
    const prev =
      byTid.get(b.tid) ??
      (await ctx.db
        .query("tbmBookings")
        .withIndex("by_tid", (q) => q.eq("company", company).eq("tid", b.tid))
        .unique());
    if (!prev) {
      await ctx.db.insert("tbmBookings", doc);
      written++;
    } else if (changed(prev, b)) {
      await ctx.db.replace(prev._id, doc);
      written++;
    }
  }
  let removed = 0;
  for (const d of old) {
    if (!seen.has(d.tid)) {
      await ctx.db.delete(d._id);
      removed++;
    }
  }
  return { written, removed };
}

function changed(prev: Doc<"tbmBookings">, b: MirrorBooking) {
  return (
    prev.day !== b.day ||
    prev.time !== b.time ||
    prev.covers !== b.covers ||
    prev.status !== b.status ||
    prev.area !== b.area ||
    prev.tables.join() !== b.tables.join() ||
    prev.guest !== b.guest ||
    prev.visits !== b.visits ||
    prev.comment !== b.comment ||
    prev.waiting !== b.waiting
  );
}

const listOf = (x: unknown) =>
  (Array.isArray(x) ? x : [])
    .map((r) => clean(r as Record<string, unknown>))
    .filter((b): b is MirrorBooking => b !== null);

/** History months (never the live window: that read is fresher). */
async function saveHistory(
  ctx: MutationCtx,
  company: string,
  history: unknown,
  from: string
) {
  let written = 0;
  let removed = 0;
  for (const h of (Array.isArray(history) ? history : []).slice(0, 3)) {
    const hh = h as Record<string, unknown>;
    const hf = str(hh.from, 10);
    const ht = str(hh.to, 10);
    if (!(DAY.test(hf) && DAY.test(ht) && hf < (from || "9999"))) {
      continue;
    }
    const end = from && ht >= from ? prevDay(from) : ht;
    const list = listOf(hh.bookings).filter((x) => x.day <= end);
    const r = await replaceRange(ctx, company, hf, end, list);
    written += r.written;
    removed += r.removed;
  }
  return { written, removed };
}

async function saveInsights(
  ctx: MutationCtx,
  company: string,
  insights: unknown,
  takenAt: number
) {
  for (const raw of (Array.isArray(insights) ? insights : []).slice(0, 6)) {
    const i = raw as Record<string, unknown>;
    const month = str(i.month, 7);
    if (!MONTH.test(month)) {
      continue;
    }
    const old = await ctx.db
      .query("tbmInsights")
      .withIndex("by_company_month", (q) =>
        q.eq("company", company).eq("month", month)
      )
      .unique();
    const doc = { company, month, data: i, takenAt };
    if (old) {
      await ctx.db.replace(old._id, doc);
    } else {
      await ctx.db.insert("tbmInsights", doc);
    }
  }
}

async function saveSync(
  ctx: MutationCtx,
  company: string,
  b: Record<string, unknown>,
  takenAt: number
) {
  const ok = Boolean(b.ok);
  const sync = await ctx.db
    .query("tbmSync")
    .withIndex("by_company", (q) => q.eq("company", company))
    .unique();
  const doc = {
    company,
    takenAt,
    ok,
    error: ok ? undefined : str(b.error, 300),
    billingBlocked: Boolean(b.billingBlocked),
    lastOk: ok ? takenAt : sync?.lastOk,
    kpis: ok ? (b.kpis ?? sync?.kpis) : sync?.kpis,
  };
  if (sync) {
    await ctx.db.replace(sync._id, doc);
  } else {
    await ctx.db.insert("tbmSync", doc);
  }
}

/** One bar's snapshot from the VPS (see services/tableo-sync). */
export const ingest = internalMutation({
  args: { body: v.any() },
  handler: async (ctx, { body }) => {
    const b = (body ?? {}) as Record<string, unknown>;
    const company = str(b.company, 40);
    if (!COMPANIES.has(company)) {
      throw new ConvexError("unknown company");
    }
    const takenAt = num(b.takenAt) || Date.now();
    const from = str(b.windowFrom, 10);
    const to = str(b.windowTo, 10);
    let written = 0;
    let removed = 0;
    if (b.ok && DAY.test(from) && DAY.test(to)) {
      const r = await replaceRange(ctx, company, from, to, listOf(b.bookings));
      written += r.written;
      removed += r.removed;
    }
    const h = await saveHistory(ctx, company, b.history, from);
    await saveInsights(ctx, company, b.insights, takenAt);
    await saveSync(ctx, company, b, takenAt);
    return { written: written + h.written, removed: removed + h.removed };
  },
});

function prevDay(day: string) {
  const d = new Date(`${day}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() - 1);
  return d.toISOString().slice(0, 10);
}
function addDays(day: string, n: number) {
  const d = new Date(`${day}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

async function bookingsIn(
  ctx: QueryCtx,
  company: string,
  from: string,
  to: string
) {
  const docs = await ctx.db
    .query("tbmBookings")
    .withIndex("by_company_day", (q) =>
      q.eq("company", company).gte("day", from).lte("day", to)
    )
    .take(12_000);
  return docs.map(
    ({ _id, _creationTime, company: _c, updatedAt: _u, ...b }) => b
  );
}

async function syncOf(ctx: QueryCtx, company: string) {
  const s = await ctx.db
    .query("tbmSync")
    .withIndex("by_company", (q) => q.eq("company", company))
    .unique();
  return s
    ? {
        takenAt: s.takenAt,
        lastOk: s.lastOk ?? null,
        ok: s.ok,
        error: s.error ?? null,
        billingBlocked: Boolean(s.billingBlocked),
        kpis: (s.kpis ?? null) as {
          day: string;
          seats: number;
          covers: number;
          confirmed: number;
          arrived: number;
          waitingList: number;
        } | null,
      }
    : null;
}

/**
 * One day of a bar: its bookings in time order with the day's numbers,
 * the next 7 days and the same weekday a week before (for comparison).
 */
export const board = query({
  args: {
    session: v.optional(v.string()),
    company: v.string(),
    day: v.string(),
  },
  handler: async (ctx, { session, company, day }) => {
    await requireStaff(ctx, session, [...PERMS], company);
    if (!DAY.test(day)) {
      throw new ConvexError("Dia inválido.");
    }
    const sync = await syncOf(ctx, company);
    if (!sync) {
      return null;
    }
    const list = (await bookingsIn(ctx, company, day, day)).sort(byTime);
    const week = await bookingsIn(ctx, company, day, addDays(day, 6));
    const lastWeek = await bookingsIn(
      ctx,
      company,
      addDays(day, -7),
      addDays(day, -1)
    );
    const next = Array.from({ length: 7 }, (_, i) => {
      const d = addDays(day, i);
      const s = summarize(week.filter((b) => b.day === d));
      const p = summarize(lastWeek.filter((b) => b.day === addDays(d, -7)));
      return {
        day: d,
        bookings: s.bookings,
        covers: s.covers,
        prevCovers: p.covers,
      };
    });
    return {
      sync,
      day,
      summary: summarize(list),
      bookings: list,
      next,
      active: list.filter(isActive).length,
    };
  },
});

/** Period report of a bar from the mirrored bookings + Tableo's insights. */
export const report = query({
  args: {
    session: v.optional(v.string()),
    company: v.string(),
    from: v.string(),
    to: v.string(),
  },
  handler: async (ctx, { session, company, from, to }) => {
    await requireStaff(ctx, session, [...PERMS], company);
    if (!(DAY.test(from) && DAY.test(to)) || from > to) {
      throw new ConvexError("Período inválido.");
    }
    const sync = await syncOf(ctx, company);
    if (!sync) {
      return null;
    }
    const list = await bookingsIn(ctx, company, from, to);
    const months = await ctx.db
      .query("tbmInsights")
      .withIndex("by_company_month", (q) =>
        q
          .eq("company", company)
          .gte("month", from.slice(0, 7))
          .lte("month", to.slice(0, 7))
      )
      .collect();
    const first = await ctx.db
      .query("tbmBookings")
      .withIndex("by_company_day", (q) => q.eq("company", company))
      .first();
    return {
      sync,
      summary: summarize(list),
      truncated: list.length >= 12_000,
      firstDay: first?.day ?? null,
      insights: months.map((m) => m.data as Record<string, unknown>),
    };
  },
});

/** Bars with Tableo data the user may see. */
export const companies = query({
  args: { session: v.optional(v.string()) },
  handler: async (ctx, { session }) => {
    const rows = await ctx.db.query("tbmSync").collect();
    const out: string[] = [];
    for (const r of rows) {
      try {
        await requireStaff(ctx, session, [...PERMS], r.company);
        out.push(r.company);
      } catch {
        // not this bar
      }
    }
    return out;
  },
});

/** Reservations per day of a month (for the calendar). */
export const month = query({
  args: {
    session: v.optional(v.string()),
    company: v.string(),
    month: v.string(),
  },
  handler: async (ctx, { session, company, month: m }) => {
    await requireStaff(ctx, session, [...PERMS], company);
    if (!MONTH.test(m)) {
      throw new ConvexError("Mês inválido.");
    }
    const list = await bookingsIn(ctx, company, `${m}-01`, `${m}-31`);
    const days: Record<string, { bookings: number; covers: number }> = {};
    for (const b of list) {
      if (!isActive(b)) {
        continue;
      }
      const d = days[b.day] ?? { bookings: 0, covers: 0 };
      d.bookings += 1;
      d.covers += b.covers;
      days[b.day] = d;
    }
    return days;
  },
});
