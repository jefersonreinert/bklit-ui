import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { usedIn } from "../inventory/used-in";

const sheet = (
  _id: string,
  kind: "menu" | "prep",
  lines: { itemId?: string; prepId?: string; qty: number }[],
  active = true
) => ({ _id, name: _id, kind, lines, active });

describe("usedIn", () => {
  it("finds drinks with the item, straight or through batches", () => {
    const sheets = [
      sheet("Sour", "menu", [{ itemId: "gin", qty: 50 }]),
      sheet("Batch B", "prep", [{ prepId: "Batch A", qty: 10 }]),
      sheet("Batch A", "prep", [{ itemId: "gin", qty: 400 }]),
      sheet("Punch", "menu", [{ prepId: "Batch B", qty: 120 }]),
      sheet("Old", "menu", [{ itemId: "gin", qty: 50 }], false),
      sheet("Mojito", "menu", [{ itemId: "rum", qty: 50 }]),
    ];
    assert.deepEqual(
      usedIn("gin", sheets).map((u) => [u.name, u.qty, u.via]),
      [
        ["Punch", null, "Batch B"],
        ["Sour", 50, null],
      ]
    );
  });

  it("does not hang on batches that use each other", () => {
    const loop = [
      sheet("A", "prep", [{ prepId: "B", qty: 1 }]),
      sheet("B", "prep", [{ prepId: "A", qty: 1 }]),
    ];
    assert.deepEqual(usedIn("gin", loop), []);
  });
});
