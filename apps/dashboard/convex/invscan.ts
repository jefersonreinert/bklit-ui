import { ConvexError, v } from "convex/values";
import {
  type BarHours,
  barStatus,
  checkHours,
  DEFAULT_BAR_HOURS,
} from "../lib/inventory/bar-hours";
import { type BottleProfile, countedQty } from "../lib/inventory/units";
import type { Doc, Id } from "./_generated/dataModel";
import {
  type MutationCtx,
  mutation,
  type QueryCtx,
  query,
} from "./_generated/server";
import { type Perm, requireStaff } from "./access";
import { groupOf } from "./inv";

/**
 * "Bipar" mode of a stock count, on top of convex/inv.ts (which is not
 * changed):
 *  - the bar's opening hours, to show whether it is open or closed now;
 *  - a scan registers an item once (1 full container) and a repeated scan
 *    adds nothing: an extra quantity is added only when the user confirms;
 *  - a log of every scan per barcode, which can be cleared without
 *    touching what was counted (invCountLines).
 * Lines counted before (by hand or earlier scans) are never changed
 * without the user's confirmation.
 */

const READ: Perm[] = ["stock", "products", "reports"];
const MAX_EXTRA = 500;

const r3 = (n: number) => Math.round(n * 1000) / 1000;

/* ---------------------------------- hours --------------------------------- */

async function hoursOf(ctx: QueryCtx, company: string): Promise<BarHours> {
  const row = await ctx.db
    .query("invBarHours")
    .withIndex("by_company", (q) => q.eq("company", company))
    .unique();
  return row ? { days: row.days, timeZone: row.timeZone } : DEFAULT_BAR_HOURS;
}

export const barHours = query({
  args: { session: v.optional(v.string()), company: v.string() },
  handler: async (ctx, { session, company }) => {
    await requireStaff(ctx, session, READ, company);
    const row = await ctx.db
      .query("invBarHours")
      .withIndex("by_company", (q) => q.eq("company", company))
      .unique();
    return {
      hours: row
        ? { days: row.days, timeZone: row.timeZone }
        : DEFAULT_BAR_HOURS,
      configured: Boolean(row),
      updatedBy: row?.updatedBy ?? null,
      updatedAt: row?.updatedAt ?? null,
    };
  },
});

export const saveBarHours = mutation({
  args: {
    session: v.optional(v.string()),
    company: v.string(),
    days: v.array(
      v.object({ closed: v.boolean(), open: v.string(), close: v.string() })
    ),
    timeZone: v.optional(v.string()),
  },
  handler: async (ctx, a) => {
    const user = await requireStaff(ctx, a.session, "stock", a.company);
    let hours: BarHours;
    try {
      hours = checkHours({
        days: a.days,
        timeZone: a.timeZone ?? DEFAULT_BAR_HOURS.timeZone,
      });
    } catch (err) {
      throw new ConvexError(
        err instanceof Error ? err.message : "Horário inválido."
      );
    }
    const doc = { ...hours, updatedBy: user.name, updatedAt: Date.now() };
    const row = await ctx.db
      .query("invBarHours")
      .withIndex("by_company", (q) => q.eq("company", a.company))
      .unique();
    if (row) {
      await ctx.db.patch(row._id, doc);
    } else {
      await ctx.db.insert("invBarHours", { company: a.company, ...doc });
    }
  },
});

/* ---------------------------------- scans --------------------------------- */

async function openCount(ctx: QueryCtx, countId: Id<"invCounts">) {
  const count = await ctx.db.get(countId);
  if (!count) {
    throw new ConvexError("Contagem não encontrada.");
  }
  if (count.status !== "open") {
    throw new ConvexError("Esta contagem já foi fechada.");
  }
  return count;
}

async function lineOf(
  ctx: QueryCtx,
  countId: Id<"invCounts">,
  itemId: Id<"invItems">,
  areaId: Id<"invAreas"> | undefined
) {
  return await ctx.db
    .query("invCountLines")
    .withIndex("by_count_item", (q) =>
      q.eq("countId", countId).eq("itemId", itemId).eq("areaId", areaId)
    )
    .unique();
}

/** Quantity of a line with `full` containers, keeping its open bottles. */
function totalOf(
  item: Doc<"invItems">,
  full: number,
  line: Doc<"invCountLines"> | null
) {
  try {
    return countedQty(
      { full, weights: line?.weights ?? [], loose: line?.loose ?? 0 },
      item as BottleProfile
    );
  } catch {
    throw new ConvexError(
      "Este item precisa do perfil da garrafa para somar as abertas. Conte-o pela ficha do item."
    );
  }
}

async function log(
  ctx: MutationCtx,
  row: Omit<Doc<"invScanLog">, "_id" | "_creationTime">
) {
  await ctx.db.insert("invScanLog", row);
}

/**
 * One scan in "bipar" mode. First scan of an item in this area: counted as
 * 1 full container. Already counted: nothing is added; the screen asks
 * whether to add more (addExtra).
 */
export const scan = mutation({
  args: {
    session: v.optional(v.string()),
    countId: v.id("invCounts"),
    areaId: v.optional(v.id("invAreas")),
    code: v.string(),
  },
  handler: async (ctx, a) => {
    const count = await openCount(ctx, a.countId);
    const user = await requireStaff(ctx, a.session, "stock", count.company);
    const code = a.code.trim().slice(0, 64);
    if (!code) {
      throw new ConvexError("Código vazio.");
    }
    const now = Date.now();
    const barOpen = barStatus(await hoursOf(ctx, count.company), now).open;
    const base = {
      company: count.company,
      countId: a.countId,
      code,
      areaId: a.areaId,
      barOpen,
      userName: user.name,
      at: now,
    };
    const key = (await groupOf(ctx, count.company))?.key ?? count.company;
    const hit = await ctx.db
      .query("invBarcodes")
      .withIndex("by_code", (q) => q.eq("group", key).eq("code", code))
      .first();
    const item = hit ? await ctx.db.get(hit.itemId) : null;
    if (!(item && item.group === key)) {
      await log(ctx, { ...base, kind: "unknown" });
      return { status: "unknown" as const, code, barOpen };
    }
    const line = await lineOf(ctx, a.countId, item._id, a.areaId);
    const info = {
      code,
      barOpen,
      itemId: item._id,
      name: item.name,
      container: item.container,
      unit: item.unit,
    };
    if (line) {
      await log(ctx, {
        ...base,
        itemId: item._id,
        kind: "duplicate",
        fullAfter: line.full,
      });
      return {
        status: "duplicate" as const,
        ...info,
        full: line.full,
        qty: line.qty,
      };
    }
    const total = totalOf(item, 1, null);
    await ctx.db.insert("invCountLines", {
      countId: a.countId,
      itemId: item._id,
      areaId: a.areaId,
      full: 1,
      weights: [],
      loose: 0,
      qty: total.qty,
      estimated: total.estimated,
      userName: user.name,
      updatedAt: now,
    });
    await log(ctx, {
      ...base,
      itemId: item._id,
      kind: "registered",
      fullAfter: 1,
    });
    return { status: "registered" as const, ...info, full: 1, qty: total.qty };
  },
});

/**
 * Adds extra full containers to a counted item, only after the user
 * confirmed. `expectedFull` is what the user saw: if someone changed the
 * line in the meantime nothing is added and the screen shows the new value.
 */
export const addExtra = mutation({
  args: {
    session: v.optional(v.string()),
    countId: v.id("invCounts"),
    itemId: v.id("invItems"),
    areaId: v.optional(v.id("invAreas")),
    code: v.string(),
    extra: v.number(),
    expectedFull: v.number(),
  },
  handler: async (ctx, a) => {
    const count = await openCount(ctx, a.countId);
    const user = await requireStaff(ctx, a.session, "stock", count.company);
    if (!(Number.isInteger(a.extra) && a.extra >= 1 && a.extra <= MAX_EXTRA)) {
      throw new ConvexError(`Some de 1 a ${MAX_EXTRA}.`);
    }
    const item = await ctx.db.get(a.itemId);
    const key = (await groupOf(ctx, count.company))?.key ?? count.company;
    if (!item || item.group !== key) {
      throw new ConvexError("Item não encontrado neste bar.");
    }
    const line = await lineOf(ctx, a.countId, a.itemId, a.areaId);
    if (!line) {
      throw new ConvexError(
        "Este item não está mais contado nesta área. Bipe de novo."
      );
    }
    if (r3(line.full) !== r3(a.expectedFull)) {
      throw new ConvexError(
        `A quantidade mudou para ${line.full} enquanto você confirmava. Nada foi somado: confira e bipe de novo.`
      );
    }
    const full = r3(line.full + a.extra);
    const total = totalOf(item, full, line);
    const now = Date.now();
    await ctx.db.patch(line._id, {
      full,
      qty: total.qty,
      estimated: total.estimated,
      userName: user.name,
      updatedAt: now,
    });
    await log(ctx, {
      company: count.company,
      countId: a.countId,
      code: a.code.trim().slice(0, 64),
      itemId: a.itemId,
      areaId: a.areaId,
      kind: "added",
      extra: a.extra,
      fullAfter: full,
      barOpen: barStatus(await hoursOf(ctx, count.company), now).open,
      userName: user.name,
      at: now,
    });
    return { full, qty: total.qty };
  },
});

/** The user chose not to add anything after a repeated scan. */
export const ignoreDuplicate = mutation({
  args: {
    session: v.optional(v.string()),
    countId: v.id("invCounts"),
    itemId: v.id("invItems"),
    areaId: v.optional(v.id("invAreas")),
    code: v.string(),
  },
  handler: async (ctx, a) => {
    const count = await openCount(ctx, a.countId);
    const user = await requireStaff(ctx, a.session, "stock", count.company);
    const line = await lineOf(ctx, a.countId, a.itemId, a.areaId);
    const now = Date.now();
    await log(ctx, {
      company: count.company,
      countId: a.countId,
      code: a.code.trim().slice(0, 64),
      itemId: a.itemId,
      areaId: a.areaId,
      kind: "ignored",
      fullAfter: line?.full,
      barOpen: barStatus(await hoursOf(ctx, count.company), now).open,
      userName: user.name,
      at: now,
    });
  },
});

/* --------------------------------- history -------------------------------- */

interface ScanGroup {
  code: string;
  itemId: Id<"invItems"> | null;
  name: string | null;
  unit: string | null;
  container: string | null;
  lastAt: number;
  scans: {
    id: Id<"invScanLog">;
    kind: Doc<"invScanLog">["kind"];
    extra: number | null;
    fullAfter: number | null;
    barOpen: boolean | null;
    areaId: Id<"invAreas"> | null;
    userName: string;
    at: number;
  }[];
}

/** Scan rows (newest first) grouped by barcode, with the item's name. */
async function groupByCode(ctx: QueryCtx, rows: Doc<"invScanLog">[]) {
  const groups = new Map<string, ScanGroup>();
  const items = new Map<string, Doc<"invItems"> | null>();
  const itemOf = async (id: Id<"invItems"> | undefined) => {
    if (!id) {
      return null;
    }
    if (!items.has(id)) {
      items.set(id, await ctx.db.get(id));
    }
    return items.get(id) ?? null;
  };
  for (const r of rows) {
    let g = groups.get(r.code);
    if (!g) {
      const item = await itemOf(r.itemId);
      g = {
        code: r.code,
        itemId: item?._id ?? null,
        name: item?.name ?? null,
        unit: item?.unit ?? null,
        container: item?.container ?? null,
        lastAt: r.at,
        scans: [],
      };
      groups.set(r.code, g);
    }
    g.scans.push({
      id: r._id,
      kind: r.kind,
      extra: r.extra ?? null,
      fullAfter: r.fullAfter ?? null,
      barOpen: r.barOpen ?? null,
      areaId: r.areaId ?? null,
      userName: r.userName,
      at: r.at,
    });
  }
  return groups;
}

/**
 * Scans of a count grouped by barcode, newest first, with what is counted
 * now for each item (from the count lines, which the log never changes).
 */
export const history = query({
  args: { session: v.optional(v.string()), countId: v.id("invCounts") },
  handler: async (ctx, { session, countId }) => {
    const count = await ctx.db.get(countId);
    if (!count) {
      return null;
    }
    await requireStaff(ctx, session, READ, count.company);
    const rows = await ctx.db
      .query("invScanLog")
      .withIndex("by_count", (q) => q.eq("countId", countId))
      .order("desc")
      .take(3000);
    const lines = await ctx.db
      .query("invCountLines")
      .withIndex("by_count", (q) => q.eq("countId", countId))
      .take(5000);
    const counted = new Map<string, { full: number; qty: number }>();
    for (const l of lines) {
      const c = counted.get(l.itemId) ?? { full: 0, qty: 0 };
      counted.set(l.itemId, { full: c.full + l.full, qty: c.qty + l.qty });
    }
    const groups = await groupByCode(ctx, rows);
    return [...groups.values()].map((g) => ({
      ...g,
      counted: g.itemId ? (counted.get(g.itemId) ?? null) : null,
    }));
  },
});

/**
 * Clears the scan history of one barcode (or of the whole count). Only the
 * log is deleted: what was counted stays exactly as it is.
 */
export const clearHistory = mutation({
  args: {
    session: v.optional(v.string()),
    countId: v.id("invCounts"),
    code: v.optional(v.string()),
  },
  handler: async (ctx, { session, countId, code }) => {
    const count = await ctx.db.get(countId);
    if (!count) {
      throw new ConvexError("Contagem não encontrada.");
    }
    await requireStaff(ctx, session, "stock", count.company);
    const rows = code
      ? await ctx.db
          .query("invScanLog")
          .withIndex("by_count_code", (q) =>
            q.eq("countId", countId).eq("code", code.trim())
          )
          .take(2000)
      : await ctx.db
          .query("invScanLog")
          .withIndex("by_count", (q) => q.eq("countId", countId))
          .take(2000);
    for (const r of rows) {
      await ctx.db.delete(r._id);
    }
    return { cleared: rows.length };
  },
});
