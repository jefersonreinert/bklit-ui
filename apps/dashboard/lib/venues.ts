"use client";

import { api } from "@/convex/_generated/api";
import type { Venue } from "@/convex/venues";
import type { Venue as Venue_ } from "@/lib/ops/sheet-pdf";
import { usePosQuery } from "@/lib/pos/store";

export type { Venue } from "@/convex/venues";

const BASE = process.env.NEXT_PUBLIC_BASE_PATH ?? "";

/**
 * Every venue this browser can see, from the registry (no lists in code).
 * undefined while loading, null when locked, [] when there are none.
 */
export function useVenues(): Venue[] | null | undefined {
  return usePosQuery(api.venues.list, {});
}

/** Active venues only, in display order. */
export function useActiveVenues() {
  const all = useVenues();
  return all ? all.filter((v) => v.active) : all;
}

/** A venue by key from a loaded list. */
export function venueByKey(list: Venue[] | null | undefined, key: string) {
  return list?.find((v) => v.key === key);
}

/** Logo URL ready for <img src> (handles the app's base path). */
export function venueLogo(v: Pick<Venue, "logo"> | undefined) {
  if (!v?.logo) {
    return;
  }
  return v.logo.startsWith("/") ? `${BASE}${v.logo}` : v.logo;
}

/** key → venue, for lookups by the `company` stored on each record. */
export function useVenueMap(): Record<string, Venue> {
  const list = useVenues();
  const map: Record<string, Venue> = {};
  for (const v of list ?? []) {
    map[v.key] = v;
  }
  return map;
}

/** key → display name (falls back to the key while loading). */
export function useVenueNames(): Record<string, string> {
  const map = useVenueMap();
  const names: Record<string, string> = {};
  for (const [k, v] of Object.entries(map)) {
    names[k] = v.name;
  }
  return names;
}

/** Keys of the active venues, in display order. */
export function useVenueKeys(): string[] {
  return (useActiveVenues() ?? []).map((v) => v.key);
}

/** The shape the PDF letterheads use (sheet-pdf, contracts, handbook). */
export type SheetVenue = Venue_;

export function sheetVenue(v: Venue | undefined, key: string): SheetVenue {
  if (!v) {
    return { name: key, accent: "#333333" };
  }
  return {
    name: v.name,
    logo: v.logo,
    accent: v.color,
    tagline: v.tagline,
    legal: v.legalName,
    footer: v.footer,
  };
}

/** Letterhead of one venue, readable without login (contract signing). */
export function useBrand(
  key: string | null | undefined
): SheetVenue | undefined {
  const b = usePosQuery(api.venues.brand, { key: key ?? "" });
  if (!(key && b)) {
    return;
  }
  return {
    name: b.name,
    logo: b.logo,
    accent: b.color,
    tagline: b.tagline,
    legal: b.legalName,
    footer: b.footer,
  };
}
