import { v } from "convex/values";
import { query } from "./_generated/server";

/**
 * Public website of a bar: its menu as guests see it. Only bars listed
 * here have a site; no login, and nothing private (no cost, stock,
 * barcodes or hidden products).
 */
const SITES = new Set(["the-brew", "ribs-house"]);

export const menu = query({
  args: { company: v.string() },
  handler: async (ctx, { company }) => {
    if (!SITES.has(company)) {
      return null;
    }
    const [products, categories, meta] = await Promise.all([
      ctx.db
        .query("posProducts")
        .withIndex("by_company", (q) => q.eq("company", company))
        .take(3000),
      ctx.db
        .query("posCategories")
        .withIndex("by_company", (q) => q.eq("company", company))
        .take(500),
      ctx.db
        .query("posMeta")
        .withIndex("by_key", (q) => q.eq("key", company))
        .first(),
    ]);
    return {
      name: meta?.profile?.name ?? company,
      tagline: meta?.profile?.tagline ?? "",
      categories: categories.map((c) => ({
        name: c.name,
        parent: c.parent ?? null,
        color: c.color ?? null,
        sort: c.sort,
      })),
      products: products
        .filter((p) => p.available)
        .map((p) => ({
          id: p.cid,
          name: p.name,
          category: p.category,
          subcategory: p.subcategory ?? null,
          price: p.price,
          description: p.description ?? "",
          abv: p.abv ?? null,
          country: p.country ?? null,
          options: (p.modifiers ?? [])
            .filter((g) => g.active)
            .map((g) => ({
              name: g.name,
              options: g.options
                .filter((o) => o.active)
                .map((o) => ({ name: o.name, price: o.price })),
            })),
        })),
    };
  },
});
