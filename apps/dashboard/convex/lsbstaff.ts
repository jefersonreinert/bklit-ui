import { ConvexError, v } from "convex/values";
import {
  type StaffDay,
  type StaffPayment,
  type StaffRow,
  staffName,
  sumPayments,
  sumStaff,
} from "../lib/lightspeed/staff-report";
import { mutation, type QueryCtx, query } from "./_generated/server";
import { requireStaff } from "./access";

/**
 * Staff report: Lightspeed "Staff performance" per employee and business
 * day (lsbDayReports kind "staff", posted by services/lightspeed-sync),
 * for one bar or several, over any date range. Read-only mirror.
 */

const PERMS = ["reports"] as const;
const DAY = /^\d{4}-\d{2}-\d{2}$/;

async function canSee(
  ctx: QueryCtx,
  session: string | undefined,
  company: string
) {
  try {
    await requireStaff(ctx, session, [...PERMS], company);
    return true;
  } catch {
    return false;
  }
}

async function barReport(
  ctx: QueryCtx,
  company: string,
  from: string,
  to: string
) {
  const sync = await ctx.db
    .query("lsbSync")
    .withIndex("by_company", (q) => q.eq("company", company))
    .unique();
  if (!sync) {
    return null;
  }
  const reports = await ctx.db
    .query("lsbDayReports")
    .withIndex("by_company_day", (q) =>
      q.eq("company", company).gte("day", from).lte("day", `${to}~`)
    )
    .collect();
  const days: StaffDay[] = reports
    .filter((r) => r.kind === "staff" && r.day <= to)
    .map((r) => ({
      day: r.day,
      rows: (Array.isArray(r.data) ? r.data : []) as Record<string, unknown>[],
    }))
    .sort((a, b) => a.day.localeCompare(b.day));
  const payments = sumPayments(
    reports
      .filter((r) => r.kind === "staffPayments" && r.day <= to)
      .map((r) => ({
        day: r.day,
        rows: (Array.isArray(r.data) ? r.data : []) as {
          id?: unknown;
          methods?: unknown;
        }[],
      }))
  );
  const config = await ctx.db
    .query("lsbReports")
    .withIndex("by_key", (q) =>
      q.eq("company", company).eq("period", "config").eq("kind", "staff")
    )
    .unique();
  const names = new Map(
    ((config?.data as { id: string; name: string }[] | undefined) ?? [])
      .filter((s) => s.name)
      .map((s) => [String(s.id), s.name])
  );
  const groupDoc = await ctx.db
    .query("lsbReports")
    .withIndex("by_key", (q) =>
      q.eq("company", company).eq("period", "config").eq("kind", "staffGroupOf")
    )
    .unique();
  const groupOf = new Map(
    Object.entries((groupDoc?.data ?? {}) as Record<string, string>)
  );
  const tags = await ctx.db
    .query("lsbStaffTags")
    .withIndex("by_company", (q) => q.eq("company", company))
    .collect();
  const generic = new Map(tags.map((t) => [t.staffId, t.generic]));
  const rows: (StaffRow & { payments: StaffPayment[] })[] = sumStaff(
    days,
    names,
    generic,
    groupOf
  ).map((r) => ({ ...r, payments: payments.get(r.id) ?? [] }));
  // Per day, per employee: the shifts behind the totals
  const daily = days.map((d) => ({
    day: d.day,
    rows: d.rows
      .filter((r) => Number(r.minutes) || Number(r.orders) || Number(r.gross))
      .map((r) => {
        const id = String(r.id ?? "");
        return {
          id,
          name: staffName(id, r.title, names),
          minutes: Number(r.minutes) || 0,
          orders: Number(r.orders) || 0,
          covers: Number(r.covers) || 0,
          gross: Number(r.gross) || 0,
          net: Number(r.net) || 0,
          paid: Number(r.paid) || 0,
        };
      }),
  }));
  const location = (sync.location ?? {}) as {
    name?: string;
    currency?: string;
  };
  return {
    company,
    name: location.name ?? company,
    currency: location.currency ?? "EUR",
    lastOk: sync.lastOk ?? null,
    ok: sync.ok,
    needsLogin: sync.needsLogin,
    reportDays: days.length,
    paymentDays: new Set(
      reports.filter((r) => r.kind === "staffPayments").map((r) => r.day)
    ).size,
    rows,
    daily,
  };
}

/** Staff report of the bars asked for (those the user may see), one per bar. */
export const report = query({
  args: {
    session: v.optional(v.string()),
    companies: v.array(v.string()),
    from: v.string(),
    to: v.string(),
  },
  handler: async (ctx, { session, companies, from, to }) => {
    if (!(DAY.test(from) && DAY.test(to)) || from > to) {
      throw new ConvexError("Período inválido.");
    }
    const out: NonNullable<Awaited<ReturnType<typeof barReport>>>[] = [];
    for (const company of companies.slice(0, 10)) {
      if (await canSee(ctx, session, company)) {
        const r = await barReport(ctx, company, from, to);
        if (r) {
          out.push(r);
        }
      }
    }
    return out;
  },
});

/** Marks a Lightspeed login as shared (left out of the averages) or a person. */
export const setGeneric = mutation({
  args: {
    session: v.optional(v.string()),
    company: v.string(),
    staffId: v.string(),
    generic: v.boolean(),
  },
  handler: async (ctx, { session, company, staffId, generic }) => {
    await requireStaff(ctx, session, [...PERMS], company);
    const old = await ctx.db
      .query("lsbStaffTags")
      .withIndex("by_company", (q) =>
        q.eq("company", company).eq("staffId", staffId)
      )
      .unique();
    const doc = { company, staffId, generic, updatedAt: Date.now() };
    if (old) {
      await ctx.db.replace(old._id, doc);
    } else {
      await ctx.db.insert("lsbStaffTags", doc);
    }
  },
});
