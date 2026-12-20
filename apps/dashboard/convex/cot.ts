import { v } from "convex/values";
import { COT_INSTRUMENTS } from "../lib/cot/instruments";
import type { CotReport, CotWeek } from "../lib/cot/reports";
import {
  internalMutation,
  internalQuery,
  query,
} from "./_generated/server";

/**
 * Commitments of Traders kept on the platform: the "cot sync" cron
 * (convex/cotSync.ts) reads the CFTC (public data, no key; API or the
 * yearly zip files) and stores every market's weekly rows by report and
 * year here, so the app has the reports even when the CFTC is down.
 */

const REPORTS: CotReport[] = ["legacy", "tff", "disagg"];

const week = v.object({
  t: v.number(),
  oi: v.number(),
  l: v.array(v.number()),
  s: v.array(v.number()),
});

const codesOf = (report: CotReport) =>
  COT_INSTRUMENTS.filter((i) => report === "legacy" || i.report === report);

/** What is stored: per report, the years present and the newest row. */
export const status = internalQuery({
  args: {},
  handler: async (ctx) => {
    const out: Record<string, { years: number[]; newest: number; fetchedAt: number }> = {};
    for (const report of REPORTS) {
      // one market is enough to know the years (all are stored together)
      const first = codesOf(report)[0];
      if (!first) {
        continue;
      }
      const docs = await ctx.db
        .query("cotYears")
        .withIndex("by_key", (q) => q.eq("key", first.key).eq("report", report))
        .collect();
      out[report] = {
        years: docs.map((d) => d.year),
        newest: Math.max(0, ...docs.map((d) => d.rows.at(-1)?.t ?? 0)),
        fetchedAt: Math.max(0, ...docs.map((d) => d.fetchedAt)),
      };
    }
    return out;
  },
});

export const storeYear = internalMutation({
  args: {
    report: v.string(),
    year: v.number(),
    markets: v.array(v.object({ key: v.string(), rows: v.array(week) })),
  },
  handler: async (ctx, a) => {
    const now = Date.now();
    for (const m of a.markets) {
      const doc = await ctx.db
        .query("cotYears")
        .withIndex("by_key", (q) =>
          q.eq("key", m.key).eq("report", a.report).eq("year", a.year)
        )
        .unique();
      if (doc) {
        await ctx.db.patch(doc._id, { rows: m.rows, fetchedAt: now });
      } else {
        await ctx.db.insert("cotYears", {
          key: m.key,
          report: a.report,
          year: a.year,
          rows: m.rows,
          fetchedAt: now,
        });
      }
    }
  },
});

const rowsOf = (docs: { year: number; rows: CotWeek[] }[]) =>
  docs.sort((x, y) => x.year - y.year).flatMap((d) => d.rows);

/** One market: legacy + its detailed report since `fromYear`. */
export const series = query({
  args: { key: v.string(), fromYear: v.number() },
  handler: async (ctx, a) => {
    const inst = COT_INSTRUMENTS.find((i) => i.key === a.key);
    if (!inst) {
      return null;
    }
    const read = async (report: CotReport) =>
      rowsOf(
        await ctx.db
          .query("cotYears")
          .withIndex("by_key", (q) =>
            q.eq("key", inst.key).eq("report", report).gte("year", a.fromYear)
          )
          .collect()
      );
    const fetched = await ctx.db
      .query("cotYears")
      .withIndex("by_key", (q) => q.eq("key", inst.key).eq("report", "legacy"))
      .order("desc")
      .first();
    return {
      legacy: await read("legacy"),
      detail: await read(inst.report),
      fetchedAt: fetched?.fetchedAt ?? 0,
    };
  },
});

/** Every market's legacy rows since `fromYear` (the board). */
export const board = query({
  args: { fromYear: v.number() },
  handler: async (ctx, a) => {
    const out: { key: string; weeks: CotWeek[] }[] = [];
    let fetchedAt = 0;
    for (const i of COT_INSTRUMENTS) {
      const docs = await ctx.db
        .query("cotYears")
        .withIndex("by_key", (q) =>
          q.eq("key", i.key).eq("report", "legacy").gte("year", a.fromYear)
        )
        .collect();
      fetchedAt = Math.max(fetchedAt, ...docs.map((d) => d.fetchedAt));
      out.push({ key: i.key, weeks: rowsOf(docs) });
    }
    return { markets: out, fetchedAt };
  },
});
