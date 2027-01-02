import { ConvexError, v } from "convex/values";
import { FLYER_AI_DEFAULTS } from "../lib/flyers/ai";
import { cleanFacts, isFact, prefill } from "../lib/flyers/facts";
import { normalizeGtin, validGtin } from "../lib/inventory/gtin";
import { normalizeName, wmKey as keyOf } from "../lib/inventory/match";
import type { Doc, Id } from "./_generated/dataModel";
import {
  type MutationCtx,
  mutation,
  type QueryCtx,
  query,
} from "./_generated/server";
import { audit, type Perm, requireStaff } from "./access";
import { groupOf } from "./inv";
import schema from "./schema";

/**
 * Flyers: the printed sheet of a wine (or spirit) shown next to the
 * dispensers. Made from what the bar already knows, edited and approved by
 * a person, and kept in a gallery. Facts nobody confirmed block approval.
 */

const STAFF: Perm[] = ["products", "stock"];
const MAX = 1000;
const MAX_BYTES = 6 * 1024 * 1024;
/** Drawings with a transparent background are bigger than photos. */
const MAX_AI_BYTES = 25 * 1024 * 1024;
const f = schema.tables.flyers.validator.fields;

interface WmWine {
  sku?: string;
  name: string;
  title1?: string;
  title2?: string;
  description?: string;
  origin?: string;
  vintage?: string;
  volumeMl?: number;
}

async function wmWines(ctx: QueryCtx, company: string) {
  const state = await ctx.db
    .query("wmState")
    .withIndex("by_company", (q) => q.eq("company", company))
    .first();
  const list = (Array.isArray(state?.wines) ? state.wines : []) as WmWine[];
  const seen = new Set<string>();
  return list
    .filter((w) => w?.sku && w.name)
    .map((w) => ({ ...w, key: keyOf(w.sku, w.name) }))
    .filter((w) => !seen.has(w.key) && Boolean(seen.add(w.key)));
}

const productsOf = (ctx: QueryCtx, company: string) =>
  ctx.db
    .query("posProducts")
    .withIndex("by_company", (q) => q.eq("company", company))
    .take(5000);

async function itemOf(
  ctx: QueryCtx,
  company: string,
  id: Id<"invItems"> | undefined
) {
  const item = id ? await ctx.db.get(id) : null;
  const group = (await groupOf(ctx, company))?.key ?? company;
  return item?.group === group ? item : null;
}

const rowsOf = (ctx: QueryCtx, company: string) =>
  ctx.db
    .query("flyers")
    .withIndex("by_company", (q) => q.eq("company", company))
    .order("desc")
    .take(MAX);

/** Every flyer of the bar, newest change first, with its pictures. */
export const list = query({
  args: { session: v.optional(v.string()), company: v.string() },
  handler: async (ctx, { session, company }) => {
    await requireStaff(ctx, session, STAFF, company);
    const rows = await rowsOf(ctx, company);
    const products = rows.some((r) => r.productId && !r.itemId)
      ? new Map((await productsOf(ctx, company)).map((p) => [p.cid, p]))
      : new Map<string, Doc<"posProducts">>();
    return await Promise.all(
      rows.map(async (r) => ({
        ...r,
        crestUrl: r.crestId ? await ctx.storage.getUrl(r.crestId) : null,
        artUrl: r.artId ? await ctx.storage.getUrl(r.artId) : null,
        pageUrl: r.pageId ? await ctx.storage.getUrl(r.pageId) : null,
        backUrl: r.backId ? await ctx.storage.getUrl(r.backId) : null,
        /** The photo taken for this flyer, else the one of its item. */
        shotUrl: r.photoId ? await ctx.storage.getUrl(r.photoId) : null,
        photoUrl:
          (r.bottleId ? await ctx.storage.getUrl(r.bottleId) : null) ??
          (r.photoId ? await ctx.storage.getUrl(r.photoId) : null) ??
          (await itemOf(ctx, company, r.itemId))?.image ??
          products.get(r.productId ?? "")?.image ??
          null,
      }))
    );
  },
});

const DRINKS = new Set(["wine", "sparkling", "spirits", "liqueur", "beer"]);

/** What a flyer can be made for: dispenser wines and stock drinks. */
export const subjects = query({
  args: { session: v.optional(v.string()), company: v.string() },
  handler: async (ctx, { session, company }) => {
    await requireStaff(ctx, session, STAFF, company);
    const group = (await groupOf(ctx, company))?.key ?? company;
    const [wines, flyers, items, links] = await Promise.all([
      wmWines(ctx, company),
      rowsOf(ctx, company),
      ctx.db
        .query("invItems")
        .withIndex("by_group", (q) => q.eq("group", group))
        .take(2000),
      ctx.db
        .query("invSaleLinks")
        .withIndex("by_key", (q) => q.eq("company", company).eq("source", "wm"))
        .take(2000),
    ]);
    const itemByWm = new Map(links.map((l) => [l.key, l.itemId]));
    const count = (wm: string | undefined, item: string | undefined) =>
      flyers.filter(
        (x) => (wm && x.wmKey === wm) || (item && x.itemId === item)
      ).length;
    const linked = new Set(
      wines.map((w) => itemByWm.get(w.key) as string | undefined)
    );
    return [
      ...wines.map((w) => ({
        kind: "wm" as const,
        id: w.key,
        name: w.name,
        flyers: count(w.key, itemByWm.get(w.key)),
      })),
      // An item already shown as its dispenser wine is not repeated
      ...items
        .filter((i) => i.active && DRINKS.has(i.category) && !linked.has(i._id))
        .map((i) => ({
          kind: "item" as const,
          id: i._id as string,
          name: i.name,
          flyers: count(undefined, i._id),
        })),
    ];
  },
});

/** A new draft, filled in with what the bar already has on the wine. */
export const create = mutation({
  args: {
    session: v.optional(v.string()),
    company: v.string(),
    wmKey: v.optional(v.string()),
    itemId: v.optional(v.id("invItems")),
    productId: v.optional(v.string()),
    /** A bottle that is in no list yet: the AI reads it from the photo. */
    blank: v.optional(v.boolean()),
  },
  handler: async (ctx, { session, company, blank, ...a }) => {
    const user = await requireStaff(ctx, session, STAFF, company);
    const wine = a.wmKey
      ? (await wmWines(ctx, company)).find((w) => w.key === a.wmKey)
      : undefined;
    const link = wine
      ? await ctx.db
          .query("invSaleLinks")
          .withIndex("by_key", (q) =>
            q.eq("company", company).eq("source", "wm").eq("key", wine.key)
          )
          .unique()
      : null;
    const products = await productsOf(ctx, company);
    let product = a.productId
      ? products.find((p) => p.cid === a.productId)
      : undefined;
    let item = await itemOf(ctx, company, a.itemId ?? link?.itemId);
    if (!item && product) {
      // A product and the stock item with the same name are the same bottle
      const group = (await groupOf(ctx, company))?.key ?? company;
      const key = normalizeName(product.name);
      item =
        (
          await ctx.db
            .query("invItems")
            .withIndex("by_group", (q) => q.eq("group", group))
            .take(5000)
        ).find((i) => i.active && normalizeName(i.name) === key) ?? null;
    }
    if (!product && item) {
      const key = normalizeName(item.name);
      product = products.find((p) => normalizeName(p.name) === key);
    }
    if (!(wine || item || product || blank)) {
      throw new ConvexError("Escolha um vinho ou um item para o flyer.");
    }
    const filled = prefill({ dispenser: wine, product, item });
    if (!filled.facts.name) {
      filled.facts.name = "New wine";
      filled.unsure.push("name");
    }
    const now = Date.now();
    const id = await ctx.db.insert("flyers", {
      company,
      wmKey: wine?.key,
      itemId: item?._id,
      productId: product?.cid,
      status: "draft",
      ...filled,
      crest: "grapes",
      art: "vineyard",
      paper: "A4",
      tone: "cream",
      createdBy: user.name,
      createdAt: now,
      updatedAt: now,
    });
    await audit(
      ctx,
      user,
      "Flyer criado",
      wine?.name ?? item?.name ?? product?.name ?? "",
      company
    );
    return id;
  },
});

async function editable(
  ctx: MutationCtx,
  session: string | undefined,
  company: string,
  id: Id<"flyers">
) {
  const user = await requireStaff(ctx, session, STAFF, company);
  const row = await ctx.db.get(id);
  if (!row || row.company !== company) {
    throw new ConvexError("Flyer não encontrado.");
  }
  return { user, row };
}

const REOPEN = {
  status: "draft" as const,
  approvedBy: undefined,
  approvedAt: undefined,
};

/** Saves the texts and the look; an approved flyer goes back to draft. */
export const save = mutation({
  args: {
    session: v.optional(v.string()),
    company: v.string(),
    id: v.id("flyers"),
    facts: f.facts,
    unsure: v.array(v.string()),
    crest: f.crest,
    art: f.art,
    paper: f.paper,
    tone: f.tone,
    design: f.design,
  },
  handler: async (ctx, { session, company, id, ...a }) => {
    const { row } = await editable(ctx, session, company, id);
    const facts = cleanFacts(a.facts);
    if (!facts.name) {
      throw new ConvexError("Escreva o nome do vinho.");
    }
    if (facts.ean) {
      facts.ean = normalizeGtin(facts.ean);
      if (!validGtin(facts.ean)) {
        throw new ConvexError("O código de barras está errado. Confira os números.");
      }
    }
    const sources: Record<string, string> = {};
    for (const [k, text] of Object.entries(facts)) {
      sources[k] =
        row.facts[k] === text ? (row.sources[k] ?? "owner") : "owner";
    }
    await ctx.db.patch(id, {
      facts,
      sources,
      unsure: [...new Set(a.unsure)].filter((k) => isFact(k) && facts[k]),
      crest: a.crest,
      art: a.art,
      paper: a.paper,
      tone: a.tone,
      design: a.design,
      ...REOPEN,
      updatedAt: Date.now(),
    });
    return id;
  },
});

/** The flyer is right and may be printed without the draft mark. */
export const approve = mutation({
  args: {
    session: v.optional(v.string()),
    company: v.string(),
    id: v.id("flyers"),
  },
  handler: async (ctx, { session, company, id }) => {
    const { user, row } = await editable(ctx, session, company, id);
    if (row.unsure.length) {
      throw new ConvexError("Confirme os dados marcados antes de aprovar.");
    }
    const now = Date.now();
    await ctx.db.patch(id, {
      status: "approved",
      approvedBy: user.name,
      approvedAt: now,
      updatedAt: now,
    });
    await audit(ctx, user, "Flyer aprovado", row.facts.name ?? "", company);
    return id;
  },
});

export const uploadUrl = mutation({
  args: { session: v.optional(v.string()), company: v.string() },
  handler: async (ctx, { session, company }) => {
    await requireStaff(ctx, session, STAFF, company);
    return await ctx.storage.generateUploadUrl();
  },
});

/** Puts the winery's crest or the picture in the middle (map, landscape). */
export const setImage = mutation({
  args: {
    session: v.optional(v.string()),
    company: v.string(),
    id: v.id("flyers"),
    slot: v.union(
      v.literal("crest"),
      v.literal("art"),
      v.literal("photo"),
      v.literal("back"),
      v.literal("bottle"),
      v.literal("page")
    ),
    storageId: v.id("_storage"),
    /** Drawn by the AI (only for the log). */
    ai: v.optional(v.boolean()),
  },
  handler: async (ctx, { session, company, id, slot, storageId, ai }) => {
    const { user, row } = await editable(ctx, session, company, id);
    const meta = await ctx.db.system.get(storageId);
    if (
      !(
        meta?.contentType?.startsWith("image/") &&
        meta.size <= (ai ? MAX_AI_BYTES : MAX_BYTES)
      )
    ) {
      throw new ConvexError("Envie uma imagem (JPG, PNG ou WebP) de até 6 MB.");
    }
    const old = row[`${slot}Id`];
    // A single drawing shows on our sheet, not on the AI's finished page
    const sheet = { design: "sheet" as const };
    const use = {
      crest: { crestId: storageId, crest: "image" as const, ...sheet },
      art: { artId: storageId, art: "image" as const, ...sheet },
      photo: { photoId: storageId },
      back: { backId: storageId },
      bottle: { bottleId: storageId, art: "photo" as const, ...sheet },
      page: {
        pageId: storageId,
        pageFacts: row.facts,
        design: "page" as const,
      },
    };
    await ctx.db.patch(id, {
      ...use[slot],
      ...REOPEN,
      updatedAt: Date.now(),
    });
    if (old && old !== storageId) {
      await ctx.storage.delete(old);
    }
    if (ai) {
      await audit(ctx, user, "Desenho da IA no flyer", row.facts.name ?? "", company);
    }
    return id;
  },
});

export const remove = mutation({
  args: {
    session: v.optional(v.string()),
    company: v.string(),
    id: v.id("flyers"),
  },
  handler: async (ctx, { session, company, id }) => {
    const { user, row } = await editable(ctx, session, company, id);
    for (const file of [
      row.crestId,
      row.artId,
      row.photoId,
      row.backId,
      row.bottleId,
      row.pageId,
    ]) {
      if (file) {
        await ctx.storage.delete(file);
      }
    }
    await ctx.db.delete(id);
    await audit(ctx, user, "Flyer excluído", row.facts.name ?? "", company);
    return id;
  },
});

/* ----------------------------------- AI ---------------------------------- */

const settingsRow = (ctx: QueryCtx, company: string) =>
  ctx.db
    .query("flyerAi")
    .withIndex("by_company", (q) => q.eq("company", company))
    .first();

export async function settingsOf(ctx: QueryCtx, company: string) {
  const row = await settingsRow(ctx, company);
  if (!row) {
    return FLYER_AI_DEFAULTS;
  }
  const { _id, _creationTime, company: _c, updatedAt, ...s } = row;
  return s;
}

const today = () => new Date().toISOString().slice(0, 10);
const runsToday = (ctx: QueryCtx, company: string) =>
  ctx.db
    .query("flyerRuns")
    .withIndex("by_company_day", (q) =>
      q.eq("company", company).eq("day", today())
    )
    .take(1000);

/** Models and limits of the bar, and what was already used today. */
export const aiSettings = query({
  args: { session: v.optional(v.string()), company: v.string() },
  handler: async (ctx, { session, company }) => {
    await requireStaff(ctx, session, STAFF, company);
    const runs = await runsToday(ctx, company);
    const text = runs.filter((r) => r.kind === "research").length;
    return {
      ...(await settingsOf(ctx, company)),
      usedText: text,
      usedImages: runs.length - text,
    };
  },
});

const a = schema.tables.flyerAi.validator.fields;

export const saveAiSettings = mutation({
  args: {
    session: v.optional(v.string()),
    company: v.string(),
    textProvider: a.textProvider,
    textModel: a.textModel,
    imageProvider: a.imageProvider,
    imageModel: a.imageModel,
    quality: a.quality,
    textLimit: a.textLimit,
    imageLimit: a.imageLimit,
  },
  handler: async (ctx, { session, company, ...s }) => {
    const user = await requireStaff(ctx, session, "settings", company);
    const limit = (n: number) => Math.min(200, Math.max(0, Math.round(n) || 0));
    if (![s.textModel, s.imageModel].every((m) => /^[\w.-]{3,80}$/.test(m))) {
      throw new ConvexError("Modelo inválido.");
    }
    const doc = {
      ...s,
      company,
      textLimit: limit(s.textLimit),
      imageLimit: limit(s.imageLimit),
      updatedAt: Date.now(),
    };
    const row = await settingsRow(ctx, company);
    if (row) {
      await ctx.db.replace(row._id, doc);
    } else {
      await ctx.db.insert("flyerAi", doc);
    }
    await audit(ctx, user, "IA dos flyers configurada", "", company);
    return true;
  },
});

/** The real photo of an item, also when it shows its illustration. */
async function itemPhoto(ctx: QueryCtx, item: Doc<"invItems"> | null) {
  const art = item?.imageId
    ? await ctx.db
        .query("bottleArt")
        .withIndex("by_drawn", (q) => q.eq("drawnId", item.imageId))
        .first()
    : null;
  return art?.photo ?? item?.image ?? null;
}

/** What the server needs to ask the AI about one flyer. */
export const aiContext = query({
  args: {
    session: v.optional(v.string()),
    company: v.string(),
    id: v.id("flyers"),
  },
  handler: async (ctx, { session, company, id }) => {
    await requireStaff(ctx, session, STAFF, company);
    const row = await ctx.db.get(id);
    if (!row || row.company !== company) {
      throw new ConvexError("Flyer não encontrado.");
    }
    const item = await itemOf(ctx, company, row.itemId);
    return {
      settings: await settingsOf(ctx, company),
      facts: row.facts,
      concept: row.concept ?? {},
      photoUrl: row.photoId
        ? await ctx.storage.getUrl(row.photoId)
        : await itemPhoto(ctx, item),
      backUrl: row.backId ? await ctx.storage.getUrl(row.backId) : null,
    };
  },
});

const RUNNING_MS = 6 * 60_000;

/** Counts a paid request before it is made; stops at the day's limit. */
export async function beginRun(
  ctx: MutationCtx,
  run: Pick<
    Doc<"flyerRuns">,
    "company" | "flyerId" | "subject" | "kind" | "provider" | "model" | "by"
  >
) {
  const [s, runs] = await Promise.all([
    settingsOf(ctx, run.company),
    runsToday(ctx, run.company),
  ]);
  const now = Date.now();
  const same = (r: Doc<"flyerRuns">) =>
    run.flyerId ? r.flyerId === run.flyerId : r.subject === run.subject;
  if (runs.some((r) => same(r) && !r.endedAt && now - r.at < RUNNING_MS)) {
    throw new ConvexError(
      run.flyerId
        ? "A IA já está trabalhando neste flyer. Aguarde."
        : "A IA já está desenhando esta garrafa. Aguarde."
    );
  }
  const text = run.kind === "research";
  const used = runs.filter((r) => (r.kind === "research") === text).length;
  if (used >= (text ? s.textLimit : s.imageLimit)) {
    throw new ConvexError(
      text
        ? "O limite de pesquisas de hoje acabou. Dá para mudar em IA e chaves."
        : "O limite de desenhos de hoje acabou. Dá para mudar em IA e chaves."
    );
  }
  return await ctx.db.insert("flyerRuns", { ...run, day: today(), at: now });
}

export const startRun = mutation({
  args: {
    session: v.optional(v.string()),
    company: v.string(),
    id: v.id("flyers"),
    kind: v.string(),
    provider: v.string(),
    model: v.string(),
  },
  handler: async (ctx, { session, company, id, kind, provider, model }) => {
    const { user } = await editable(ctx, session, company, id);
    return await beginRun(ctx, {
      company,
      flyerId: id,
      kind,
      provider,
      model,
      by: user.name,
    });
  },
});

export const endRun = mutation({
  args: {
    session: v.optional(v.string()),
    company: v.string(),
    runId: v.id("flyerRuns"),
    /** The provider surely did not charge: does not count. */
    refund: v.boolean(),
  },
  handler: async (ctx, { session, company, runId, refund }) => {
    await requireStaff(ctx, session, STAFF, company);
    const run = await ctx.db.get(runId);
    if (run?.company !== company) {
      return;
    }
    if (refund) {
      await ctx.db.delete(runId);
    } else {
      await ctx.db.patch(runId, { endedAt: Date.now() });
    }
  },
});

/**
 * Puts what the AI found on the flyer, all of it to confirm. What a person
 * wrote or confirmed stays; only the product's description gives way.
 */
export const saveResearch = mutation({
  args: {
    session: v.optional(v.string()),
    company: v.string(),
    id: v.id("flyers"),
    concept: v.record(v.string(), v.string()),
    facts: v.array(
      v.object({
        key: v.string(),
        value: v.string(),
        source: v.union(v.literal("label"), v.literal("web"), v.literal("ai")),
        url: v.optional(v.string()),
      })
    ),
  },
  handler: async (ctx, { session, company, id, facts, concept }) => {
    const { user, row } = await editable(ctx, session, company, id);
    const next = { ...row.facts };
    const sources = { ...row.sources };
    const links = { ...row.links };
    const unsure = new Set(row.unsure);
    for (const x of facts.slice(0, 40)) {
      const value = cleanFacts({ [x.key]: x.value })[x.key as "name"];
      const kept =
        next[x.key] &&
        !unsure.has(x.key) &&
        !(x.key === "text" && sources.text === "pos");
      if (!value || kept || (x.key === "ean" && !validGtin(value))) {
        continue;
      }
      next[x.key] = x.key === "ean" ? normalizeGtin(value) : value;
      sources[x.key] = x.source;
      unsure.add(x.key);
      delete links[x.key];
      if (x.url) {
        links[x.key] = x.url.slice(0, 500);
      }
    }
    await ctx.db.patch(id, {
      facts: next,
      sources,
      links,
      unsure: [...unsure],
      concept,
      ...REOPEN,
      updatedAt: Date.now(),
    });
    await audit(ctx, user, "Vinho pesquisado pela IA", next.name ?? "", company);
  },
});
