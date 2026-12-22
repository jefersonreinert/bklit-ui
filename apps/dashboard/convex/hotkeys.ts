import { ConvexError, v } from "convex/values";
import {
  actionById,
  CUSTOM_KINDS,
  HOTKEY_ACTIONS,
  reservedReason,
  validCombo,
} from "../lib/hotkeys-core";
import type { Id } from "./_generated/dataModel";
import { type MutationCtx, mutation, query } from "./_generated/server";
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
      const clash = await clashIn(ctx, a.scope, c, { action: a.id }, changed);
      if (clash) {
        throw new ConvexError(`${c} já é usado por “${clash}”.`);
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

/** What already uses a combination in a scope (built-ins and created ones). */
async function clashIn(
  ctx: MutationCtx,
  scope: string,
  combo: string,
  self: { action?: string; custom?: Id<"customHotkeys"> },
  changed?: Map<string, string[]>
): Promise<string | null> {
  const overrides =
    changed ??
    new Map(
      (await ctx.db.query("hotkeys").collect()).map((r) => [r.action, r.combos])
    );
  const builtIn = HOTKEY_ACTIONS.find(
    (o) =>
      o.scope === scope &&
      o.id !== self.action &&
      (overrides.get(o.id) ?? o.defaults).includes(combo)
  );
  if (builtIn) {
    return builtIn.label;
  }
  const custom = (
    await ctx.db
      .query("customHotkeys")
      .withIndex("by_scope", (q) => q.eq("scope", scope))
      .collect()
  ).find((r) => r.combo === combo && r._id !== self.custom);
  return custom ? custom.label : null;
}

/** Shortcuts created by the team (all scopes). */
export const listCustom = query({
  args: { session: v.optional(v.string()) },
  handler: async (ctx, { session }) => {
    const { panel, user } = await isPanelUser(ctx, session);
    if (!(panel || user)) {
      return null;
    }
    const rows = await ctx.db.query("customHotkeys").collect();
    return rows.map((r) => ({
      id: r._id,
      scope: r.scope,
      kind: r.kind,
      value: r.value,
      label: r.label,
      combo: r.combo,
    }));
  },
});

/** Creates or changes a created shortcut. */
export const saveCustom = mutation({
  args: {
    session: v.optional(v.string()),
    id: v.optional(v.id("customHotkeys")),
    scope: v.string(),
    kind: v.string(),
    value: v.string(),
    label: v.string(),
    combo: v.string(),
  },
  handler: async (ctx, { session, id, ...a }) => {
    if (!(await isPanel(ctx))) {
      await requireStaff(ctx, session, "settings");
    }
    if (!CUSTOM_KINDS[a.scope]?.some((k) => k.id === a.kind)) {
      throw new ConvexError("Tipo de atalho desconhecido.");
    }
    const value = a.value.trim().slice(0, 40);
    const label = a.label.trim().slice(0, 60);
    if (!(value && label)) {
      throw new ConvexError("Preencha o nome e o que o atalho faz.");
    }
    if (!validCombo(a.combo)) {
      throw new ConvexError(`Combinação inválida: ${a.combo}`);
    }
    if (reservedReason(a.combo)) {
      throw new ConvexError(`${a.combo} é reservado pelo app.`);
    }
    const clash = await clashIn(ctx, a.scope, a.combo, { custom: id });
    if (clash) {
      throw new ConvexError(`${a.combo} já é usado por “${clash}”.`);
    }
    const all = await ctx.db.query("customHotkeys").collect();
    if (!id && all.length >= 200) {
      throw new ConvexError("No máximo 200 atalhos criados.");
    }
    const doc = { ...a, value, label, updatedAt: Date.now() };
    if (id) {
      if (!(await ctx.db.get(id))) {
        throw new ConvexError("Atalho não encontrado.");
      }
      await ctx.db.replace(id, doc);
      return id;
    }
    return await ctx.db.insert("customHotkeys", doc);
  },
});

/** Deletes a created shortcut. */
export const removeCustom = mutation({
  args: { session: v.optional(v.string()), id: v.id("customHotkeys") },
  handler: async (ctx, { session, id }) => {
    if (!(await isPanel(ctx))) {
      await requireStaff(ctx, session, "settings");
    }
    if (await ctx.db.get(id)) {
      await ctx.db.delete(id);
    }
  },
});
