"use node";

import { v } from "convex/values";
import { COT_INSTRUMENTS } from "../lib/cot/instruments";
import {
  type CotReport,
  expectedLatest,
  fetchCftc,
} from "../lib/cot/reports";
import { internal } from "./_generated/api";
import { internalAction } from "./_generated/server";

/**
 * The "cot sync" cron (Node runtime: the CFTC zip fallback streams ~20 MB
 * files). Stores through convex/cot.ts (storeYear); see that file.
 */

const FIRST_YEAR = 2006;
const REFRESH_MS = 6 * 60 * 60 * 1000;
const BACKFILL_PER_RUN = 3;
const REPORTS: CotReport[] = ["legacy", "tff", "disagg"];

const codesOf = (report: CotReport) =>
  COT_INSTRUMENTS.filter((i) => report === "legacy" || i.report === report);
async function loadYear(report: CotReport, year: number) {
  const list = codesOf(report);
  const data = await fetchCftc(
    report,
    list.map((i) => i.code),
    `${year}-01-01`,
    `${year}-12-31`
  );
  return list.map((i) => ({ key: i.key, rows: data.get(i.code) ?? [] }));
}

export const sync = internalAction({
  args: { force: v.optional(v.boolean()) },
  handler: async (ctx, a) => {
    const st = await ctx.runQuery(internal.cot.status, {});
    const now = Date.now();
    const thisYear = new Date(now).getUTCFullYear();
    const due = expectedLatest(now);
    const log: string[] = [];
    let backfills = 0;
    for (const report of REPORTS) {
      const s = st[report] ?? { years: [], newest: 0, fetchedAt: 0 };
      const stale =
        a.force ||
        !s.years.includes(thisYear) ||
        (s.newest < due && now - s.fetchedAt > 60 * 60 * 1000) ||
        now - s.fetchedAt > REFRESH_MS;
      try {
        if (stale) {
          await ctx.runMutation(internal.cot.storeYear, {
            report,
            year: thisYear,
            markets: await loadYear(report, thisYear),
          });
          log.push(`${report} ${thisYear} atualizado`);
          // early January: the last weeks of last year too
          if (new Date(now).getUTCMonth() === 0) {
            await ctx.runMutation(internal.cot.storeYear, {
              report,
              year: thisYear - 1,
              markets: await loadYear(report, thisYear - 1),
            });
          }
        }
        for (let y = thisYear - 1; y >= FIRST_YEAR && backfills < BACKFILL_PER_RUN; y--) {
          if (s.years.includes(y)) {
            continue;
          }
          await ctx.runMutation(internal.cot.storeYear, {
            report,
            year: y,
            markets: await loadYear(report, y),
          });
          backfills++;
          log.push(`${report} ${y} baixado`);
        }
      } catch (e) {
        log.push(`${report}: ${e instanceof Error ? e.message : "falhou"}`);
      }
    }
    if (log.length) {
      console.log(`cot sync: ${log.join(" · ")}`);
    }
    return log;
  },
});

