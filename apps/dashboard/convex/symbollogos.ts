import { v } from "convex/values";
import { safeSvg } from "../lib/markets/logo-key";
import { internal } from "./_generated/api";
import {
  httpAction,
  internalMutation,
  internalQuery,
} from "./_generated/server";

/**
 * Stock logos (SVG) in the database, one per ticker key (lib/markets/
 * logo-key.ts), from the "Trading Plataform Logos" set: NYSE (XNYS),
 * Nasdaq (XNAS) and OTC (OTCM).
 *
 * - GET <site>/logos/<KEY>.svg serves one (cached a week by browsers);
 * - GET <site>/logos/index.txt lists the keys, so the watchlist asks only
 *   for logos that exist (one small document, not the thousands of SVGs);
 * - GET <site>/logos/exchanges.json: the tickers of each exchange, for the
 *   watchlist's NYSE / Nasdaq / OTC sections;
 * - importBatch / setKeys are internal: loaded by scripts with the admin key.
 */

export const importBatch = internalMutation({
  args: {
    items: v.array(
      v.object({ key: v.string(), mic: v.string(), svg: v.string() })
    ),
  },
  handler: async (ctx, { items }) => {
    let saved = 0;
    const now = Date.now();
    for (const it of items) {
      if (!safeSvg(it.svg)) {
        continue;
      }
      const old = await ctx.db
        .query("symbolLogos")
        .withIndex("by_key", (q) => q.eq("key", it.key))
        .unique();
      const doc = {
        key: it.key,
        mic: it.mic,
        svg: it.svg,
        bytes: it.svg.length,
        updatedAt: now,
      };
      if (old) {
        if (old.svg !== it.svg || old.mic !== it.mic) {
          await ctx.db.replace(old._id, doc);
          saved++;
        }
      } else {
        await ctx.db.insert("symbolLogos", doc);
        saved++;
      }
    }
    return saved;
  },
});

/** The list of keys with a logo (space separated, one document). */
export const setKeys = internalMutation({
  args: {
    keys: v.string(),
    count: v.number(),
    byMic: v.optional(v.string()),
  },
  handler: async (ctx, { keys, count, byMic }) => {
    const old = await ctx.db.query("symbolLogoKeys").first();
    const doc = { keys, count, byMic, updatedAt: Date.now() };
    if (old) {
      await ctx.db.replace(old._id, doc);
    } else {
      await ctx.db.insert("symbolLogoKeys", doc);
    }
  },
});

/** Keys of every stock logo (served at /logos/index.txt). */
export const keys = internalQuery({
  args: {},
  handler: async (ctx) => {
    const doc = await ctx.db.query("symbolLogoKeys").first();
    return doc
      ? { keys: doc.keys, byMic: doc.byMic ?? "{}", updatedAt: doc.updatedAt }
      : null;
  },
});

export const byKey = internalQuery({
  args: { key: v.string() },
  handler: async (ctx, { key }) => {
    const doc = await ctx.db
      .query("symbolLogos")
      .withIndex("by_key", (q) => q.eq("key", key))
      .unique();
    return doc?.svg ?? null;
  },
});

const KEY_OF_PATH = /^\/logos\/([A-Za-z0-9-]{1,12})\.svg$/i;

/** GET /logos/<KEY>.svg, /logos/index.txt and /logos/exchanges.json */
export const serve = httpAction(async (ctx, request) => {
  const path = new URL(request.url).pathname;
  const headers = {
    "Access-Control-Allow-Origin": "*",
    // An SVG opened directly must not run anything
    "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'",
    "X-Content-Type-Options": "nosniff",
  };
  if (path === "/logos/index.txt") {
    const doc = await ctx.runQuery(internal.symbollogos.keys, {});
    return new Response(doc?.keys ?? "", {
      status: 200,
      headers: {
        ...headers,
        "Content-Type": "text/plain; charset=utf-8",
        "Cache-Control": "public, max-age=3600",
      },
    });
  }
  if (path === "/logos/exchanges.json") {
    const doc = await ctx.runQuery(internal.symbollogos.keys, {});
    return new Response(doc?.byMic ?? "{}", {
      status: 200,
      headers: {
        ...headers,
        "Content-Type": "application/json; charset=utf-8",
        "Cache-Control": "public, max-age=3600",
      },
    });
  }
  const m = KEY_OF_PATH.exec(path);
  const svg = m?.[1]
    ? await ctx.runQuery(internal.symbollogos.byKey, {
        key: m[1].toUpperCase(),
      })
    : null;
  if (!svg) {
    return new Response("not found", {
      status: 404,
      headers: { ...headers, "Cache-Control": "public, max-age=3600" },
    });
  }
  return new Response(svg, {
    status: 200,
    headers: {
      ...headers,
      "Content-Type": "image/svg+xml; charset=utf-8",
      "Cache-Control": "public, max-age=604800",
    },
  });
});
