import { ConvexError, v } from "convex/values";
import {
  HOTKEY_ACTIONS,
  reservedReason,
  validCombo,
} from "../lib/hotkeys-core";
import type { MutationCtx, QueryCtx } from "./_generated/server";
import { mutation, query } from "./_generated/server";
import { audit, isPanelUser, requireStaff } from "./access";
import { isPanel } from "./lib";

/**
 * Dashboard shortcuts: buttons on the Dashboard of each bar (or of the
 * all-bars view) that open a page of the app, with an icon or a picture.
 */

const VENUE = /^[a-z0-9-]{2,32}$/;
const HEX = /^#[0-9a-fA-F]{6}$/;
const ICON = /^Icon[A-Z][A-Za-z0-9]{1,60}$/;
const IMAGE = /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/;
const MAX_IMAGE = 120_000;
const MAX_PER_VENUE = 48;

/** Panel browsers, or a POS user allowed to change settings. */
async function canEdit(ctx: MutationCtx, session: string | undefined) {
  if (await isPanel(ctx)) {
    return null;
  }
  return await requireStaff(ctx, session, "settings");
}

function rows(ctx: QueryCtx, venue: string) {
  return ctx.db
    .query("shortcuts")
    .withIndex("by_venue", (q) => q.eq("venue", venue))
    .collect();
}

/** The shortcuts of one bar's Dashboard, in order. */
export const list = query({
  args: { session: v.optional(v.string()), venue: v.string() },
  handler: async (ctx, { session, venue }) => {
    const { panel, user } = await isPanelUser(ctx, session);
    if (!(panel || user)) {
      return null;
    }
    return (await rows(ctx, venue)).map((s) => ({
      id: s._id,
      label: s.label,
      href: s.href,
      icon: s.icon,
      image: s.image,
      color: s.color,
      hotkey: s.hotkey,
    }));
  },
});

/** Every bar's shortcuts (Configurações → Atalhos de teclado). */
export const listAll = query({
  args: { session: v.optional(v.string()) },
  handler: async (ctx, { session }) => {
    const { panel, user } = await isPanelUser(ctx, session);
    if (!(panel || user)) {
      return null;
    }
    const all = await ctx.db.query("shortcuts").collect();
    return all
      .sort((a, b) => a.venue.localeCompare(b.venue) || a.order - b.order)
      .map((s) => ({
        id: s._id,
        venue: s.venue,
        label: s.label,
        href: s.href,
        icon: s.icon,
        image: s.image,
        color: s.color,
        hotkey: s.hotkey,
      }));
  },
});

/** Checks a Dashboard key: well formed, not the app's, free in this bar. */
async function checkHotkey(
  ctx: QueryCtx,
  venue: string,
  hotkey: string | undefined,
  self?: string
) {
  if (!hotkey) {
    return;
  }
  if (!validCombo(hotkey)) {
    throw new ConvexError("Atalho de teclado inválido.");
  }
  const reserved = reservedReason(hotkey);
  if (reserved) {
    throw new ConvexError(`${hotkey} é reservado pelo app (${reserved}).`);
  }
  const changed = new Map(
    (await ctx.db.query("hotkeys").collect()).map((r) => [r.action, r.combos])
  );
  const builtIn = HOTKEY_ACTIONS.find(
    (a) =>
      a.scope === "dashboard" &&
      (changed.get(a.id) ?? a.defaults).includes(hotkey)
  );
  if (builtIn) {
    throw new ConvexError(`${hotkey} já é usado por “${builtIn.label}”.`);
  }
  const other = (await rows(ctx, venue)).find(
    (s) => s.hotkey === hotkey && s._id !== self
  );
  if (other) {
    throw new ConvexError(`${hotkey} já abre “${other.label}” neste bar.`);
  }
}

/** Sets or clears only the keyboard shortcut of a shortcut. */
export const setHotkey = mutation({
  args: {
    session: v.optional(v.string()),
    id: v.id("shortcuts"),
    hotkey: v.optional(v.string()),
  },
  handler: async (ctx, { session, id, hotkey }) => {
    await canEdit(ctx, session);
    const row = await ctx.db.get(id);
    if (!row) {
      throw new ConvexError("Atalho não encontrado.");
    }
    await checkHotkey(ctx, row.venue, hotkey, id);
    await ctx.db.patch(id, { hotkey, updatedAt: Date.now() });
  },
});

function check(a: {
  venue: string;
  label: string;
  href: string;
  icon?: string;
  image?: string;
  color?: string;
}) {
  if (!VENUE.test(a.venue)) {
    throw new ConvexError("Bar inválido.");
  }
  if (!a.label.trim() || a.label.length > 40) {
    throw new ConvexError("Dê um nome ao atalho (até 40 letras).");
  }
  const internal = a.href.startsWith("/") && !a.href.startsWith("//");
  if (!(internal || a.href.startsWith("https://")) || a.href.length > 500) {
    throw new ConvexError("Escolha uma página do app ou um link https://.");
  }
  if (a.icon && !ICON.test(a.icon)) {
    throw new ConvexError("Ícone inválido.");
  }
  if (a.image && !(IMAGE.test(a.image) && a.image.length <= MAX_IMAGE)) {
    throw new ConvexError("Imagem inválida ou grande demais.");
  }
  if (a.color && !HEX.test(a.color)) {
    throw new ConvexError("Cor inválida.");
  }
}

/** Adds a shortcut (no id) or edits one. */
export const save = mutation({
  args: {
    session: v.optional(v.string()),
    id: v.optional(v.id("shortcuts")),
    venue: v.string(),
    label: v.string(),
    href: v.string(),
    icon: v.optional(v.string()),
    image: v.optional(v.string()),
    color: v.optional(v.string()),
    hotkey: v.optional(v.string()),
  },
  handler: async (ctx, { session, id, ...a }) => {
    const user = await canEdit(ctx, session);
    check(a);
    await checkHotkey(ctx, a.venue, a.hotkey, id);
    const data = { ...a, label: a.label.trim(), updatedAt: Date.now() };
    if (id) {
      const row = await ctx.db.get(id);
      if (!row || row.venue !== a.venue) {
        throw new ConvexError("Atalho não encontrado.");
      }
      await ctx.db.replace(id, { ...data, order: row.order });
    } else {
      const all = await rows(ctx, a.venue);
      if (all.length >= MAX_PER_VENUE) {
        throw new ConvexError(`No máximo ${MAX_PER_VENUE} atalhos por bar.`);
      }
      const last = all.at(-1)?.order ?? 0;
      await ctx.db.insert("shortcuts", { ...data, order: last + 1 });
    }
    if (user) {
      await audit(ctx, user, "Salvou atalho", data.label, a.venue);
    }
  },
});

export const remove = mutation({
  args: { session: v.optional(v.string()), id: v.id("shortcuts") },
  handler: async (ctx, { session, id }) => {
    const user = await canEdit(ctx, session);
    const row = await ctx.db.get(id);
    if (!row) {
      return;
    }
    await ctx.db.delete(id);
    if (user) {
      await audit(ctx, user, "Removeu atalho", row.label, row.venue);
    }
  },
});

/** New order of a bar's shortcuts (all their ids, first to last). */
export const reorder = mutation({
  args: {
    session: v.optional(v.string()),
    venue: v.string(),
    ids: v.array(v.id("shortcuts")),
  },
  handler: async (ctx, { session, venue, ids }) => {
    await canEdit(ctx, session);
    const all = await rows(ctx, venue);
    const known = new Set(all.map((s) => s._id));
    let order = 1;
    for (const id of ids) {
      if (known.has(id)) {
        await ctx.db.patch(id, { order: order++ });
      }
    }
  },
});
