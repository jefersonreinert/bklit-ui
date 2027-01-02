import { ConvexError, v } from "convex/values";
import {
  internalMutation,
  internalQuery,
  mutation,
  type QueryCtx,
  query,
} from "./_generated/server";
import { requireStaff } from "./access";
import { lsbResolver } from "./sales";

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
    productDays: v.optional(v.array(v.any())),
    dayReports: v.optional(v.array(v.any())),
    sessionExpiresAt: v.optional(v.number()),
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
      // A failure for another reason (no internet) does not mean the login
      // came back: only a good sync clears the warning.
      needsLogin: !a.ok && (a.needsLogin || (prev?.needsLogin ?? false)),
      error: a.error,
      lastOk: a.ok ? a.takenAt : prev?.lastOk,
      location: a.location ?? prev?.location,
      sessionExpiresAt: a.sessionExpiresAt ?? prev?.sessionExpiresAt,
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
    let productDays = 0;
    for (const raw of a.productDays ?? []) {
      const d = raw as { day?: unknown; closed?: unknown; products?: unknown };
      if (typeof d.day !== "string" || !Array.isArray(d.products)) {
        continue;
      }
      const doc = {
        company,
        day: d.day,
        closed: d.closed === true,
        products: d.products,
        takenAt: a.takenAt,
      };
      const old = await ctx.db
        .query("lsbProductDays")
        .withIndex("by_company_day", (q) =>
          q.eq("company", company).eq("day", d.day as string)
        )
        .unique();
      if (!old) {
        await ctx.db.insert("lsbProductDays", doc);
        productDays++;
      } else if (
        old.closed !== doc.closed ||
        JSON.stringify(old.products) !== JSON.stringify(doc.products)
      ) {
        await ctx.db.replace(old._id, doc);
        productDays++;
      }
    }
    let dayReports = 0;
    for (const raw of a.dayReports ?? []) {
      const r = raw as { day?: unknown; kind?: unknown; data?: unknown };
      if (!(typeof r.day === "string" && typeof r.kind === "string")) {
        continue;
      }
      const old = await ctx.db
        .query("lsbDayReports")
        .withIndex("by_company_day", (q) =>
          q
            .eq("company", company)
            .eq("day", r.day as string)
            .eq("kind", r.kind as string)
        )
        .unique();
      const doc = { company, day: r.day, kind: r.kind, data: r.data ?? null };
      if (!old) {
        await ctx.db.insert("lsbDayReports", doc);
        dayReports++;
      } else if (JSON.stringify(old.data) !== JSON.stringify(doc.data)) {
        await ctx.db.replace(old._id, doc);
        dayReports++;
      }
    }
    return {
      days: daysChanged,
      reports: a.reports.length,
      productDays,
      dayReports,
    };
  },
});

/** Companies with Lightspeed Backoffice data (for the Dashboard picker). */
export const companies = query({
  args: { session: v.optional(v.string()) },
  handler: async (ctx, { session }) => {
    const rows = await ctx.db.query("lsbSync").collect();
    const out: { company: string; name: string }[] = [];
    for (const r of rows) {
      if (await canSee(ctx, session, r.company)) {
        out.push({
          company: r.company,
          name:
            (r.location as { name?: string } | undefined)?.name ?? r.company,
        });
      }
    }
    return out;
  },
});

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

/**
 * "Todos os bares": per bar, the daily rows of the period (and of the period
 * before) the user can see, for the comparison on the Dashboard.
 */
export const overviewAll = query({
  args: {
    session: v.optional(v.string()),
    period: v.optional(v.string()),
    from: v.optional(v.string()),
    to: v.optional(v.string()),
  },
  handler: async (ctx, { session, period, from, to }) => {
    const syncs = await ctx.db.query("lsbSync").collect();
    const bars: unknown[] = [];
    for (const sync of syncs) {
      if (!(await canSee(ctx, session, sync.company))) {
        continue;
      }
      const any =
        from && to
          ? { from, to }
          : await ctx.db
              .query("lsbReports")
              .withIndex("by_key", (q) =>
                q.eq("company", sync.company).eq("period", period ?? "today")
              )
              .first();
      if (!any) {
        continue;
      }
      const len = dayDiff(any.from, any.to) + 1;
      const prevTo = len === 1 ? addDays(any.from, -7) : addDays(any.from, -1);
      const prevFrom = addDays(any.from, len === 1 ? -7 : -len);
      const rows = await ctx.db
        .query("lsbDays")
        .withIndex("by_company_day", (q) =>
          q.eq("company", sync.company).gte("day", prevFrom).lte("day", any.to)
        )
        .collect();
      const strip = ({
        _id,
        _creationTime,
        company: _c,
        ...r
      }: (typeof rows)[number]) => r;
      bars.push({
        company: sync.company,
        name:
          (sync.location as { name?: string } | undefined)?.name ??
          sync.company,
        currency:
          (sync.location as { currency?: string } | undefined)?.currency ??
          "EUR",
        lastOk: sync.lastOk ?? null,
        needsLogin: sync.needsLogin,
        sessionExpiresAt: sync.sessionExpiresAt ?? null,
        range: { from: any.from, to: any.to },
        days: rows.filter((d) => d.day >= any.from).map(strip),
        prevDays: rows
          .filter((d) => d.day >= prevFrom && d.day <= prevTo)
          .map(strip),
      });
    }
    return bars;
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
      // A single day compares with the same weekday of the week before
      // (as the Backoffice does); longer periods with the period before.
      const len = dayDiff(range.from, range.to) + 1;
      const prevTo =
        len === 1 ? addDays(range.from, -7) : addDays(range.from, -1);
      const prevFrom = addDays(range.from, len === 1 ? -7 : -len);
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
      prevDays = all
        .filter((d) => d.day >= prevFrom && d.day <= prevTo)
        .map(strip);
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

/* --------------------------- sales per product --------------------------- */

const PRODUCT_SUMS = [
  "qty",
  "gross",
  "net",
  "tax",
  "discQty",
  "disc",
  "offQty",
  "off",
  "lossQty",
  "loss",
  "retQty",
  "ret",
  "cost",
] as const;

/**
 * Sales per product over a period (the Dashboard's periods), with whether
 * each product already takes stock out (has a technical sheet).
 */
export const products = query({
  args: {
    session: v.optional(v.string()),
    company: v.string(),
    period: v.optional(v.string()),
    from: v.optional(v.string()),
    to: v.optional(v.string()),
  },
  handler: async (ctx, { session, company, period, from, to }) => {
    await requireStaff(ctx, session, [...PERMS], company);
    const any =
      from && to
        ? { from, to }
        : await ctx.db
            .query("lsbReports")
            .withIndex("by_key", (q) =>
              q.eq("company", company).eq("period", period ?? "today")
            )
            .first();
    if (!any) {
      return null;
    }
    const days = await ctx.db
      .query("lsbProductDays")
      .withIndex("by_company_day", (q) =>
        q.eq("company", company).gte("day", any.from).lte("day", any.to)
      )
      .collect();
    const resolve = await lsbResolver(ctx, company);
    const map = new Map<string, Record<string, unknown> & { days: number }>();
    for (const d of days) {
      for (const raw of d.products as Record<string, unknown>[]) {
        const id = String(raw.id);
        const row =
          map.get(id) ??
          ({
            id,
            name: String(raw.name ?? ""),
            group: String(raw.group ?? ""),
            days: 0,
            ...Object.fromEntries(PRODUCT_SUMS.map((k) => [k, 0])),
          } as Record<string, unknown> & { days: number });
        for (const k of PRODUCT_SUMS) {
          row[k] = (Number(row[k]) || 0) + (Number(raw[k]) || 0);
        }
        row.days += 1;
        map.set(id, row);
      }
    }
    const rows = [...map.values()].map((r) => ({
      ...r,
      stock: resolve(String(r.id), String(r.name)),
    }));
    return {
      range: { from: any.from, to: any.to },
      closedDays: days.filter((d) => d.closed).length,
      openDays: days.filter((d) => !d.closed).length,
      products: rows,
    };
  },
});

/* ------------------------------ date ranges ------------------------------ */

type Row = Record<string, unknown>;
const num = (x: unknown) => Number(x) || 0;

/** Sums rows by `id`, adding the numeric `fields` and keeping the rest. */
function sumBy(lists: unknown[], fields: string[], key = "id") {
  const map = new Map<string, Row>();
  for (const list of lists) {
    for (const r of (Array.isArray(list) ? list : []) as Row[]) {
      const k = String(r[key] ?? r.name ?? "");
      const row = map.get(k) ?? {
        ...r,
        ...Object.fromEntries(fields.map((f) => [f, 0])),
      };
      for (const f of fields) {
        row[f] = num(row[f]) + num(r[f]);
      }
      map.set(k, row);
    }
  }
  return [...map.values()];
}

const REDUCTIONS = [
  "comps",
  "discounts",
  "voids",
  "refunds",
  "losses",
] as const;

function sumReductions(list: unknown[]) {
  const out: Record<string, { items: Row[]; total_reduction: number }> = {};
  for (const k of REDUCTIONS) {
    const items = new Map<string, Row>();
    let total = 0;
    for (const r of list as Row[]) {
      const g = (r?.[k] ?? {}) as { items?: Row[]; total_reduction?: number };
      total += num(g.total_reduction);
      for (const i of g.items ?? []) {
        const id = `${i.description}|${i.reference}`;
        const row = items.get(id) ?? { ...i, total_reduction: 0 };
        row.total_reduction = num(row.total_reduction) + num(i.total_reduction);
        items.set(id, row);
      }
    }
    out[k] = { items: [...items.values()], total_reduction: total };
  }
  return out;
}

/**
 * Everything the Dashboard (and the report) shows for any date range,
 * summed from the per-day tables. Hourly sales, Tempo and time of day come
 * from the fixed-period reports when `period` matches the range.
 */
export const range = query({
  args: {
    session: v.optional(v.string()),
    company: v.string(),
    from: v.string(),
    to: v.string(),
    period: v.optional(v.string()),
  },
  handler: async (ctx, { session, company, from, to, period }) => {
    await requireStaff(ctx, session, [...PERMS], company);
    const sync = await ctx.db
      .query("lsbSync")
      .withIndex("by_company", (q) => q.eq("company", company))
      .unique();
    if (!sync) {
      return null;
    }
    const len = dayDiff(from, to) + 1;
    const prevTo = len === 1 ? addDays(from, -7) : addDays(from, -1);
    const prevFrom = addDays(from, len === 1 ? -7 : -len);
    const all = await ctx.db
      .query("lsbDays")
      .withIndex("by_company_day", (q) =>
        q.eq("company", company).gte("day", prevFrom).lte("day", to)
      )
      .collect();
    const strip = ({
      _id,
      _creationTime,
      company: _c,
      ...r
    }: (typeof all)[number]) => r;
    const days = all.filter((d) => d.day >= from).map(strip);
    const prevDays = all
      .filter((d) => d.day >= prevFrom && d.day <= prevTo)
      .map(strip);

    const dr = await ctx.db
      .query("lsbDayReports")
      .withIndex("by_company_day", (q) =>
        q.eq("company", company).gte("day", from).lte("day", `${to}~`)
      )
      .collect();
    const of = (kind: string) =>
      dr.filter((r) => r.kind === kind).map((r) => r.data);
    const reportDays = new Set(dr.map((r) => r.day));

    const productDays = await ctx.db
      .query("lsbProductDays")
      .withIndex("by_company_day", (q) =>
        q.eq("company", company).gte("day", from).lte("day", to)
      )
      .collect();
    const products = productDays.flatMap((d) => d.products as Row[]);
    const groups = sumBy(
      products.map((p) => [
        {
          ...p,
          product_group_name: p.group,
          gross_sales: p.gross,
          net_sales: p.net,
        },
      ]),
      ["gross_sales", "net_sales"],
      "product_group_name"
    );
    const items = sumBy(
      products.map((p) => [
        {
          item_id: p.id,
          item_name: p.name,
          total_sold: p.qty,
          total_gross_sales: p.gross,
        },
      ]),
      ["total_sold", "total_gross_sales"],
      "item_id"
    );
    // Weekday averages from the days (0 = Monday)
    const dow = new Map<number, Row>();
    for (const d of days) {
      const wd = (new Date(`${d.day}T12:00:00Z`).getUTCDay() + 6) % 7;
      const r = dow.get(wd) ?? {
        day_of_week: wd,
        total_gross_sales: 0,
        total_transactions: 0,
        trading_day_count: 0,
      };
      r.total_gross_sales = num(r.total_gross_sales) + d.gross;
      r.total_transactions = num(r.total_transactions) + d.orders;
      r.trading_day_count = num(r.trading_day_count) + 1;
      dow.set(wd, r);
    }
    // One "shift" row per day (business day 05:30–05:30)
    const shifts = {
      items: days.map((d) => ({
        business_day_from: d.day,
        business_day_to: d.day,
        totals: [
          {
            name: "",
            guest_checks: d.orders,
            gross_sales: d.gross,
            gross_order_average: d.orders ? Math.round(d.gross / d.orders) : 0,
          },
        ],
      })),
    };

    const reports: Record<string, { data: unknown }> = {
      payments: { data: sumBy(of("payments"), ["total", "guest_checks"]) },
      taxes: { data: sumBy(of("taxes"), ["total", "guest_checks"]) },
      profiles: {
        data: sumBy(of("profiles"), ["gross_sales", "guest_checks", "covers"]),
      },
      staff: {
        data: sumBy(of("staff"), [
          "gross",
          "net",
          "orders",
          "covers",
          "comps",
          "discounts",
          "voids",
          "minutes",
          "paid",
          "tips",
        ]),
      },
      reductions: { data: sumReductions(of("reductions")) },
      groups: { data: groups },
      items: { data: items },
      dow: { data: [...dow.values()] },
      shifts: { data: shifts },
    };
    // Fixed period that matches the range: hourly, Tempo, time of day
    if (period) {
      const fixed = await ctx.db
        .query("lsbReports")
        .withIndex("by_key", (q) =>
          q.eq("company", company).eq("period", period)
        )
        .collect();
      for (const r of fixed) {
        if (
          r.from === from &&
          r.to === to &&
          ["hours", "tempo", "tod"].includes(r.kind)
        ) {
          reports[r.kind] = { data: r.data };
        }
      }
    }
    const config = await ctx.db
      .query("lsbReports")
      .withIndex("by_key", (q) =>
        q.eq("company", company).eq("period", "config")
      )
      .collect();
    const first = await ctx.db
      .query("lsbDays")
      .withIndex("by_company_day", (q) => q.eq("company", company))
      .first();
    return {
      sync: {
        takenAt: sync.takenAt,
        lastOk: sync.lastOk ?? null,
        ok: sync.ok,
        needsLogin: sync.needsLogin,
        error: sync.error ?? null,
        location: sync.location ?? null,
        sessionExpiresAt: sync.sessionExpiresAt ?? null,
      },
      range: { from, to },
      firstDay: first?.day ?? null,
      coverage: {
        days: days.length,
        withReports: days.filter((d) => reportDays.has(d.day)).length,
      },
      days,
      prevDays,
      reports,
      config: Object.fromEntries(config.map((r) => [r.kind, r.data])),
    };
  },
});

/* ---------------------------- "Renovar login" ---------------------------- */

const LOGIN_ACTIVE_MS = 25 * 60_000;
const LOGIN_PERMS = ["settings"] as const;

/** Asks the VPS login agent to open the Lightspeed login of a bar. */
export const requestLogin = mutation({
  args: { session: v.optional(v.string()), company: v.string() },
  handler: async (ctx, { session, company }) => {
    const user = await requireStaff(ctx, session, [...LOGIN_PERMS], company);
    const sync = await ctx.db
      .query("lsbSync")
      .withIndex("by_company", (q) => q.eq("company", company))
      .unique();
    if (!sync) {
      throw new ConvexError("Este bar não está ligado à Lightspeed.");
    }
    const last = await ctx.db
      .query("lsbLogins")
      .withIndex("by_company", (q) => q.eq("company", company))
      .order("desc")
      .first();
    if (
      last &&
      ["requested", "opening", "open"].includes(last.status) &&
      Date.now() - last.requestedAt < LOGIN_ACTIVE_MS
    ) {
      return last._id;
    }
    return await ctx.db.insert("lsbLogins", {
      company,
      status: "requested",
      requestedAt: Date.now(),
      requestedBy: (user as { name?: string }).name ?? "",
    });
  },
});

/** The latest login request of a bar (link and screen password while open). */
export const loginState = query({
  args: { session: v.optional(v.string()), company: v.string() },
  handler: async (ctx, { session, company }) => {
    await requireStaff(ctx, session, [...LOGIN_PERMS], company);
    const last = await ctx.db
      .query("lsbLogins")
      .withIndex("by_company", (q) => q.eq("company", company))
      .order("desc")
      .first();
    if (!last) {
      return null;
    }
    const stale =
      ["requested", "opening", "open"].includes(last.status) &&
      Date.now() - last.requestedAt > LOGIN_ACTIVE_MS;
    return {
      status: stale ? ("closed" as const) : last.status,
      requestedAt: last.requestedAt,
      finishedAt: last.finishedAt ?? null,
      error: last.error ?? null,
      url: last.status === "open" && !stale ? (last.url ?? null) : null,
      screenPassword:
        last.status === "open" && !stale ? (last.screenPassword ?? null) : null,
    };
  },
});

/** The active login of a bar (requested, opening or open, not stale). */
async function activeLogin(ctx: QueryCtx, company: string) {
  const last = await ctx.db
    .query("lsbLogins")
    .withIndex("by_company", (q) => q.eq("company", company))
    .order("desc")
    .first();
  return last &&
    ["requested", "opening", "open"].includes(last.status) &&
    Date.now() - last.requestedAt < LOGIN_ACTIVE_MS
    ? last
    : null;
}

/** Latest picture of the bar's login window, while a login is open. */
export const loginFrame = query({
  args: { session: v.optional(v.string()), company: v.string() },
  handler: async (ctx, { session, company }) => {
    await requireStaff(ctx, session, [...LOGIN_PERMS], company);
    const login = await activeLogin(ctx, company);
    if (!login || login.status !== "open") {
      return null;
    }
    const f = await ctx.db
      .query("lsbLoginFrames")
      .withIndex("by_login", (q) => q.eq("loginId", login._id))
      .first();
    return f ? { data: f.data, w: f.w, h: f.h, at: f.at } : null;
  },
});

/** A click (in picture pixels), text or a key for the login window. */
export const loginInput = mutation({
  args: {
    session: v.optional(v.string()),
    company: v.string(),
    kind: v.union(v.literal("click"), v.literal("type"), v.literal("key")),
    x: v.optional(v.number()),
    y: v.optional(v.number()),
    text: v.optional(v.string()),
  },
  handler: async (ctx, { session, company, kind, x, y, text }) => {
    await requireStaff(ctx, session, [...LOGIN_PERMS], company);
    const login = await activeLogin(ctx, company);
    if (!login || login.status !== "open") {
      throw new ConvexError("A janela de login deste bar não está aberta.");
    }
    await ctx.db.insert("lsbLoginInputs", {
      loginId: login._id,
      kind,
      x,
      y,
      text: text?.slice(0, 200),
      at: Date.now(),
    });
  },
});

/**
 * Login agent: stores the newest picture of the window (one per login) and
 * hands over (and removes) the clicks and typing sent since.
 */
export const loginRemote = internalMutation({
  args: {
    id: v.string(),
    data: v.optional(v.string()),
    w: v.optional(v.number()),
    h: v.optional(v.number()),
  },
  handler: async (ctx, a) => {
    const id = ctx.db.normalizeId("lsbLogins", a.id);
    const login = id ? await ctx.db.get(id) : null;
    if (!(id && login)) {
      return [];
    }
    const old = await ctx.db
      .query("lsbLoginFrames")
      .withIndex("by_login", (q) => q.eq("loginId", id))
      .collect();
    const open = login.status === "open";
    for (const f of old) {
      await ctx.db.delete(f._id);
    }
    if (open && a.data && a.w && a.h) {
      await ctx.db.insert("lsbLoginFrames", {
        loginId: id,
        company: login.company,
        data: a.data,
        w: a.w,
        h: a.h,
        at: Date.now(),
      });
    }
    const inputs = await ctx.db
      .query("lsbLoginInputs")
      .withIndex("by_login", (q) => q.eq("loginId", id))
      .collect();
    for (const i of inputs) {
      await ctx.db.delete(i._id);
    }
    return open
      ? inputs.map((i) => ({ kind: i.kind, x: i.x, y: i.y, text: i.text }))
      : [];
  },
});

export const pendingLogins = internalQuery({
  args: {},
  handler: async (ctx) => {
    // Also logins left open/opening when the agent restarted (one agent
    // serves one login at a time, so it never picks up its own twice)
    const rows = [];
    for (const status of ["requested", "opening", "open"] as const) {
      rows.push(
        ...(await ctx.db
          .query("lsbLogins")
          .withIndex("by_status", (q) => q.eq("status", status))
          // Newest first: old unanswered requests must not hide a new one
          .order("desc")
          .take(10))
      );
    }
    rows.sort((x, y) => y.requestedAt - x.requestedAt);
    return rows
      .filter((r) => Date.now() - r.requestedAt < LOGIN_ACTIVE_MS)
      .map((r) => ({
        id: r._id,
        company: r.company,
        requestedAt: r.requestedAt,
      }));
  },
});

export const setLoginState = internalMutation({
  args: {
    id: v.string(),
    status: v.union(
      v.literal("opening"),
      v.literal("open"),
      v.literal("done"),
      v.literal("failed"),
      v.literal("closed")
    ),
    url: v.optional(v.string()),
    screenPassword: v.optional(v.string()),
    error: v.optional(v.string()),
  },
  handler: async (ctx, a) => {
    const id = ctx.db.normalizeId("lsbLogins", a.id);
    if (!id) {
      return;
    }
    const patch: Record<string, unknown> = { status: a.status };
    if (a.status === "open") {
      patch.url = a.url;
      patch.screenPassword = a.screenPassword;
      patch.openedAt = Date.now();
    }
    if (["done", "failed", "closed"].includes(a.status)) {
      patch.finishedAt = Date.now();
      // The link and password are useless after this: do not keep them
      patch.url = undefined;
      patch.screenPassword = undefined;
    }
    if (a.error) {
      patch.error = a.error;
    }
    await ctx.db.patch(id, patch);
  },
});
