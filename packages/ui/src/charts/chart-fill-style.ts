"use client";

import { useSyncExternalStore } from "react";
import type { PatternPresetKey } from "./pattern-preset";

/**
 * App-wide look of area and bar fills, chosen once (e.g. in the app's
 * settings) and followed by every `Area` and `Bar` whose fill is a plain
 * colour. A series that passes its own `url(#…)` fill, or
 * `followFillStyle={false}`, keeps its own look.
 *
 * - `default`: each chart's own look (areas fade, bars are solid).
 * - `gradient`: areas and bars fade toward the bottom.
 * - `solid`: flat colour.
 * - `pattern`: a pattern preset in the series colour, optionally over a
 *   soft gradient wash (`tint`).
 */
export type ChartFillMode = "default" | "gradient" | "solid" | "pattern";

export interface ChartFillStyle {
  mode: ChartFillMode;
  pattern: Exclude<PatternPresetKey, "none">;
  /** Tile size multiplier. */
  scale: number;
  /** Pattern opacity 0–1. */
  opacity: number;
  /** Soft gradient wash of the series colour under the pattern. */
  tint: boolean;
}

export const DEFAULT_CHART_FILL_STYLE: ChartFillStyle = {
  mode: "default",
  pattern: "diagonal-up",
  scale: 1,
  opacity: 0.8,
  tint: true,
};

let current: ChartFillStyle = DEFAULT_CHART_FILL_STYLE;
const listeners = new Set<() => void>();

export function setChartFillStyle(next: Partial<ChartFillStyle>) {
  current = { ...current, ...next };
  for (const l of listeners) {
    l();
  }
}

export const getChartFillStyle = () => current;

export function useChartFillStyle(): ChartFillStyle {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => current,
    () => DEFAULT_CHART_FILL_STYLE
  );
}
