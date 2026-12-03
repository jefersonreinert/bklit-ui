import { describe, expect, it } from "vitest";
import {
  byGroup,
  hoursText,
  isCash,
  looksGeneric,
  perHour,
  sumPayments,
  sumStaff,
  totalOf,
} from "../lib/lightspeed/staff-report";

const day = (d: string, rows: Record<string, unknown>[]) => ({ day: d, rows });

describe("staff report", () => {
  const days = [
    day("2026-12-01", [
      {
        id: "1",
        title: ", Aylinne",
        gross: 10_000,
        net: 8000,
        orders: 4,
        covers: 8,
        minutes: 300,
        group: "Managers",
      },
      {
        id: "9",
        title: "WOLT",
        gross: 2000,
        net: 1700,
        orders: 1,
        minutes: 600,
      },
      { id: "5", title: "Asis", minutes: 480 },
      { id: "7", title: "Nobody" },
    ]),
    day("2026-12-02", [
      {
        id: "1",
        title: ", Aylinne",
        gross: 5000,
        net: 4000,
        orders: 2,
        covers: 3,
        minutes: 120,
      },
    ]),
  ];

  it("sums per employee over days, names from config first", () => {
    const rows = sumStaff(days, new Map([["5", "Asis Kumar"]]), new Map());
    expect(rows.map((r) => r.name)).toEqual(["Aylinne", "WOLT", "Asis Kumar"]);
    const a = rows[0];
    expect(a).toMatchObject({
      gross: 15_000,
      net: 12_000,
      orders: 6,
      minutes: 420,
      days: 2,
      group: "Managers",
    });
    expect(rows.find((r) => r.id === "5")?.days).toBe(1);
  });

  it("flags shared logins, overridable", () => {
    expect(looksGeneric("WOLT")).toBe(true);
    expect(looksGeneric("Limited, Sixteen")).toBe(true);
    expect(looksGeneric("STAFF")).toBe(true);
    expect(looksGeneric("Aylinne")).toBe(false);
    const rows = sumStaff(days, new Map(), new Map([["9", false]]));
    expect(rows.find((r) => r.id === "9")?.generic).toBe(false);
  });

  it("places days stored without a group with the current group map", () => {
    const rows = sumStaff(
      days,
      new Map(),
      new Map(),
      new Map([["5", "Sales"]])
    );
    expect(rows.find((r) => r.id === "5")?.group).toBe("Sales");
    expect(rows.find((r) => r.id === "1")?.group).toBe("Managers");
  });

  it("totals, groups, per hour and hours text", () => {
    const rows = sumStaff(days, new Map(), new Map());
    const t = totalOf(rows.filter((r) => !r.generic));
    expect(t.net).toBe(12_000);
    expect(perHour({ net: 12_000, minutes: 900 })).toBe(800);
    expect(perHour({ net: 1, minutes: 0 })).toBe(0);
    expect(byGroup(rows).map((g) => g.group)).toEqual([
      "Managers",
      "Sem grupo",
    ]);
    expect(hoursText(452)).toBe("7h32");
  });

  it("sums payments per employee and method over days", () => {
    const m = sumPayments([
      {
        day: "a",
        rows: [
          {
            id: "1",
            methods: [
              { code: "CASH", name: "Cash", checks: 2, total: 1605, tips: 0 },
              {
                code: "VISA",
                name: "Visa",
                checks: 12,
                total: 134_383,
                tips: 50,
              },
            ],
          },
        ],
      },
      {
        day: "b",
        rows: [
          {
            id: "1",
            methods: [
              { code: "CASH", name: "Cash", checks: 1, total: 500, tips: 100 },
            ],
          },
        ],
      },
    ]);
    expect(m.get("1")).toEqual([
      { code: "VISA", name: "Visa", checks: 12, total: 134_383, tips: 50 },
      { code: "CASH", name: "Cash", checks: 3, total: 2105, tips: 100 },
    ]);
    expect(isCash({ code: "CASH", name: "Cash" })).toBe(true);
    expect(isCash({ code: "VISA", name: "Visa" })).toBe(false);
  });
});
