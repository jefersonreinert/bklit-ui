import { describe, expect, it } from "vitest";
import { addToCounted, nothingAdded } from "../inventory/count-add";

describe("Adding to a counted item", () => {
  it("adds the bottles found now to what was counted", () => {
    expect(
      addToCounted(
        { full: 7, weights: [], loose: 0 },
        { full: 1, weights: [], loose: 0 }
      )
    ).toEqual({ full: 8, weights: [], loose: 0 });
  });
  it("keeps the open bottles weighed before and adds new ones", () => {
    expect(
      addToCounted(
        { full: 2, weights: [825], loose: 10 },
        { full: 0, weights: [700], loose: 5 }
      )
    ).toEqual({ full: 2, weights: [825, 700], loose: 15 });
  });
  it("knows when nothing was typed", () => {
    expect(nothingAdded({ full: 0, weights: [], loose: 0 })).toBe(true);
    expect(nothingAdded({ full: 1, weights: [], loose: 0 })).toBe(false);
  });
});
