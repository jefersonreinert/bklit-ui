import { ConvexError, v } from "convex/values";
import type { Doc } from "./_generated/dataModel";
import {
  internalMutation,
  internalQuery,
  type MutationCtx,
  mutation,
  type QueryCtx,
  query,
} from "./_generated/server";
import { audit, isPanelUser, MAIN, requireStaff, worksIn } from "./access";
import { isPanel } from "./lib";

/**
 * Venue registry: the one list of bars and restaurants every page, PDF and
 * robot reads (name, logo, colour, legal entity, brand, region, modules).
 * The key is the same `company` string the rest of the data already uses.
 */

const KEY = /^[a-z0-9-]{2,32}$/;
const HEX = /^#[0-9a-fA-F]{6}$/;

const modules = v.object({
  wine: v.optional(v.boolean()),
  tableo: v.optional(v.boolean()),
  lightspeed: v.optional(v.boolean()),
  wineMonitor: v.optional(v.boolean()),
});

const fields = {
  name: v.string(),
  active: v.boolean(),
  color: v.string(),
  tagline: v.optional(v.string()),
  logo: v.optional(v.string()),
  logoDark: v.optional(v.string()),
  brand: v.optional(v.string()),
  region: v.optional(v.string()),
  legalName: v.optional(v.string()),
  address: v.optional(v.string()),
  footer: v.optional(v.array(v.string())),
  currency: v.optional(v.string()),
  timezone: v.optional(v.string()),
  tableoSlug: v.optional(v.string()),
  googleQuery: v.optional(v.string()),
  modules,
  order: v.optional(v.number()),
};

export type Venue = Omit<Doc<"venues">, "_id" | "_creationTime">;

const byOrder = (a: Venue, b: Venue) => {
  if (a.key === MAIN || b.key === MAIN) {
    return a.key === MAIN ? 1 : -1;
  }
  return (a.order ?? 999) - (b.order ?? 999) || a.name.localeCompare(b.name);
};

const strip = ({ _id, _creationTime, ...rest }: Doc<"venues">): Venue => rest;

async function all(ctx: QueryCtx) {
  return (await ctx.db.query("venues").collect()).map(strip).sort(byOrder);
}

/** Venues this panel browser or POS user can see. */
export const list = query({
  args: { session: v.optional(v.string()) },
  handler: async (ctx, { session }) => {
    const { panel, user } = await isPanelUser(ctx, session);
    if (!(panel || user)) {
      return null;
    }
    const venues = await all(ctx);
    return panel ? venues : venues.filter((x) => user && worksIn(user, x.key));
  },
});

/** For robots and server code (Tableo mirror, PDFs, reviews). */
export const listInternal = internalQuery({
  args: {},
  handler: all,
});

export async function venueOf(ctx: QueryCtx, key: string) {
  const row = await ctx.db
    .query("venues")
    .withIndex("by_key", (q) => q.eq("key", key))
    .unique();
  return row ? strip(row) : null;
}

async function upsert(
  ctx: MutationCtx,
  key: string,
  data: Omit<Venue, "key" | "updatedAt">
) {
  const row = await ctx.db
    .query("venues")
    .withIndex("by_key", (q) => q.eq("key", key))
    .unique();
  const doc = { ...data, key, updatedAt: Date.now() };
  if (row) {
    await ctx.db.replace(row._id, doc);
  } else {
    await ctx.db.insert("venues", doc);
  }
}

/** Creates or edits a venue (panel, or a POS administrator). */
export const save = mutation({
  args: { session: v.optional(v.string()), key: v.string(), ...fields },
  handler: async (ctx, { session, key, ...data }) => {
    const panel = await isPanel(ctx);
    const user = panel ? null : await requireStaff(ctx, session, "users");
    if (!KEY.test(key)) {
      throw new ConvexError(
        "Código do bar: 2 a 32 letras minúsculas, números ou hífen."
      );
    }
    if (!data.name.trim()) {
      throw new ConvexError("Informe o nome do bar.");
    }
    if (!HEX.test(data.color)) {
      throw new ConvexError("Cor inválida (use #RRGGBB).");
    }
    await upsert(ctx, key, { ...data, name: data.name.trim() });
    if (user) {
      await audit(ctx, user, "Editou bar", data.name, key);
    }
    return key;
  },
});

/** Keeps the registry in step when the POS creates or edits a business. */
export async function syncFromPos(
  ctx: MutationCtx,
  key: string,
  profile: { name: string; color: string; tagline?: string; wine?: boolean },
  currency?: string
) {
  const current = await venueOf(ctx, key);
  await upsert(ctx, key, {
    ...(current ?? { active: true, modules: {} }),
    name: profile.name,
    color: HEX.test(profile.color)
      ? profile.color
      : (current?.color ?? "#c96442"),
    tagline: profile.tagline ?? current?.tagline,
    currency: currency ?? current?.currency,
    modules: { ...(current?.modules ?? {}), wine: Boolean(profile.wine) },
  });
}

/* ----------------------------- first fill-in ------------------------------ */

/** What used to be written in the code (PDF letterheads, Tableo, Google). */
const KNOWN: Record<string, Partial<Venue>> = {
  "the-brew": {
    name: "The Brew",
    logo: "/brands/the-brew.png",
    color: "#e30613",
    tagline: "Grill & Brewery · Sliema",
    address: "74, The Strand, Sliema, Malta",
    legalName: "Tolok (Malta) Limited",
    footer: [
      "(356) 2703 0398  |  ENJOY@THEBREW.COM.MT",
      "WWW.THEBREW.COM.MT  |  @THEBREWMALTA",
    ],
    tableoSlug: "the-brew-grill-brewery",
    googleQuery: "The Brew Sliema Malta",
    order: 1,
  },
  "ribs-house": {
    name: "Ribs House by The Brew",
    logo: "/brands/ribs-house.png",
    color: "#e30613",
    tagline: "Naxxar",
    address: "Naxxar, Malta",
    legalName: "Tolok (Malta) Limited",
    tableoSlug: "ribs-house-by-the-brew-naxxar-malta",
    googleQuery: "Ribs House by The Brew Naxxar Malta",
    order: 2,
  },
  vinomad: {
    name: "Vinomad",
    logo: "/brands/vinomad.png",
    logoDark: "/brands/vinomad-dark.png",
    color: "#7b1e2b",
    tagline: "Wine · Grill · Gather — Valletta Waterfront",
    address: "Valletta Waterfront, Floriana, Malta",
    legalName: "Tolok (Malta) Limited",
    tableoSlug: "vinomad-malta",
    googleQuery: "VINOMAD Wine Grill Gather Valletta Waterfront Floriana Malta",
    order: 3,
  },
  main: { name: "Casa Brasa", color: "#c96442", order: 99 },
};

/**
 * One-time fill-in from the POS businesses and the old hard-coded lists.
 * Keeps rows that already exist (edits made in the app win).
 */
export const seed = internalMutation({
  args: {},
  handler: async (ctx) => {
    const metas = await ctx.db.query("posMeta").collect();
    const keys = new Set([...metas.map((m) => m.key), ...Object.keys(KNOWN)]);
    let added = 0;
    for (const key of keys) {
      const existing = await ctx.db
        .query("venues")
        .withIndex("by_key", (q) => q.eq("key", key))
        .unique();
      if (existing) {
        // Only fill what is still empty (edits made in the app win)
        const known = KNOWN[key] ?? {};
        const missing = Object.fromEntries(
          Object.entries(known).filter(
            ([k]) => existing[k as keyof typeof existing] === undefined
          )
        );
        if (Object.keys(missing).length > 0) {
          await ctx.db.patch(existing._id, missing);
        }
        continue;
      }
      const m = metas.find((x) => x.key === key);
      const p = (m?.profile ?? {}) as {
        name?: string;
        color?: string;
        tagline?: string;
        wine?: boolean;
      };
      const settings = (m?.settings ?? {}) as { currency?: string };
      const known = KNOWN[key] ?? {};
      await upsert(ctx, key, {
        name: known.name ?? p.name ?? key,
        active: true,
        color: known.color ?? p.color ?? "#c96442",
        tagline: known.tagline ?? p.tagline,
        logo: known.logo,
        logoDark: known.logoDark,
        legalName: known.legalName,
        address: known.address,
        footer: known.footer,
        currency: settings.currency ?? "EUR",
        timezone: "Europe/Malta",
        tableoSlug: known.tableoSlug,
        googleQuery: known.googleQuery,
        modules: {
          wine: Boolean(p.wine),
          tableo: Boolean(known.tableoSlug),
          lightspeed: key !== MAIN,
        },
        order: known.order,
      });
      added++;
    }
    return { added, total: keys.size };
  },
});

/**
 * Letterhead of one venue (name, logo, colour, legal name, contacts): public,
 * as printed on its contracts, so the signing page can show it.
 */
export const brand = query({
  args: { key: v.string() },
  handler: async (ctx, { key }) => {
    const x = await venueOf(ctx, key);
    if (!x) {
      return null;
    }
    return {
      key: x.key,
      name: x.name,
      logo: x.logo,
      color: x.color,
      tagline: x.tagline,
      legalName: x.legalName,
      footer: x.footer,
    };
  },
});
