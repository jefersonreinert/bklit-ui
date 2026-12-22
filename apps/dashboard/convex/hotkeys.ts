import { ConvexError, v } from "convex/values";
import {
  actionById,
  HOTKEY_ACTIONS,
  reservedReason,
  validCombo,
} from "../lib/hotkeys-core";
import { mutation, query } from "./_generated/server";
import { isPanelUser, requireStaff } from "./access";
import { isPanel } from "./lib";

/** Built-in commands whose keys were changed in Configurações. */
export const list = query({
  args: { session: v.optional(v.string()) },
  handler: async (ctx, { session }) => {
    const { panel, user } = await isPanelUser(ctx, session);
    if (!(panel || user)) {
      return null;
    }
    const rows = await ctx.db.query("hotkeys").collect();
    return rows.map((r) => ({ action: r.action, combos: r.combos }));
  },
});

/** New keys for a built-in command; null puts the default back. */
export const set = mutation({
  args: {
    session: v.optional(v.string()),
    action: v.string(),
    combos: v.union(v.array(v.string()), v.null()),
  },
  handler: async (ctx, { session, action, combos }) => {
    if (!(await isPanel(ctx))) {
      await requireStaff(ctx, session, "settings");
    }
    const a = actionById(action);
    if (!a) {
      throw new ConvexError("Comando desconhecido.");
    }
    const row = await ctx.db
      .query("hotkeys")
      .withIndex("by_action", (q) => q.eq("action", action))
      .unique();
    if (combos === null) {
      if (row) {
        await ctx.db.delete(row._id);
      }
      return;
    }
    if (combos.length > 3) {
      throw new ConvexError("No máximo 3 combinações por comando.");
    }
    // Keys of the other commands of the same scope, as they are now
    const changed = new Map(
      (await ctx.db.query("hotkeys").collect()).map((r) => [r.action, r.combos])
    );
    for (const c of combos) {
      if (!validCombo(c)) {
        throw new ConvexError(`Combinação inválida: ${c}`);
      }
      if (!a.defaults.includes(c) && reservedReason(c)) {
        throw new ConvexError(`${c} é reservado pelo app.`);
      }
      const clash = HOTKEY_ACTIONS.find(
        (o) =>
          o.scope === a.scope &&
          o.id !== a.id &&
          (changed.get(o.id) ?? o.defaults).includes(c)
      );
      if (clash) {
        throw new ConvexError(`${c} já é usado por “${clash.label}”.`);
      }
    }
    const doc = { action, combos, updatedAt: Date.now() };
    if (row) {
      await ctx.db.replace(row._id, doc);
    } else {
      await ctx.db.insert("hotkeys", doc);
    }
  },
});
