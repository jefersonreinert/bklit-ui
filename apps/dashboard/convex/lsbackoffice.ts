import { v } from "convex/values";
import { internalMutation, query } from "./_generated/server";
import { requireStaff } from "./access";

/**
 * Lightspeed K-Series Backoffice reports (read-only mirror).
 *
 * services/lightspeed-sync opens the Backoffice with a saved session every
 * 5 minutes, reads the same report endpoints the Backoffice pages use
 * (GET only) and posts a snapshot to POST /lightspeed-bo/sync. Money is in
 * cents, as Lightspeed sends it. Shown on the app's Dashboard.
 */

const PERMS = ["reports"] as const;

export const PERIODS = ["today", "yesterday", "week", "month", "year"] as const;
export type LsbPeriod = (typeof PERIODS)[number];

/** Numeric fields of a business day, as in Lightspeed's sales_summary. */
export const DAY_FIELDS = [
  "gross",
  "grossWithCovers",
  "net",
  "orders",
  "covers",
  "ordersNoCovers",
  "comps",
  "discounts",
  "voids",
  "refunds",
  "losses",
  "taxes",
  "tips",
  "surcharges",
  "total",
  "paid",
  "sodUnpaid",
  "eodUnpaid",
  "sodUnpaidChecks",
  "eodUnpaidChecks",
  "staffMinutes",
] as const;
export type DayField = (typeof DAY_FIELDS)[number];

export const ingest = internalMutation({
  args: {
    company: v.string(),
    takenAt: v.number(),
    ms: v.number(),
    ok: v.boolean(),
    needsLogin: v.boolean(),
    error: v.optional(v.string()),
    location: v.optional(v.any()),
    days: v.array(v.any()),
    reports: v.array(
      v.object({
        period: v.string(),
        kind: v.string(),
        from: v.string(),
        to: v.string(),
        data: v.any(),
      })
    ),
  },
  handler: async (ctx, a) => {
    const { company } = a;
    const prev = await ctx.db
      .query("lsbSync")
      .withIndex("by_company", (q) => q.eq("company", company))
      .unique();
    const status = {
      company,
      takenAt: a.takenAt,
      ms: a.ms,
      ok: a.ok,
      needsLogin: a.needsLogin,
      error: a.error,
      lastOk: a.ok ? a.takenAt : prev?.lastOk,
      location: a.location ?? prev?.location,
    };
    if (prev) {
      await ctx.db.replace(prev._id, status);
    } else {
      await ctx.db.insert("lsbSync", status);
    }

    let daysChanged = 0;
    for (const raw of a.days) {
      const d = raw as Record<string, unknown>;
      if (typeof d.day !== "string") {
        continue;
      }
      const row: Record<string, unknown> = {
        company,
        day: d.day,
        closed: Boolean(d.closed),
      };
      for (const f of DAY_FIELDS) {
        row[f] = Number(d[f]) || 0;
      }
      const old = await ctx.db
        .query("lsbDays")
        .withIndex("by_company_day", (q) =>
          q.eq("company", company).eq("day", d.day as string)
        )
        .unique();
      if (!old) {
        await ctx.db.insert("lsbDays", row as never);
        daysChanged++;
      } else if (
        old.closed !== row.closed ||
        DAY_FIELDS.some((f) => old[f] !== row[f])
      ) {
        await ctx.db.replace(old._id, row as never);
        daysChanged++;
      }
    }

    for (const r of a.reports) {
      const old = await ctx.db
        .query("lsbReports")
        .withIndex("by_key", (q) =>
          q.eq("company", company).eq("period", r.period).eq("kind", r.kind)
        )
        .unique();
      const doc = { company, ...r, takenAt: a.takenAt };
      if (old) {
        await ctx.db.replace(old._id, doc);
      } else {
        await ctx.db.insert("lsbReports", doc);
      }
    }
    return { days: daysChanged, reports: a.reports.length };
  },
});

/** Companies with Lightspeed Backoffice data (for the Dashboard picker). */
export const companies = query({
  args: { session: v.optional(v.string()) },
  handler: async (ctx) => {
    const rows = await ctx.db.query("lsbSync").collect();
    return rows.map((r) => ({
      company: r.company,
      name: (r.location as { name?: string } | undefined)?.name ?? r.company,
    }));
  },
});

/** Everything the Dashboard shows for one period. */
export const overview = query({
  args: {
    session: v.optional(v.string()),
    company: v.string(),
    period: v.string(),
  },
  handler: async (ctx, { session, company, period }) => {
    await requireStaff(ctx, session, [...PERMS], company);
    const sync = await ctx.db
      .query("lsbSync")
      .withIndex("by_company", (q) => q.eq("company", company))
      .unique();
    if (!sync) {
      return null;
    }
    const reports = await ctx.db
      .query("lsbReports")
      .withIndex("by_key", (q) => q.eq("company", company).eq("period", period))
      .collect();
    const config = await ctx.db
      .query("lsbReports")
      .withIndex("by_key", (q) =>
        q.eq("company", company).eq("period", "config")
      )
      .collect();
    const range = reports[0]
      ? { from: reports[0].from, to: reports[0].to }
      : null;
    // Days of the period and of the same-length period before (trend)
    let days: Record<string, unknown>[] = [];
    let prevDays: Record<string, unknown>[] = [];
    if (range) {
      const len = dayDiff(range.from, range.to) + 1;
      const prevTo = addDays(range.from, -1);
      const prevFrom = addDays(range.from, -len);
      const all = await ctx.db
        .query("lsbDays")
        .withIndex("by_company_day", (q) =>
          q.eq("company", company).gte("day", prevFrom).lte("day", range.to)
        )
        .collect();
      const strip = ({
        _id,
        _creationTime,
        company: _c,
        ...r
      }: (typeof all)[number]) => r;
      days = all.filter((d) => d.day >= range.from).map(strip);
      prevDays = all.filter((d) => d.day <= prevTo).map(strip);
    }
    return {
      sync: {
        takenAt: sync.takenAt,
        lastOk: sync.lastOk ?? null,
        ok: sync.ok,
        needsLogin: sync.needsLogin,
        error: sync.error ?? null,
        location: sync.location ?? null,
      },
      range,
      days,
      prevDays,
      reports: Object.fromEntries(
        reports.map((r) => [r.kind, { data: r.data, takenAt: r.takenAt }])
      ),
      config: Object.fromEntries(config.map((r) => [r.kind, r.data])),
    };
  },
});

function dayDiff(a: string, b: string) {
  return Math.round(
    (Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000
  );
}

function addDays(day: string, n: number) {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
