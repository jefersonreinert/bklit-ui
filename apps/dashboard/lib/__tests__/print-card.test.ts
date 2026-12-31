import assert from "node:assert/strict";
import { test } from "node:test";
import {
  type CardOptions,
  cardSize,
  cardSvg,
  clampMm,
  PAPER_SIZES,
  printHtml,
  tableText,
  wrap,
} from "../reservations/print-card";

const booking = {
  guest: "Anna & <Bob>",
  time: "21:00",
  covers: 25,
  tables: ["Table 07", "Table 08"],
  day: "2026-12-31",
  comment: "Till midnight",
};
const opts: CardOptions = {
  size: { w: 80, h: 100 },
  ink: "gold",
  showGuests: true,
  showTable: true,
  showDate: true,
  showNote: false,
  venue: "Vinomad",
  logo: null,
};

test("one page per reservation at the chosen size", () => {
  const html = printHtml([booking, booking, booking], opts, opts.size);
  assert.equal(html.match(/<section>/g)?.length, 3);
  assert.match(html, /@page\{size:80mm 100mm;margin:0\}/);
});

test("A4 landscape takes two reservations per sheet", () => {
  const paper = PAPER_SIZES[0];
  assert.ok(paper);
  assert.deepEqual(cardSize(paper), { w: 148.5, h: 210 });
  const html = printHtml(
    [booking, booking, booking],
    { ...opts, size: cardSize(paper) },
    paper
  );
  assert.equal(html.match(/<section>/g)?.length, 2);
  assert.equal(html.match(/<svg /g)?.length, 3);
  assert.match(html, /@page\{size:297mm 210mm;margin:0\}/);
});

test("card shows the booking and escapes the guest's name", () => {
  const svg = cardSvg(booking, opts);
  assert.match(svg, /Anna &amp; &lt;Bob&gt;/);
  assert.match(svg, /25 guests {2}· {2}Table 07 \+ 08/);
  assert.match(svg, /Thursday,? 31 December/);
  assert.doesNotMatch(svg, /Till midnight/);
  assert.match(cardSvg(booking, { ...opts, showNote: true }), /Till midnight/);
});

test("thermal cards use only black, at every size", () => {
  for (const size of PAPER_SIZES) {
    const svg = cardSvg(booking, { ...opts, size, ink: "black" });
    const colours = new Set(svg.match(/#[0-9a-f]{6}/g));
    assert.deepEqual([...colours].sort(), ["#000000", "#ffffff"]);
    assert.doesNotMatch(svg, /NaN/);
  }
});

test("helpers", () => {
  assert.equal(tableText([]), "");
  assert.equal(clampMm(5), 40);
  assert.equal(clampMm(Number.NaN), 100);
  assert.equal(wrap("one two three four", 30, 10, 2).length, 2);
  assert.match(wrap("one two three four", 30, 10, 2)[1] ?? "", /…$/);
});
