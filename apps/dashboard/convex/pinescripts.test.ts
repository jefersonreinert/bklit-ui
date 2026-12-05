import { convexTest } from "convex-test";
import { describe, expect, it } from "vitest";
import { api } from "./_generated/api";
import schema from "./schema";

const modules = import.meta.glob("./**/*.ts");
const panel = { subject: "panel", issuer: "https://panel.test" };

const row = (over = {}) => ({
  sid: "s1",
  name: "RSI",
  source: '//@version=6\nindicator("RSI")\nplot(ta.rsi(close, 14))',
  onChart: true,
  updatedAt: 100,
  ...over,
});

describe("pinescripts", () => {
  it("needs the panel", async () => {
    const t = convexTest(schema, modules);
    expect(await t.query(api.pinescripts.list, {})).toBeNull();
    await expect(t.mutation(api.pinescripts.save, row())).rejects.toThrow();
  });

  it("saves, keeps the newest, and keeps deletes as tombstones", async () => {
    const t = convexTest(schema, modules).withIdentity(panel);
    expect(await t.mutation(api.pinescripts.save, row())).toBe("saved");
    expect(
      await t.mutation(api.pinescripts.save, row({ name: "old", updatedAt: 50 }))
    ).toBe("stale");
    await t.mutation(
      api.pinescripts.save,
      row({ inputs: '{"Período":7}', updatedAt: 200 })
    );
    let list = await t.query(api.pinescripts.list, {});
    expect(list).toHaveLength(1);
    expect(list?.[0]?.inputs).toBe('{"Período":7}');
    expect(list?.[0]?.name).toBe("RSI");

    await t.mutation(
      api.pinescripts.save,
      row({ deleted: true, source: "", updatedAt: 300 })
    );
    list = await t.query(api.pinescripts.list, {});
    expect(list?.[0]?.deleted).toBe(true);
    expect(list?.[0]?.source).toBe("");
    expect(list?.[0]?.inputs).toBeNull();
  });
});
