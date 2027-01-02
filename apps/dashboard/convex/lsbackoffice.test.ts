import { convexTest } from "convex-test";
import { describe, expect, it } from "vitest";
import { api, internal } from "./_generated/api";
import schema from "./schema";

const modules = import.meta.glob("./**/*.ts");
const panel = { subject: "panel", issuer: "https://panel.test" };

const day = (d: string, gross: number, orders: number) => ({
  company: "main",
  day: d,
  closed: true,
  gross,
  grossWithCovers: gross,
  net: Math.round(gross / 1.18),
  orders,
  covers: orders * 2,
  ordersNoCovers: 0,
  comps: 0,
  discounts: 0,
  voids: 0,
  refunds: 0,
  losses: 0,
  taxes: gross - Math.round(gross / 1.18),
  tips: 0,
  surcharges: 0,
  total: gross,
  paid: gross,
  sodUnpaid: 0,
  eodUnpaid: 0,
  sodUnpaidChecks: 0,
  eodUnpaidChecks: 0,
  staffMinutes: 600,
});

describe("lsbackoffice.ingest", () => {
  it("keeps the login warning until a good sync", async () => {
    const t = convexTest(schema, modules);
    const send = async (ok: boolean, needsLogin: boolean) => {
      await t.mutation(internal.lsbackoffice.ingest, {
        company: "main",
        takenAt: Date.now(),
        ms: 1,
        ok,
        needsLogin,
        days: [],
        reports: [],
      });
      return await t.run(
        async (ctx) => (await ctx.db.query("lsbSync").first())?.needsLogin
      );
    };
    // No internet on a bar that was fine: not a login problem
    expect(await send(false, false)).toBe(false);
    expect(await send(false, true)).toBe(true);
    // No internet after the login ran out: still needs a login
    expect(await send(false, false)).toBe(true);
    expect(await send(true, false)).toBe(false);
  });
});

describe("lsbackoffice.range", () => {
  it("sums any date range from the per-day tables", async () => {
    const t = convexTest(schema, modules);
    const { token } = await t
      .withIdentity(panel)
      .mutation(api.staff.setup, { name: "Admin", pin: "1234", device: "t" });
    await t.run(async (ctx) => {
      await ctx.db.insert("lsbSync", {
        company: "main",
        takenAt: 1,
        ms: 1,
        ok: true,
        needsLogin: false,
        lastOk: 1,
      });
      for (const [d, g, o] of [
        ["2026-11-01", 1000, 2],
        ["2026-11-02", 2000, 4],
        ["2026-11-03", 3000, 6],
        ["2026-11-04", 500, 1],
      ] as const) {
        await ctx.db.insert("lsbDays", day(d, g, o));
      }
      const pay = (d: string, card: number, cash: number) =>
        ctx.db.insert("lsbDayReports", {
          company: "main",
          day: d,
          kind: "payments",
          data: [
            { id: "C", name: "Card", total: card, guest_checks: 1 },
            { id: "M", name: "Cash", total: cash, guest_checks: 1 },
          ],
        });
      await pay("2026-11-02", 1500, 500);
      await pay("2026-11-03", 2000, 1000);
      for (const d of ["2026-11-02", "2026-11-03"]) {
        await ctx.db.insert("lsbDayReports", {
          company: "main",
          day: d,
          kind: "reductions",
          data: {
            comps: {
              items: [
                {
                  description: "Staff",
                  reference: "Staff",
                  total_reduction: 100,
                },
              ],
              total_reduction: 100,
            },
          },
        });
        await ctx.db.insert("lsbProductDays", {
          company: "main",
          day: d,
          closed: true,
          takenAt: 1,
          products: [
            {
              id: "P1",
              name: "Pint",
              group: "Beer",
              qty: 3,
              gross: 1800,
              net: 1525,
            },
            {
              id: "P2",
              name: "Steak",
              group: "Food",
              qty: 1,
              gross: 2500,
              net: 2119,
            },
          ],
        });
      }
    });
    const r = await t.query(api.lsbackoffice.range, {
      session: token,
      company: "main",
      from: "2026-11-02",
      to: "2026-11-03",
    });
    expect(r?.days.map((d) => d.day)).toEqual(["2026-11-02", "2026-11-03"]);
    // Previous period of the same length: 31/10–01/11
    expect(r?.prevDays.map((d) => d.day)).toEqual(["2026-11-01"]);
    const pay = r?.reports.payments?.data as { name: string; total: number }[];
    expect(pay.map((p) => [p.name, p.total])).toEqual([
      ["Card", 3500],
      ["Cash", 1500],
    ]);
    const red = r?.reports.reductions?.data as Record<
      string,
      { total_reduction: number; items: unknown[] }
    >;
    expect(red.comps?.total_reduction).toBe(200);
    expect(red.comps?.items).toHaveLength(1);
    const groups = r?.reports.groups?.data as {
      product_group_name: string;
      gross_sales: number;
    }[];
    expect(groups.map((g) => [g.product_group_name, g.gross_sales])).toEqual([
      ["Beer", 3600],
      ["Food", 5000],
    ]);
    expect(r?.coverage).toEqual({ days: 2, withReports: 2 });
    expect(r?.firstDay).toBe("2026-11-01");

    // A range with days still missing their breakdowns says so
    const all = await t.query(api.lsbackoffice.range, {
      session: token,
      company: "main",
      from: "2026-11-01",
      to: "2026-11-04",
    });
    expect(all?.coverage).toEqual({ days: 4, withReports: 2 });

    const prods = await t.query(api.lsbackoffice.products, {
      session: token,
      company: "main",
      from: "2026-11-02",
      to: "2026-11-03",
    });
    expect(
      prods?.products.find((p) => (p as { id?: string }).id === "P1")
    ).toMatchObject({ qty: 6, gross: 3600, days: 2 });
  });
});
