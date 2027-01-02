import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { eanBars } from "../flyers/ean";
import { cleanFacts, prefill, properCase } from "../flyers/facts";
import { flyerSvg, wrap } from "../flyers/template";
import { storageUrl } from "../pos/storage-url";

const look = { crest: "grapes", art: "vineyard", tone: "cream", draft: false } as const;

describe("flyers", () => {
  it("draws the bars of a valid EAN-13 and refuses a wrong one", () => {
    // GS1 example 5901234123457
    assert.equal(
      eanBars("5901234123457")?.bars,
      "10100010110100111011001100100110111101001110101010110011011011001000010101110010011101000100101"
    );
    assert.equal(eanBars("5901234123458"), null);
    assert.equal(eanBars("96385074")?.bars.length, 67);
  });

  it("fills in from the bar's records and doubts the dispensers' portal", () => {
    const r = prefill({
      dispenser: { name: "MARSOVIN ANTONIN NOIR", title1: "ANTONIN NOIR", title2: "BORDEAUX BLEND", origin: "MLT", vintage: "2024", volumeMl: 750 },
      item: { name: "Antonin Rouge", unit: "ml", size: 750, barcodes: ["5352206072271"] },
      product: null,
    });
    assert.equal(r.facts.name, "Antonin Rouge");
    assert.equal(r.facts.country, "Malta");
    assert.equal(r.facts.size, "75 cl");
    assert.equal(r.facts.ean, "5352206072271");
    assert.deepEqual(r.unsure.sort(), ["country", "grape", "vintage"]);
    assert.equal(r.facts.producedBy, undefined);
  });

  it("keeps only known facts and tidy names", () => {
    assert.deepEqual(cleanFacts({ name: "  A   B ", nope: "x", grape: " " }), { name: "A B" });
    assert.equal(properCase("CHATEAU D'ARTHUS DE MALLE"), "Chateau D'Arthus de Malle");
    assert.equal(properCase("Antonin Rouge"), "Antonin Rouge");
  });

  it("leaves empty facts out, escapes text and marks drafts", () => {
    const { svg } = flyerSvg({ name: "A & <B>", vintage: "2024" }, { ...look, draft: true });
    assert.ok(svg.includes("A &amp; &lt;B&gt;"));
    assert.ok(svg.includes("DRAFT"));
    assert.ok(!svg.includes("TASTING NOTES"));
    assert.ok(!flyerSvg({ name: "A" }, look).svg.includes("DRAFT"));
    assert.ok(!svg.includes("NaN"));
  });

  it("fits the longest allowed texts on the page", () => {
    const long = (n: number) => "Lorem ipsum dolor ".repeat(60).slice(0, n).trim();
    const r = flyerSvg(
      { name: long(80), region: long(60), appellation: long(120), quality: long(60), vintage: "2024", estate: long(80), style: long(40), grape: long(160), origin: long(120), aging: long(120), tasting: long(220), pairing: long(220), alcohol: "14.5% vol.", size: "75 cl", country: "Malta", text: long(900), editionTitle: long(40), editionText: long(200), producedBy: long(120), ean: "5352206072271" },
      look
    );
    assert.equal(r.overflow, false);
  });

  it("returns the pictures apart for the PDF", () => {
    const r = flyerSvg({ name: "A" }, { ...look, crest: "image", crestHref: "x.png", noImages: true });
    assert.equal(r.pictures.length, 1);
    assert.ok(!r.svg.includes("<image"));
  });

  it("wraps without losing a letter", () => {
    const s = "one two threeeeeeeeeeee four";
    assert.equal(wrap(s, 8, (t) => t.length).join("").replace(/ /g, ""), s.replace(/ /g, ""));
  });

  it("points file links to the address this device reaches", () => {
    assert.equal(storageUrl("http://127.0.0.1:3210/api/storage/a", "https://x.dev/"), "https://x.dev/api/storage/a");
    assert.equal(storageUrl("https://cdn.test/a.png", "https://x.dev"), "https://cdn.test/a.png");
  });
});
