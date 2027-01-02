import { ConvexError, v } from "convex/values";
import { normalizeName } from "../lib/inventory/match";
import { internal } from "./_generated/api";
import type { Doc, Id } from "./_generated/dataModel";
import {
  action,
  internalAction,
  internalMutation,
  internalQuery,
  type MutationCtx,
  mutation,
  type QueryCtx,
  query,
} from "./_generated/server";
import { audit, companyOf, requireStaff } from "./access";
import { drawSubject } from "../lib/flyers/ai";
import { beginRun, settingsOf } from "./flyers";
import { groupOf } from "./inv";

/**
 * Photos and brand logos of POS products and stock items. The browser
 * shrinks the picture, uploads it straight to Convex storage and calls
 * `attach`. A product and the stock item with the same name are the same
 * bottle (as with barcodes), so the picture goes on every same-name
 * product of the group's bars and on the item. A file nobody uses any more
 * is deleted.
 *
 * A bottle can have two pictures, the photo and the AI's illustration of it
 * (`bottleArt`); the one in use is the picture on the product and the item.
 */

const EDIT = ["products", "stock"] as const;
/** A POS product, a stock item or a technical sheet (cocktails). */
const TARGET = v.union(
  v.literal("product"),
  v.literal("item"),
  v.literal("recipe")
);
/** Largest file accepted (the browser sends ≈ 100–600 KB). */
const MAX_BYTES = 6 * 1024 * 1024;
/** Illustrations come straight from the AI. */
const MAX_ART_BYTES = 25 * 1024 * 1024;

type Kind = "image" | "logo";
const ID_FIELD = { image: "imageId", logo: "logoId" } as const;

export const uploadUrl = mutation({
  args: { session: v.optional(v.string()), company: v.string() },
  handler: async (ctx, a) => {
    await requireStaff(ctx, a.session, [...EDIT], a.company);
    return await ctx.storage.generateUploadUrl();
  },
});

/** Same-name products of every bar in the group, and the group's items. */
async function sameBottle(ctx: MutationCtx, company: string, name: string) {
  const g = await groupOf(ctx, company);
  const companies = g?.companies ?? [company];
  const key = normalizeName(name);
  const products: Doc<"posProducts">[] = [];
  for (const c of companies) {
    const list = await ctx.db
      .query("posProducts")
      .withIndex("by_company", (q) => q.eq("company", c))
      .take(5000);
    products.push(...list.filter((p) => normalizeName(p.name) === key));
  }
  const items = (
    await ctx.db
      .query("invItems")
      .withIndex("by_group", (q) => q.eq("group", g?.key ?? company))
      .take(5000)
  ).filter((i) => normalizeName(i.name) === key);
  const recipes = (
    await ctx.db
      .query("invRecipes")
      .withIndex("by_group", (q) => q.eq("group", g?.key ?? company))
      .take(3000)
  ).filter((r) => normalizeName(r.name) === key);
  return { products, items, recipes, companies, group: g?.key ?? company };
}

/** Whether any product or item still shows this file. */
async function stillUsed(
  ctx: MutationCtx,
  companies: string[],
  group: string,
  id: Id<"_storage">
) {
  const kept =
    (await ctx.db
      .query("bottleArt")
      .withIndex("by_photo", (q) => q.eq("photoId", id))
      .first()) ??
    (await ctx.db
      .query("bottleArt")
      .withIndex("by_drawn", (q) => q.eq("drawnId", id))
      .first());
  if (kept) {
    return true;
  }
  for (const c of companies) {
    const list = await ctx.db
      .query("posProducts")
      .withIndex("by_company", (q) => q.eq("company", c))
      .take(5000);
    if (list.some((p) => p.imageId === id || p.logoId === id)) {
      return true;
    }
  }
  const items = await ctx.db
    .query("invItems")
    .withIndex("by_group", (q) => q.eq("group", group))
    .take(5000);
  if (items.some((i) => i.imageId === id || i.logoId === id)) {
    return true;
  }
  const recipes = await ctx.db
    .query("invRecipes")
    .withIndex("by_group", (q) => q.eq("group", group))
    .take(3000);
  return recipes.some((r) => r.imageId === id);
}

const attachArgs = {
  session: v.optional(v.string()),
  company: v.string(),
  target: TARGET,
  id: v.string(),
  kind: v.union(v.literal("image"), v.literal("logo")),
  storageId: v.optional(v.id("_storage")),
};

interface AttachIn {
  company: string;
  target: "product" | "item" | "recipe";
  id: string;
  kind: Kind;
  storageId?: Id<"_storage">;
}

/** Name of the product (POS id) or stock item, checked against the bar. */
async function nameOf(
  ctx: QueryCtx,
  a: Pick<AttachIn, "company" | "target" | "id">
) {
  if (a.target === "product") {
    const p = await ctx.db
      .query("posProducts")
      .withIndex("by_cid", (q) => q.eq("cid", a.id))
      .unique();
    if (!p || companyOf(p) !== a.company) {
      throw new ConvexError("Produto não encontrado.");
    }
    return p;
  }
  const table = a.target === "recipe" ? "invRecipes" : "invItems";
  const id = ctx.db.normalizeId(table, a.id);
  const item = id
    ? ((await ctx.db.get(id)) as Doc<"invItems"> | Doc<"invRecipes"> | null)
    : null;
  if (
    !item ||
    item.group !== ((await groupOf(ctx, a.company))?.key ?? a.company)
  ) {
    throw new ConvexError("Item não encontrado.");
  }
  return item;
}

type Side = "photo" | "drawn";
type Target = Pick<AttachIn, "company" | "target" | "id">;

/** The pictures kept for a bottle: by the one it shows, else by its name. */
async function artFor(
  ctx: QueryCtx,
  company: string,
  doc: { name: string; imageId?: Id<"_storage"> }
) {
  const group = (await groupOf(ctx, company))?.key ?? company;
  const id = doc.imageId;
  const shown = id
    ? ((await ctx.db
        .query("bottleArt")
        .withIndex("by_drawn", (q) => q.eq("drawnId", id))
        .first()) ??
      (await ctx.db
        .query("bottleArt")
        .withIndex("by_photo", (q) => q.eq("photoId", id))
        .first()))
    : null;
  const art =
    shown?.group === group
      ? shown
      : await ctx.db
          .query("bottleArt")
          .withIndex("by_group_key", (q) =>
            q.eq("group", group).eq("key", normalizeName(doc.name))
          )
          .first();
  return { art, group };
}

/** Puts a new picture (or none) in the place of the one being shown. */
async function keepArt(
  ctx: MutationCtx,
  art: Doc<"bottleArt">,
  side: Side,
  url: string | undefined,
  storageId: Id<"_storage"> | undefined
) {
  await ctx.db.patch(art._id, {
    [side]: url,
    [`${side}Id`]: storageId,
    use: url ? side : undefined,
    updatedAt: Date.now(),
  });
}

/**
 * `same`: the file is the shown picture, only cleaned (background), so an
 * illustration stays one. Otherwise an upload is a new photo.
 */
async function applyMedia(
  ctx: MutationCtx,
  a: AttachIn,
  user: Pick<Doc<"posUsers">, "name">,
  same = false
) {
  const doc = await nameOf(ctx, a);
  const name = doc.name;
  let url: string | undefined;
  if (a.storageId) {
    const meta = await ctx.db.system.get(a.storageId);
    // Convex keeps the upload's Content-Type; refuse anything but images
    const type = meta?.contentType ?? "";
    const ok =
      meta && (!type || type.startsWith("image/")) && meta.size <= MAX_BYTES;
    if (!ok) {
      await ctx.storage.delete(a.storageId);
      throw new ConvexError("Envie uma imagem (JPG, PNG ou WebP) de até 6 MB.");
    }
    url = (await ctx.storage.getUrl(a.storageId)) ?? undefined;
    if (!url) {
      throw new ConvexError("Não foi possível ler a imagem enviada.");
    }
  }
  const kind = a.kind as Kind;
  const before = new Set<Id<"_storage">>();
  if (kind === "image") {
    const { art } = await artFor(ctx, a.company, doc);
    if (art) {
      const side: Side = a.storageId && !same ? "photo" : (art.use ?? "photo");
      const prev = art[`${side}Id`];
      if (prev && prev !== a.storageId) {
        before.add(prev);
      }
      await keepArt(ctx, art, side, url, a.storageId);
    }
  }
  const r = await show(ctx, a.company, name, kind, url, a.storageId, before);
  await audit(
    ctx,
    user,
    kind === "image" ? "Foto do produto" : "Logo da marca",
    `${name}: ${url ? "enviada" : "removida"} (${r.products} produtos, ${r.items} itens)`,
    a.company
  );
  return { url: url ?? null, ...r };
}

/** Puts a picture on a product and its twins; deletes files left unused. */
async function show(
  ctx: MutationCtx,
  company: string,
  name: string,
  kind: Kind,
  url: string | undefined,
  storageId: Id<"_storage"> | undefined,
  old: Set<Id<"_storage">>
) {
  const idField = ID_FIELD[kind];
  const { products, items, recipes, companies, group } = await sameBottle(
    ctx,
    company,
    name
  );
  const now = Date.now();
  const patch = { [kind]: url, [idField]: storageId, updatedAt: now };
  for (const doc of [...products, ...items]) {
    const prev = doc[idField];
    if (prev && prev !== storageId) {
      old.add(prev);
    }
    await ctx.db.patch(doc._id, patch);
  }
  for (const r of kind === "image" ? recipes : []) {
    if (r.imageId && r.imageId !== storageId) {
      old.add(r.imageId);
    }
    await ctx.db.patch(r._id, { image: url, imageId: storageId });
  }
  for (const id of old) {
    if (!(await stillUsed(ctx, companies, group, id))) {
      await ctx.storage.delete(id);
    }
  }
  return { products: products.length, items: items.length };
}

/**
 * Puts (or removes, without storageId) the photo or logo of a product
 * (by its POS id) or stock item, and of its same-name twins.
 */
export const attach = mutation({
  args: attachArgs,
  handler: async (ctx, { session, ...a }) => {
    const user = await requireStaff(ctx, session, [...EDIT], a.company);
    return await applyMedia(ctx, a, user);
  },
});

export const attachInternal = internalMutation({
  args: attachArgs,
  handler: async (ctx, { session, ...a }) => {
    const user = await requireStaff(ctx, session, [...EDIT], a.company);
    return await applyMedia(ctx, a, user, true);
  },
});

/* ------------------------------ illustration ----------------------------- */

const which = {
  session: v.optional(v.string()),
  company: v.string(),
  target: TARGET,
  id: v.string(),
};

/** The photo and the illustration a bottle has, and which one it shows. */
export const artOf = query({
  args: which,
  handler: async (ctx, { session, ...a }) => {
    await requireStaff(ctx, session, [...EDIT], a.company);
    if (!a.id) {
      return null;
    }
    const { art } = await artFor(ctx, a.company, await nameOf(ctx, a));
    return art
      ? {
          photo: art.photo ?? null,
          drawn: art.drawn ?? null,
          use: art.use ?? null,
        }
      : null;
  },
});

/** Shows the photo or the illustration; the other one is kept. */
export const useArt = mutation({
  args: { ...which, side: v.union(v.literal("photo"), v.literal("drawn")) },
  handler: async (ctx, { session, side, ...a }) => {
    const user = await requireStaff(ctx, session, [...EDIT], a.company);
    const doc = await nameOf(ctx, a);
    const { art } = await artFor(ctx, a.company, doc);
    const url = art?.[side];
    if (!(art && url)) {
      throw new ConvexError("Imagem não encontrada.");
    }
    await ctx.db.patch(art._id, { use: side, updatedAt: Date.now() });
    await show(ctx, a.company, doc.name, "image", url, art[`${side}Id`], new Set());
    await audit(
      ctx,
      user,
      "Foto do produto",
      `${doc.name}: ${side === "drawn" ? "ilustração" : "foto"}`,
      a.company
    );
    return { url };
  },
});

/** The drink as its sheet describes it, for a drawing without a photo. */
async function drinkOf(
  ctx: QueryCtx,
  company: string,
  doc: Awaited<ReturnType<typeof nameOf>>
) {
  const group = (await groupOf(ctx, company))?.key ?? company;
  const key = normalizeName(doc.name);
  const r =
    "lines" in doc
      ? doc
      : (
          await ctx.db
            .query("invRecipes")
            .withIndex("by_group", (q) => q.eq("group", group))
            .take(3000)
        ).find((x) => x.active && normalizeName(x.name) === key);
  const names = await Promise.all(
    (r?.lines ?? []).map(async (l) => {
      const id = l.itemId ?? l.prepId;
      return id ? (await ctx.db.get(id))?.name : undefined;
    })
  );
  return {
    glass: r?.glass ?? "",
    garnish: r?.garnish ?? "",
    color: r?.color ?? "",
    ingredients: names.filter((n): n is string => Boolean(n)),
    method: (r?.steps ?? []).map((s) => s.en ?? s.text).join(" ").slice(0, 900),
    description: "description" in doc ? (doc.description ?? "") : "",
  };
}

/** What the server needs to draw one bottle. */
export const drawContext = query({
  args: which,
  handler: async (ctx, { session, ...a }) => {
    await requireStaff(ctx, session, [...EDIT], a.company);
    const doc = await nameOf(ctx, a);
    const { art } = await artFor(ctx, a.company, doc);
    return {
      settings: await settingsOf(ctx, a.company),
      name: doc.name,
      category: doc.category,
      drink:
        drawSubject(doc.category) === "cocktail"
          ? await drinkOf(ctx, a.company, doc)
          : null,
      photoUrl: art?.photo ?? (art?.drawn ? null : doc.image) ?? null,
    };
  },
});

export const startDraw = mutation({
  args: { ...which, provider: v.string(), model: v.string() },
  handler: async (ctx, { session, provider, model, ...a }) => {
    const user = await requireStaff(ctx, session, [...EDIT], a.company);
    const doc = await nameOf(ctx, a);
    return await beginRun(ctx, {
      company: a.company,
      subject: normalizeName(doc.name),
      kind: "drawn",
      provider,
      model,
      by: user.name,
    });
  },
});

/** Keeps the new illustration next to the photo and shows it. */
export const saveDrawn = mutation({
  args: { ...which, storageId: v.id("_storage") },
  handler: async (ctx, { session, storageId, ...a }) => {
    const user = await requireStaff(ctx, session, [...EDIT], a.company);
    const meta = await ctx.db.system.get(storageId);
    const url = await ctx.storage.getUrl(storageId);
    const type = meta?.contentType ?? "";
    if (
      !(meta && url) ||
      (type && !type.startsWith("image/")) ||
      meta.size > MAX_ART_BYTES
    ) {
      throw new ConvexError("Não foi possível ler a imagem enviada.");
    }
    const doc = await nameOf(ctx, a as Target);
    const { art, group } = await artFor(ctx, a.company, doc);
    const old = new Set<Id<"_storage">>(art?.drawnId ? [art.drawnId] : []);
    const next = {
      key: normalizeName(doc.name),
      drawn: url,
      drawnId: storageId,
      use: "drawn" as const,
      updatedAt: Date.now(),
    };
    if (art) {
      await ctx.db.patch(art._id, next);
    } else {
      await ctx.db.insert("bottleArt", {
        ...next,
        group,
        photo: doc.image,
        photoId: doc.imageId,
      });
    }
    await show(ctx, a.company, doc.name, "image", url, storageId, old);
    await audit(ctx, user, "Foto do produto", `${doc.name}: ilustração da IA`, a.company);
    return { url };
  },
});

/** Upload URL for bulk photo loads from the admin CLI (no POS session). */
export const uploadUrlInternal = internalMutation({
  args: {},
  handler: async (ctx) => await ctx.storage.generateUploadUrl(),
});

/**
 * Puts an uploaded photo on a stock item and its same-name twins, from the
 * admin CLI (e.g. brand bottle shots loaded in bulk).
 */
export const attachAdmin = internalMutation({
  args: {
    company: v.string(),
    target: TARGET,
    id: v.string(),
    kind: v.union(v.literal("image"), v.literal("logo")),
    storageId: v.id("_storage"),
  },
  handler: async (ctx, a) => await applyMedia(ctx, a, { name: "Importação" }),
});

/* --------------------------- background removal -------------------------- */

const pick = {
  session: v.optional(v.string()),
  company: v.string(),
  target: TARGET,
  id: v.string(),
  kind: v.union(v.literal("image"), v.literal("logo")),
};

/** The photo to clean (after checking the user may edit it). */
export const photoOf = internalQuery({
  args: pick,
  handler: async (ctx, { session, kind, ...a }) => {
    await requireStaff(ctx, session, [...EDIT], a.company);
    const doc = await nameOf(ctx, a);
    if (kind === "image") {
      return doc.imageId ?? null;
    }
    return "logoId" in doc ? (doc.logoId ?? null) : null;
  },
});

/**
 * The picture with a transparent background (PNG), from the rembg service
 * on the bar's PC (services/rembg, at REMBG_URL with REMBG_KEY).
 */
export async function cutout(photo: Blob): Promise<Blob> {
  const url = process.env.REMBG_URL;
  const key = process.env.REMBG_KEY;
  if (!(url && key)) {
    throw new ConvexError("Remoção de fundo não configurada no servidor.");
  }
  const res = await fetch(url, {
    method: "POST",
    headers: {
      "X-Key": key,
      "Content-Type": photo.type || "application/octet-stream",
    },
    body: photo,
    signal: AbortSignal.timeout(90_000),
  }).catch(() => null);
  if (!res?.ok) {
    // 503: the service is off or took too long
    throw new ConvexError(
      `Não consegui remover o fundo (serviço respondeu ${res?.status ?? 503}).`
    );
  }
  return new Blob([await res.arrayBuffer()], { type: "image/png" });
}

/** Does the background service answer? Changes nothing (admin CLI). */
export const cutoutCheck = internalAction({
  args: { storageId: v.id("_storage") },
  handler: async (ctx, { storageId }) => {
    const photo = await ctx.storage.get(storageId);
    if (!photo) {
      throw new ConvexError("Foto não encontrada.");
    }
    return { before: photo.size, after: (await cutout(photo)).size };
  },
});

/**
 * Removes the photo's (or logo's) background (transparent PNG) with the self-hosted
 * rembg service (services/rembg, at REMBG_URL with
 * REMBG_KEY) and puts the result in place of the photo.
 */
export const removeBackground = action({
  args: pick,
  handler: async (ctx, a): Promise<{ url: string | null }> => {
    const imageId = await ctx.runQuery(internal.media.photoOf, a);
    if (!imageId) {
      throw new ConvexError("Envie a imagem primeiro.");
    }
    const photo = await ctx.storage.get(imageId);
    if (!photo) {
      throw new ConvexError("Foto não encontrada.");
    }
    const png = await cutout(photo);
    const storageId = await ctx.storage.store(png);
    try {
      const r = await ctx.runMutation(internal.media.attachInternal, {
        ...a,
        storageId,
      });
      return { url: r.url };
    } catch (err) {
      await ctx.storage.delete(storageId);
      throw err;
    }
  },
});
