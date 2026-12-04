"use client";

import { useSyncExternalStore } from "react";
import { siteUrl } from "@/lib/markets/site-url";
import { logoKey } from "./logo-key";

/**
 * Which stocks have a logo in the database (<site>/logos/index.txt), loaded
 * once per visit and kept on the device for the next one, so the watchlist
 * and charts show logos right away and never ask for one that is missing.
 */

const CACHE = "cb:logo-keys";
const SPACE = /\s+/;
const DAY = 24 * 60 * 60 * 1000;

let keys: Set<string> | null = null;
let loading = false;
const listeners = new Set<() => void>();

function set(text: string) {
  keys = new Set(text.split(SPACE).filter(Boolean));
  for (const l of listeners) {
    l();
  }
}

function load() {
  if (loading || typeof window === "undefined") {
    return;
  }
  loading = true;
  let fresh = false;
  try {
    const raw = localStorage.getItem(CACHE);
    if (raw) {
      const c = JSON.parse(raw) as { at: number; keys: string };
      set(c.keys);
      fresh = Date.now() - c.at < DAY;
    }
  } catch {
    // no cache
  }
  if (fresh) {
    return;
  }
  const base = siteUrl();
  if (!base) {
    return;
  }
  fetch(`${base}/logos/index.txt`)
    .then((r) =>
      r.ok ? r.text() : Promise.reject(new Error(String(r.status)))
    )
    .then((text) => {
      set(text);
      try {
        localStorage.setItem(
          CACHE,
          JSON.stringify({ at: Date.now(), keys: text })
        );
      } catch {
        // storage full: the list is still in memory
      }
    })
    .catch(() => {
      loading = false;
    });
}

function subscribe(l: () => void) {
  listeners.add(l);
  load();
  return () => listeners.delete(l);
}

const snapshot = () => keys;

/** URL of a symbol's logo in the database, or null (none / not a stock). */
export function useLogoUrl(symbol: string): string | null {
  const all = useSyncExternalStore(subscribe, snapshot, () => null);
  const key = logoKey(symbol);
  if (!(key && all?.has(key))) {
    return null;
  }
  return `${siteUrl()}/logos/${key}.svg`;
}
