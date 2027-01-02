import { convexTest } from "convex-test";
import { describe, expect, it } from "vitest";
import { wmKey } from "../lib/inventory/match";
import { api } from "./_generated/api";
import schema from "./schema";

const modules = import.meta.glob("./**/*.ts");
const panel = { subject: "panel", issuer: "https://panel.test" };
const WINE = "MARSOVIN ANTONIN NOIR";
const KEY = wmKey("33", WINE);

async function setup() {
  const t = convexTest(schema, modules);
  const { token } = await t
    .withIdentity(panel)
    .mutation(api.staff.setup, { name: "Admin", pin: "1234", device: "t" });
  const at = { session: token, company: "vino" };
  await t.run((ctx) =>
    ctx.db.insert("wmState", {
      company: "vino",
      takenAt: 1,
      syncedAt: 1,
      ms: 1,
      node: {},
      dispensers: [],
      positions: [],
      wines: [
        { sku: "33", name: WINE, title1: "ANTONIN NOIR", title2: "BORDEAUX BLEND", origin: "MLT", vintage: "2024", producer: "CASSAR", volumeMl: 750 },
      ],
    })
  );
  const item = await t.mutation(api.inv.saveItem, {
    ...at,
    name: "Antonin Rouge",
    category: "wine",
    unit: "ml",
    size: 750,
    container: "garrafa",
    barcodes: ["5352206072271"],
  });
  return { t, at, item };
}

describe("flyers", () => {
  it("fills a draft from the wine and its linked stock item", async () => {
    const { t, at, item } = await setup();
    await t.mutation(api.barcodes.link, { ...at, sku: KEY, itemId: item });
    await t.mutation(api.flyers.create, { ...at, wmKey: KEY });
    const [f] = await t.query(api.flyers.list, at);
    expect(f?.status).toBe("draft");
    expect(f?.itemId).toBe(item);
    expect(f?.facts.name).toBe("Antonin Rouge");
    expect(f?.facts.ean).toBe("5352206072271");
    expect(f?.unsure).toContain("vintage");
    // The portal's "producer" is the importer
    expect(JSON.stringify(f?.facts)).not.toMatch(/cassar/i);
    const s = await t.query(api.flyers.subjects, at);
    expect(s.map((x) => [x.kind, x.flyers])).toEqual([["wm", 1]]);
  });

  it("is approved only when confirmed, and an edit reopens it", async () => {
    const { t, at } = await setup();
    const id = await t.mutation(api.flyers.create, { ...at, wmKey: KEY });
    await expect(t.mutation(api.flyers.approve, { ...at, id })).rejects.toThrow(/Confirme/);
    const look = { crest: "grapes", art: "vineyard", paper: "A4", tone: "cream" } as const;
    const facts = { name: "Antonin Noir", vintage: "2024" };
    await t.mutation(api.flyers.save, { ...at, id, facts, unsure: [], ...look });
    await t.mutation(api.flyers.approve, { ...at, id });
    expect((await t.query(api.flyers.list, at))[0]?.status).toBe("approved");
    await expect(
      t.mutation(api.flyers.save, { ...at, id, facts: { ...facts, ean: "5352206072272" }, unsure: [], ...look })
    ).rejects.toThrow(/código de barras/);
    await t.mutation(api.flyers.save, { ...at, id, facts: { ...facts, vintage: "2023" }, unsure: [], ...look });
    const [f] = await t.query(api.flyers.list, at);
    expect([f?.status, f?.approvedBy, f?.sources.vintage]).toEqual(["draft", undefined, "owner"]);
  });

  it("keeps each bar's flyers apart and needs a login", async () => {
    const { t, at } = await setup();
    const id = await t.mutation(api.flyers.create, { ...at, wmKey: KEY });
    await expect(t.query(api.flyers.list, { company: "vino" })).rejects.toThrow();
    await expect(
      t.mutation(api.flyers.remove, { ...at, company: "pub", id })
    ).rejects.toThrow();
    await t.mutation(api.flyers.remove, { ...at, id });
    expect(await t.query(api.flyers.list, at)).toEqual([]);
  });

  it("creates a stock item for a wine that has none", async () => {
    const { t, at, item } = await setup();
    const made = await t.mutation(api.barcodes.link, { ...at, sku: KEY });
    expect(made).not.toBe(item);
    const row = (await t.query(api.barcodes.context, at)).find((r) => r.sku === KEY);
    expect([row?.linked, row?.itemId]).toEqual([true, made]);
  });

  it("opens one wine only, whatever the size of the bar", async () => {
    const { t, at } = await setup();
    const rows = await t.query(api.barcodes.context, { ...at, sku: KEY });
    expect(rows.map((r) => r.wine)).toEqual([WINE]);
    expect(await t.query(api.barcodes.context, { ...at, sku: "x" })).toEqual([]);
  });

  it("starts from a photo alone and keeps what a person confirmed", async () => {
    const { t, at } = await setup();
    const id = await t.mutation(api.flyers.create, { ...at, blank: true });
    const get = async () =>
      (await t.query(api.flyers.list, at)).find((f) => f._id === id);
    const before = await get();
    expect(before?.unsure).toContain("name");
    await t.mutation(api.flyers.saveResearch, {
      ...at,
      id,
      concept: { style: "vintage" },
      facts: [
        { key: "name", value: "Antonin", source: "label" },
        { key: "grape", value: "Merlot", source: "web", url: "https://w.test" },
        { key: "ean", value: "1234567890123", source: "label" },
        { key: "nonsense", value: "x", source: "ai" },
      ],
    });
    const f = await get();
    expect(f?.facts).toMatchObject({ name: "Antonin", grape: "Merlot" });
    expect(f?.facts.ean).toBeUndefined();
    expect(f?.facts.nonsense).toBeUndefined();
    expect(f?.links?.grape).toBe("https://w.test");
    expect(f?.unsure).toEqual(expect.arrayContaining(["name", "grape"]));
    await expect(t.mutation(api.flyers.approve, { ...at, id })).rejects.toThrow();
    // Confirmed by a person: a second search may not change it
    await t.run((ctx) => ctx.db.patch(id, { unsure: [] }));
    await t.mutation(api.flyers.saveResearch, {
      ...at,
      id,
      concept: {},
      facts: [{ key: "name", value: "Other", source: "web" }],
    });
    expect((await get())?.facts.name).toBe("Antonin");
  });

  it("stops at the daily limit, one job at a time, and refunds", async () => {
    const { t, at } = await setup();
    const id = await t.mutation(api.flyers.create, { ...at, wmKey: KEY });
    const { usedText, usedImages, ...s } = await t.query(api.flyers.aiSettings, at);
    expect([usedText, usedImages]).toEqual([0, 0]);
    await t.mutation(api.flyers.saveAiSettings, { ...at, ...s, imageLimit: 1 });
    const start = (kind: string) =>
      t.mutation(api.flyers.startRun, { ...at, id, kind, provider: "openai", model: "m" });
    const first = await start("page");
    await expect(start("research")).rejects.toThrow(/já está trabalhando/);
    await t.mutation(api.flyers.endRun, { ...at, runId: first, refund: true });
    const second = await start("page");
    await t.mutation(api.flyers.endRun, { ...at, runId: second, refund: false });
    await expect(start("crest")).rejects.toThrow(/limite/);
    await start("research");
  });

  it("shows a new bottle drawing instead of the finished page", async () => {
    const { t, at } = await setup();
    const id = await t.mutation(api.flyers.create, { ...at, wmKey: KEY });
    const file = () =>
      t.run(async (ctx) => {
        const fileId = await ctx.storage.store(new Blob(["x"]));
        // convex-test does not record the type of a file
        await ctx.db.patch(fileId as never, { contentType: "image/webp" } as never);
        return fileId;
      });
    const put = async (slot: "page" | "bottle") =>
      t.mutation(api.flyers.setImage, { ...at, id, slot, storageId: await file(), ai: true });
    await put("page");
    expect((await t.query(api.flyers.list, at))[0]?.design).toBe("page");
    await put("bottle");
    const [f] = await t.query(api.flyers.list, at);
    expect([f?.design, f?.art]).toEqual(["sheet", "photo"]);
  });
});
