import { convexTest } from "convex-test";
import { describe, expect, it } from "vitest";
import { barStatus, DEFAULT_BAR_HOURS } from "../lib/inventory/bar-hours";
import { api } from "./_generated/api";
import schema from "./schema";

const modules = import.meta.glob("./**/*.ts");
const panel = { subject: "panel", issuer: "https://panel.test" };
const CODE = "5000291020706";

async function setup() {
  const t = convexTest(schema, modules);
  const { token } = await t
    .withIdentity(panel)
    .mutation(api.staff.setup, { name: "Admin", pin: "1234", device: "t" });
  await t.mutation(api.inv.saveGroup, {
    session: token,
    key: "grupo",
    name: "Grupo",
    companies: ["a", "b"],
  });
  const itemId = await t.mutation(api.inv.saveItem, {
    session: token,
    company: "a",
    name: "Gin Tanqueray 70cl",
    category: "spirits",
    unit: "ml",
    size: 700,
    container: "garrafa",
    barcodes: [CODE],
    emptyG: 500,
    fullG: 1150,
    abv: 43,
  });
  const countId = await t.mutation(api.inv.startCount, {
    session: token,
    company: "a",
  });
  return { t, token, itemId, countId };
}

describe("Count: bipar mode", () => {
  it("registers once, never adds a repeated scan, adds only when confirmed", async () => {
    const { t, token, itemId, countId } = await setup();
    const s = { session: token, countId };
    const lineFull = async () => {
      const d = await t.query(api.inv.countDetail, s);
      return d?.lines.find((l) => l.itemId === itemId)?.full;
    };

    expect(
      (await t.mutation(api.invscan.scan, { ...s, code: "999" })).status
    ).toBe("unknown");
    const first = await t.mutation(api.invscan.scan, { ...s, code: CODE });
    expect(first.status).toBe("registered");
    expect(await lineFull()).toBe(1);

    const again = await t.mutation(api.invscan.scan, { ...s, code: CODE });
    expect(again.status).toBe("duplicate");
    expect(await lineFull()).toBe(1);

    // What the user saw is stale: nothing is added
    await expect(
      t.mutation(api.invscan.addExtra, {
        ...s,
        itemId,
        code: CODE,
        extra: 2,
        expectedFull: 5,
      })
    ).rejects.toThrow("mudou");
    expect(await lineFull()).toBe(1);

    await t.mutation(api.invscan.addExtra, {
      ...s,
      itemId,
      code: CODE,
      extra: 2,
      expectedFull: 1,
    });
    expect(await lineFull()).toBe(3);
    await t.mutation(api.invscan.ignoreDuplicate, {
      ...s,
      itemId,
      code: CODE,
    });

    const h = await t.query(api.invscan.history, s);
    const g = h?.find((x) => x.code === CODE);
    expect(g?.scans.map((x) => x.kind)).toEqual([
      "ignored",
      "added",
      "duplicate",
      "registered",
    ]);
    expect(g?.counted?.full).toBe(3);

    // Clearing the history never touches what was counted
    await t.mutation(api.invscan.clearHistory, { ...s, code: CODE });
    expect(
      (await t.query(api.invscan.history, s))?.find((x) => x.code === CODE)
    ).toBe(undefined);
    expect(await lineFull()).toBe(3);
    await t.mutation(api.invscan.clearHistory, s);
    expect(await t.query(api.invscan.history, s)).toEqual([]);
    expect(await lineFull()).toBe(3);
  });

  it("keeps a line counted by hand (with open bottles) as it is", async () => {
    const { t, token, itemId, countId } = await setup();
    const s = { session: token, countId };
    await t.mutation(api.inv.saveCountLine, {
      ...s,
      itemId,
      full: 9,
      weights: [825],
      loose: 0,
    });
    const before = (await t.query(api.inv.countDetail, s))?.lines[0];
    const r = await t.mutation(api.invscan.scan, { ...s, code: CODE });
    expect(r.status).toBe("duplicate");
    const after = (await t.query(api.inv.countDetail, s))?.lines[0];
    expect(after).toEqual(before);

    await t.mutation(api.invscan.addExtra, {
      ...s,
      itemId,
      code: CODE,
      extra: 1,
      expectedFull: 9,
    });
    const added = (await t.query(api.inv.countDetail, s))?.lines[0];
    expect(added?.full).toBe(10);
    expect(added?.weights).toEqual([825]);
    expect(added?.qty).toBeCloseTo((before?.qty ?? 0) + 700, 3);
  });

  it("saves the bar hours and checks them", async () => {
    const { t, token } = await setup();
    const days = DEFAULT_BAR_HOURS.days.map((d) => ({
      ...d,
      open: "18:00",
      close: "02:00",
    }));
    await t.mutation(api.invscan.saveBarHours, {
      session: token,
      company: "a",
      days,
    });
    const h = await t.query(api.invscan.barHours, {
      session: token,
      company: "a",
    });
    expect(h.configured).toBe(true);
    expect(h.hours.days[3]?.open).toBe("18:00");
    await expect(
      t.mutation(api.invscan.saveBarHours, {
        session: token,
        company: "a",
        days: days.map((d) => ({ ...d, open: "25:00" })),
      })
    ).rejects.toThrow("HH:MM");
  });
});

describe("Bar hours", () => {
  // 2026-12-02 is a Wednesday; Malta is UTC+1 in December
  const at = (iso: string) => Date.parse(iso);
  const late = {
    timeZone: "Europe/Malta",
    days: Array.from({ length: 7 }, (_, i) =>
      i === 1
        ? { closed: true, open: "18:00", close: "02:00" }
        : { closed: false, open: "18:00", close: "02:00" }
    ),
  };

  it("is open in the evening and after midnight until closing", () => {
    expect(barStatus(late, at("2026-12-02T19:00:00Z"))).toEqual({
      open: true,
      label: "aberto até 02:00",
    });
    // Thursday 01:30 local: still Wednesday's shift
    expect(barStatus(late, at("2026-12-03T00:30:00Z")).open).toBe(true);
    // Thursday 03:00 local: closed, opens 18:00
    expect(barStatus(late, at("2026-12-03T02:00:00Z"))).toEqual({
      open: false,
      label: "abre às 18:00",
    });
  });

  it("skips closed days", () => {
    // Sunday 2026-12-06 03:00 local; Monday (1) closed → opens Tuesday
    const s = barStatus(late, at("2026-12-06T02:00:00Z"));
    expect(s.open).toBe(false);
    expect(s.label).toBe("abre às 18:00");
    const mon = barStatus(late, at("2026-12-07T10:00:00Z"));
    expect(mon).toEqual({ open: false, label: "abre amanhã às 18:00" });
  });

  it("handles a day shift that ends the same day", () => {
    const day = {
      timeZone: "Europe/Malta",
      days: Array.from({ length: 7 }, () => ({
        closed: false,
        open: "09:00",
        close: "17:00",
      })),
    };
    expect(barStatus(day, at("2026-12-02T10:00:00Z")).open).toBe(true);
    expect(barStatus(day, at("2026-12-02T17:00:00Z")).open).toBe(false);
  });
});
