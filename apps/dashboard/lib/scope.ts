"use client";

import { useCallback, useEffect, useSyncExternalStore } from "react";
import { getCompany, setCompany } from "@/lib/pos/store";

/**
 * Which bar the whole app is looking at: one venue key or "all".
 * Chosen once at the top of the sidebar; every page that works per bar
 * (Dashboard, Staff report, Reservas, Tableo, Operations, POS) follows it.
 * Kept in localStorage and mirrored in the URL (?bar=) so a link opens on
 * the same bar.
 */

export const ALL_BARS = "all";
const KEY = "cb:scope";
const PARAM = "bar";
const VALID = /^[a-z0-9-]{2,32}$/;

let scope: string | null = null;
const listeners = new Set<() => void>();

function fromUrl() {
  try {
    const v = new URLSearchParams(window.location.search).get(PARAM);
    return v && (v === ALL_BARS || VALID.test(v)) ? v : null;
  } catch {
    return null;
  }
}

export function getScope(): string {
  if (scope === null) {
    if (typeof window === "undefined") {
      return ALL_BARS;
    }
    let saved: string | null = null;
    try {
      saved = localStorage.getItem(KEY);
    } catch {
      // private mode
    }
    scope = fromUrl() ?? saved ?? ALL_BARS;
  }
  return scope;
}

function writeUrl(value: string) {
  try {
    const url = new URL(window.location.href);
    if (url.searchParams.get(PARAM) === value) {
      return;
    }
    url.searchParams.set(PARAM, value);
    window.history.replaceState(window.history.state, "", url);
  } catch {
    // not a browser
  }
}

export function setScope(value: string) {
  if (!(value === ALL_BARS || VALID.test(value)) || value === getScope()) {
    return;
  }
  scope = value;
  try {
    localStorage.setItem(KEY, value);
  } catch {
    // private mode
  }
  writeUrl(value);
  // The POS works on one business at a time: follow a specific bar
  if (value !== ALL_BARS && getCompany() !== value) {
    setCompany(value);
  }
  for (const l of listeners) {
    l();
  }
}

function subscribe(l: () => void) {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
}

/** The current scope: a venue key or ALL_BARS. */
export function useScope(): string {
  const value = useSyncExternalStore(subscribe, getScope, () => ALL_BARS);
  // Keep ?bar= in the address after client-side navigation
  useEffect(() => {
    writeUrl(value);
  }, [value]);
  return value;
}

/**
 * A page's bar picker tied to the global scope. `allToken` is the value
 * the page uses for "all bars" (e.g. "__all__" or "all").
 */
export function useScopePick(
  allToken: string
): [string, (value: string) => void] {
  const value = useScope();
  const set = useCallback(
    (v: string) => setScope(v === allToken ? ALL_BARS : v),
    [allToken]
  );
  return [value === ALL_BARS ? allToken : value, set];
}
