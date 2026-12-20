"use client";

import { useSyncExternalStore } from "react";
import type { Drawing } from "@/components/pages/trading/mt5/tv/drawing-engine";
import type { DrawToolType } from "@/components/pages/trading/mt5/tv/drawing-engine";
import type { ChartSettings } from "@/components/pages/trading/mt5/engine/ChartEngine";

/**
 * Chart extras kept on this device only (not in the synced trading store):
 * the multi-chart grid, saved layouts, price alerts, the starred
 * timeframes of the top bar and the favourite drawing tools.
 */

function localStore<T>(key: string, fallback: T) {
  let cache: T | null = null;
  const listeners = new Set<() => void>();
  const read = (): T => {
    if (cache !== null) {
      return cache;
    }
    try {
      const raw = localStorage.getItem(key);
      cache = raw ? { ...fallbackCopy(), ...JSON.parse(raw) } : fallbackCopy();
    } catch {
      cache = fallbackCopy();
    }
    return cache as T;
  };
  // Arrays are stored as-is (spread would turn them into objects)
  const fallbackCopy = (): T =>
    Array.isArray(fallback) ? ([...fallback] as T) : ({ ...fallback } as T);
  const readArraySafe = (): T => {
    if (!Array.isArray(fallback)) {
      return read();
    }
    if (cache !== null) {
      return cache;
    }
    try {
      const raw = localStorage.getItem(key);
      const parsed = raw ? JSON.parse(raw) : null;
      cache = Array.isArray(parsed) ? (parsed as T) : fallbackCopy();
    } catch {
      cache = fallbackCopy();
    }
    return cache as T;
  };
  const get = Array.isArray(fallback) ? readArraySafe : read;
  const subscribe = (l: () => void) => {
    listeners.add(l);
    const onStorage = (e: StorageEvent) => {
      if (e.key === key) {
        cache = null;
        l();
      }
    };
    window.addEventListener("storage", onStorage);
    return () => {
      listeners.delete(l);
      window.removeEventListener("storage", onStorage);
    };
  };
  const set = (fn: (v: T) => T) => {
    cache = fn(get());
    try {
      localStorage.setItem(key, JSON.stringify(cache));
    } catch {
      // private mode: kept for this session
    }
    for (const l of listeners) {
      l();
    }
  };
  const use = () => useSyncExternalStore(subscribe, get, () => fallback);
  return { get, set, use };
}

/* ------------------------------ Chart grid ------------------------------ */

export type GridLayout = "1" | "2v" | "2h" | "3l" | "3v" | "3h" | "4";

export const GRID_LAYOUTS: {
  id: GridLayout;
  panes: number;
  name: string;
}[] = [
  { id: "1", panes: 1, name: "1 gráfico" },
  { id: "2v", panes: 2, name: "2 lado a lado" },
  { id: "2h", panes: 2, name: "2 empilhados" },
  { id: "3l", panes: 3, name: "1 grande + 2" },
  { id: "3v", panes: 3, name: "3 lado a lado" },
  { id: "3h", panes: 3, name: "3 empilhados" },
  { id: "4", panes: 4, name: "4 em grade" },
];

export interface GridPane {
  symbol: string;
  tf: string;
}

export interface GridState {
  layout: GridLayout;
  /** Extra panes (the main chart is pane 0 and lives in the trading store) */
  panes: GridPane[];
  /** Every pane shows the main chart's symbol (multi-timeframe view) */
  syncSymbol: boolean;
  /** Every pane follows the main chart's timeframe */
  syncTf: boolean;
  /** Crosshair time shared by the panes */
  syncCrosshair: boolean;
}

const GRID_DEFAULT: GridState = {
  layout: "1",
  panes: [],
  syncSymbol: false,
  syncTf: false,
  syncCrosshair: true,
};

const grid = localStore<GridState>("cb:chart-grid:v1", GRID_DEFAULT);
export const useGrid = grid.use;
export const getGrid = grid.get;
export const updateGrid = (patch: Partial<GridState>) =>
  grid.set((g) => ({ ...g, ...patch }));

/** Multi-timeframe defaults for new panes, after the main timeframe. */
const NEXT_TF: Record<string, string> = {
  "1m": "5m",
  "5m": "15m",
  "15m": "1h",
  "30m": "4h",
  "1h": "4h",
  "4h": "D",
  D: "W",
  W: "M",
  M: "W",
};

export function setGridLayout(
  layout: GridLayout,
  main: { symbol: string; tf: string },
  suggestions: string[]
) {
  const count = (GRID_LAYOUTS.find((l) => l.id === layout)?.panes ?? 1) - 1;
  grid.set((g) => {
    const panes = [...g.panes];
    let tf = main.tf;
    while (panes.length < count) {
      tf = NEXT_TF[tf] ?? "1h";
      const symbol =
        suggestions.find(
          (s) => s !== main.symbol && !panes.some((p) => p.symbol === s)
        ) ?? main.symbol;
      panes.push({ symbol, tf });
    }
    return { ...g, layout, panes: panes.slice(0, Math.max(count, 0)) };
  });
}

export function setPane(i: number, patch: Partial<GridPane>) {
  grid.set((g) => ({
    ...g,
    panes: g.panes.map((p, n) => (n === i ? { ...p, ...patch } : p)),
  }));
}

/** Close one extra pane: the layout shrinks to the next size down. */
export function closePane(i: number) {
  grid.set((g) => {
    const panes = g.panes.filter((_, n) => n !== i);
    const layout: GridLayout =
      panes.length === 0 ? "1" : panes.length === 1 ? "2v" : panes.length === 2 ? "3l" : "4";
    return { ...g, panes, layout };
  });
}

/* --------------------------- Shared crosshair --------------------------- */

let crossTime: number | null = null;
const crossListeners = new Set<() => void>();
export function setCrossTime(t: number | null) {
  if (t === crossTime) {
    return;
  }
  crossTime = t;
  for (const l of crossListeners) {
    l();
  }
}
export const useCrossTime = () =>
  useSyncExternalStore(
    (l) => {
      crossListeners.add(l);
      return () => crossListeners.delete(l);
    },
    () => crossTime,
    () => null
  );

/* ------------------------------- Layouts -------------------------------- */

export interface SavedLayout {
  id: string;
  name: string;
  savedAt: number;
  symbol: string;
  tf: string;
  grid: GridState;
  settings?: ChartSettings;
  /** Drawings of the layout's symbols when it was saved */
  drawings?: Record<string, Drawing[]>;
}

interface LayoutsState {
  list: SavedLayout[];
  /** Layout open now (null = not saved yet) */
  current: string | null;
  /** Save the open layout by itself every minute */
  autosave: boolean;
}

const layouts = localStore<LayoutsState>("cb:chart-layouts:v1", {
  list: [],
  current: null,
  autosave: false,
});
export const useLayouts = layouts.use;
export const getLayouts = layouts.get;
export const updateLayouts = layouts.set;

/* ----------------------------- Price alerts ----------------------------- */

export interface PriceAlert {
  id: string;
  symbol: string;
  label: string;
  price: number;
  /** Fires when the price crosses up (above) or down (below) */
  dir: "above" | "below";
  createdAt: number;
  /** When it fired (kept in the list as history) */
  firedAt?: number;
  note?: string;
}

const alerts = localStore<PriceAlert[]>("cb:price-alerts:v1", []);
export const useAlerts = alerts.use;
export const getAlerts = alerts.get;
export const updateAlerts = alerts.set;

export function addAlert(a: Omit<PriceAlert, "id" | "createdAt">) {
  const alert: PriceAlert = {
    ...a,
    id: crypto.randomUUID(),
    createdAt: Date.now(),
  };
  alerts.set((l) => [...l, alert]);
  return alert;
}

export const removeAlert = (id: string) =>
  alerts.set((l) => l.filter((a) => a.id !== id));

/* ------------------------- Starred timeframes ------------------------- */

interface TfStars {
  /** null = every standard timeframe (the default) */
  ids: string[] | null;
}
const tfStars = localStore<TfStars>("cb:tf-stars:v1", { ids: null });
export const useTfStars = tfStars.use;
export function toggleTfStar(id: string, all: string[]) {
  tfStars.set((s) => {
    const ids = s.ids ?? all;
    return {
      ids: ids.includes(id) ? ids.filter((x) => x !== id) : [...ids, id],
    };
  });
}

/* ------------------------ Favourite drawing tools ------------------------ */

interface ToolFavs {
  tools: DrawToolType[];
  /** Show the floating favourites bar on the chart */
  bar: boolean;
  /** Where the bar floats (fractions of the chart box) */
  pos: { x: number; y: number };
}
const toolFavs = localStore<ToolFavs>("cb:draw-favs:v1", {
  tools: ["trendline", "hline", "fibonacci", "rectangle"],
  bar: true,
  pos: { x: 0.5, y: 0.02 },
});
export const useToolFavs = toolFavs.use;
export const updateToolFavs = toolFavs.set;
export const toggleToolFav = (t: DrawToolType) =>
  toolFavs.set((f) => ({
    ...f,
    tools: f.tools.includes(t)
      ? f.tools.filter((x) => x !== t)
      : [...f.tools, t],
  }));

/* ----------------------------- Chart clock ----------------------------- */

const clock = localStore<{ show: boolean }>("cb:chart-clock:v1", {
  show: true,
});
export const useClockPref = clock.use;
export const toggleClock = () => clock.set((c) => ({ show: !c.show }));
