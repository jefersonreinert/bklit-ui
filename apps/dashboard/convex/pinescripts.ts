import { v } from "convex/values";
import { mutation, query } from "./_generated/server";
import { isPanel, requirePanel } from "./lib";

/**
 * Pine Script® indicators of the trading chart, the same on every device.
 * Each device keeps a copy (lib/markets/pine.ts) and merges by `updatedAt`:
 * the newest edit wins; a delete is a tombstone so other devices drop it.
 */

const MAX_SOURCE = 100_000;
const MAX_SCRIPTS = 300;

export const list = query({
  args: {},
  handler: async (ctx) => {
    // Without the panel token (e.g. POS PIN only) there is nothing to sync:
    // null, so the chart keeps the device's copy instead of failing.
    if (!(await isPanel(ctx))) {
      return null;
    }
    const rows = await ctx.db.query("pineScripts").take(MAX_SCRIPTS * 2);
    return rows.map((r) => ({
      sid: r.sid,
      name: r.name,
      source: r.deleted ? "" : r.source,
      onChart: r.onChart,
      inputs: r.inputs ?? null,
      deleted: r.deleted ?? false,
      updatedAt: r.updatedAt,
    }));
  },
});

export const save = mutation({
  args: {
    sid: v.string(),
    name: v.string(),
    source: v.string(),
    onChart: v.boolean(),
    inputs: v.optional(v.string()),
    deleted: v.optional(v.boolean()),
    updatedAt: v.number(),
  },
  handler: async (ctx, args) => {
    await requirePanel(ctx);
    if (args.source.length > MAX_SOURCE) {
      throw new Error("Script grande demais (máx. 100 mil caracteres)");
    }
    const doc = {
      ...args,
      name: args.name.slice(0, 120),
      source: args.deleted ? "" : args.source,
      inputs: args.deleted ? undefined : args.inputs,
    };
    const row = await ctx.db
      .query("pineScripts")
      .withIndex("by_sid", (q) => q.eq("sid", args.sid))
      .unique();
    if (!row) {
      await ctx.db.insert("pineScripts", doc);
      return "saved";
    }
    // An older edit arriving late (offline device) doesn't win
    if (row.updatedAt > args.updatedAt) {
      return "stale";
    }
    await ctx.db.replace(row._id, doc);
    return "saved";
  },
});
