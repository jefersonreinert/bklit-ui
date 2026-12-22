/**
 * Keyboard commands for the main chart's view (move, zoom, first/last bar).
 * The trading page sends them; the chart listening (the main one) applies
 * them to its visible window.
 */

export type ChartCommand =
  | { type: "pan"; bars: number }
  | { type: "zoom"; factor: number }
  | { type: "edge"; to: "first" | "last" };

const listeners = new Set<(c: ChartCommand) => void>();

export function chartCommand(c: ChartCommand) {
  for (const fn of listeners) {
    fn(c);
  }
}

export function onChartCommand(fn: (c: ChartCommand) => void) {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}
