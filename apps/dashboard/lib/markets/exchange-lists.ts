"use client";

import { useSyncExternalStore } from "react";
import { siteUrl } from "./site-url";

/**
 * Every stock of the logo set by exchange (<site>/logos/exchanges.json),
 * for the watchlist's NYSE / Nasdaq / OTC sections. Loaded once per visit
 * and kept on the device for a day.
 */

export interface ExchangeList {
  mic: string;
  name: string;
  symbols: string[];
}

export const EXCHANGES = [
  { mic: "XNYS", name: "NYSE" },
  { mic: "XNAS", name: "Nasdaq" },
  { mic: "OTCM", name: "OTC" },
] as const;

const CACHE = "cb:logo-exchanges";
const SPACE = /\s+/;
const DAY = 24 * 60 * 60 * 1000;

let lists: ExchangeList[] | null = null;
let loading = false;
const listeners = new Set<() => void>();

/** { MIC: "KEY KEY …" } → the lists in EXCHANGES order (empty ones out). */
export function parseExchanges(json: string): ExchangeList[] {
  let byMic: Record<string, unknown> = {};
  try {
    byMic = JSON.parse(json) as Record<string, unknown>;
  } catch {
    return [];
  }
  const out: ExchangeList[] = [];
  for (const e of EXCHANGES) {
    const raw = byMic[e.mic];
    const symbols =
      typeof raw === "string" ? raw.split(SPACE).filter(Boolean) : [];
    if (symbols.length > 0) {
      out.push({ ...e, symbols });
    }
  }
  return out;
}

function set(json: string) {
  lists = parseExchanges(json);
  for (const l of listeners) {
    l();
  }
}

function load() {
  if (loading || typeof window === "undefined") {
    return;
  }
  loading = true;
  try {
    const raw = localStorage.getItem(CACHE);
    if (raw) {
      const c = JSON.parse(raw) as { at: number; json: string };
      set(c.json);
      if (Date.now() - c.at < DAY && lists && lists.length > 0) {
        return;
      }
    }
  } catch {
    // no cache
  }
  const base = siteUrl();
  if (!base) {
    return;
  }
  fetch(`${base}/logos/exchanges.json`)
    .then((r) =>
      r.ok ? r.text() : Promise.reject(new Error(String(r.status)))
    )
    .then((json) => {
      set(json);
      try {
        localStorage.setItem(CACHE, JSON.stringify({ at: Date.now(), json }));
      } catch {
        // storage full: the lists are still in memory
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

const snapshot = () => lists;

/** The exchange lists, or null while loading. */
export function useExchangeLists(): ExchangeList[] | null {
  return useSyncExternalStore(subscribe, snapshot, () => null);
}
