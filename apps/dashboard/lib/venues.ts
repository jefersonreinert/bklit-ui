"use client";

import { api } from "@/convex/_generated/api";
import type { Venue } from "@/convex/venues";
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
