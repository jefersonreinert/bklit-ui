/**
 * A stock count as a flat table: one row per item with what was counted
 * in each area, the total and its value. Pure, for the count's data
 * table and its CSV / Excel / PDF exports.
 */

export interface CountTableItem {
  _id: string;
  name: string;
  category: string;
  unit: string;
  size: number;
  container: string;
  active: boolean;
  /** Stock in the system (base unit). */
  qty: number;
  /** Average cost per base unit, null when the user cannot see costs. */
  avgCost: number | null;
}

export interface CountTableLine {
  itemId: string;
  areaId?: string;
  full: number;
  weights: number[];
  loose: number;
  qty: number;
  estimated: boolean;
  userName: string;
  updatedAt: number;
}

export interface CountRow {
  itemId: string;
  name: string;
  category: string;
  counted: boolean;
  /** "Bar 3 · Adega 2" (area → containers or quantity). */
  areas: { area: string; qty: number }[];
  full: number;
  open: number;
  /** Total counted in the base unit (ml, g, un). */
  qty: number;
  unit: string;
  /** Total in containers (bottles), 2 decimals; null for "un". */
  containers: number | null;
  /** Stock in the system when the count is open. */
  system: number;
  value: number | null;
  estimated: boolean;
  by: string[];
  updatedAt: number;
}

const r2 = (n: number) => Math.round(n * 100) / 100;
const r3 = (n: number) => Math.round(n * 1000) / 1000;

export function buildCountRows(
  items: CountTableItem[],
  areas: { _id: string; name: string }[],
  lines: CountTableLine[],
  includeUncounted: boolean
): CountRow[] {
  const areaName = new Map(areas.map((a) => [a._id, a.name]));
  const byItem = new Map<string, CountTableLine[]>();
  for (const l of lines) {
    byItem.set(l.itemId, [...(byItem.get(l.itemId) ?? []), l]);
  }
  const rows: CountRow[] = [];
  for (const i of items) {
    const ls = byItem.get(i._id) ?? [];
    if (!(ls.length || (includeUncounted && i.active))) {
      continue;
    }
    const qty = r3(ls.reduce((s, l) => s + l.qty, 0));
    const perArea = new Map<string, number>();
    for (const l of ls) {
      const a = (l.areaId && areaName.get(l.areaId)) || "Sem área";
      perArea.set(a, r3((perArea.get(a) ?? 0) + l.qty));
    }
    rows.push({
      itemId: i._id,
      name: i.name,
      category: i.category,
      counted: ls.length > 0,
      areas: [...perArea].map(([area, q]) => ({ area, qty: q })),
      full: ls.reduce((s, l) => s + l.full, 0),
      open: ls.reduce((s, l) => s + l.weights.length, 0),
      qty,
      unit: i.unit,
      containers: i.unit === "un" || i.size <= 1 ? null : r2(qty / i.size),
      system: r3(i.qty),
      value: i.avgCost === null ? null : r2(qty * i.avgCost),
      estimated: ls.some((l) => l.estimated),
      by: [...new Set(ls.map((l) => l.userName))],
      updatedAt: Math.max(0, ...ls.map((l) => l.updatedAt)),
    });
  }
  return rows;
}

export type CountSort = "name" | "category" | "qty" | "value";

export function sortCountRows(
  rows: CountRow[],
  by: CountSort,
  desc: boolean,
  categoryLabel: (c: string) => string = (c) => c
) {
  const dir = desc ? -1 : 1;
  const cmp = (a: CountRow, b: CountRow) => {
    switch (by) {
      case "category":
        return (
          categoryLabel(a.category).localeCompare(categoryLabel(b.category)) ||
          a.name.localeCompare(b.name)
        );
      case "qty":
        return (a.containers ?? a.qty) - (b.containers ?? b.qty);
      case "value":
        return (a.value ?? 0) - (b.value ?? 0);
      default:
        return a.name.localeCompare(b.name);
    }
  };
  return [...rows].sort(
    (a, b) => dir * cmp(a, b) || a.name.localeCompare(b.name)
  );
}
