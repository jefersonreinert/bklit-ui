/** Which technical sheets use a stock item, straight or through a batch. */

interface SheetLine {
  itemId?: string;
  prepId?: string;
  qty: number;
}
interface Sheet {
  _id: string;
  name: string;
  kind: "menu" | "prep";
  active: boolean;
  image?: string;
  lines: SheetLine[];
}
export interface UsedIn {
  id: string;
  name: string;
  image?: string;
  /** Quantity per serving, in the item's unit (straight use only). */
  qty: number | null;
  /** The batch that carries the item into this drink. */
  via: string | null;
}

export function usedIn(itemId: string, sheets: readonly Sheet[]): UsedIn[] {
  const live = sheets.filter((s) => s.active);
  const straight = (s: Sheet) =>
    s.lines
      .filter((l) => l.itemId === itemId)
      .reduce((sum, l) => sum + l.qty, 0);
  // Batches with the item, then batches made from those batches
  const preps = new Map<string, string>();
  for (let grew = true; grew; ) {
    grew = false;
    for (const s of live) {
      if (
        s.kind === "prep" &&
        !preps.has(s._id) &&
        (straight(s) > 0 ||
          s.lines.some((l) => l.prepId && preps.has(l.prepId)))
      ) {
        preps.set(s._id, s.name);
        grew = true;
      }
    }
  }
  return live
    .filter((s) => s.kind === "menu")
    .flatMap((s) => {
      const qty = straight(s);
      const batch = s.lines.find((l) => l.prepId && preps.has(l.prepId));
      if (!(qty > 0 || batch)) {
        return [];
      }
      return [
        {
          id: s._id,
          name: s.name,
          image: s.image,
          qty: qty > 0 ? qty : null,
          via:
            qty > 0 ? null : (preps.get(batch?.prepId as string) ?? null),
        },
      ];
    })
    .sort((a, b) => a.name.localeCompare(b.name));
}
