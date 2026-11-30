/**
 * Adding to an item already counted: what was found now (full containers,
 * open bottles' weights, loose quantity) goes on top of what was counted
 * before, so the person only types the extra bottles.
 */

export interface CountParts {
  full: number;
  weights: number[];
  loose: number;
}

export const nothingAdded = (a: CountParts) =>
  a.full <= 0 && a.weights.length === 0 && a.loose <= 0;

export function addToCounted(
  before: CountParts | undefined,
  added: CountParts
): CountParts {
  return {
    full: (before?.full ?? 0) + Math.max(0, added.full),
    weights: [...(before?.weights ?? []), ...added.weights],
    loose: (before?.loose ?? 0) + Math.max(0, added.loose),
  };
}
