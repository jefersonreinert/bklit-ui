import assert from "node:assert/strict";
import { test } from "node:test";
import {
  cotIndex,
  flipAgo,
  groupStats,
  sentiment,
  streak,
  zScore,
} from "../analytics";
import { cotForSymbol } from "../instruments";
import { expectedLatest } from "../reports";

const wk = (net: number, oi = 1000) => ({
  t: 0,
  oi,
  l: [Math.max(net, 0) + 100],
  s: [Math.max(-net, 0) + 100],
});

test("cot index spans 0..100 of the window", () => {
  assert.equal(cotIndex([0, 5, 10, 0, 10, 0, 10, 0, 10, 0, 10], 52), 100);
  assert.equal(cotIndex([0, 5, 10, 0, 10, 0, 10, 0, 10, 10, 0], 52), 0);
  assert.equal(cotIndex([1, 2, 3], 52), null);
});

test("z-score of the last value", () => {
  const v = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 10];
  assert.ok((zScore(v, 52) ?? 0) > 3);
});

test("streak and flip", () => {
  assert.equal(streak([1, 2, 3, 4]), 3);
  assert.equal(streak([5, 4, 3, 4]), 1);
  assert.equal(streak([5, 4, 3, 2]), -3);
  assert.equal(flipAgo([-5, -3, 2]), 0);
  assert.equal(flipAgo([-5, 1, 2, 3]), 2);
  assert.equal(flipAgo([1, 2, 3]), null);
});

test("sentiment rule of the COT EA", () => {
  assert.equal(sentiment(200, 1000), "Strong Bullish");
  assert.equal(sentiment(60, 1000), "Bullish");
  assert.equal(sentiment(0, 1000), "Neutral");
  assert.equal(sentiment(-60, 1000), "Bearish");
  assert.equal(sentiment(-200, 1000), "Strong Bearish");
});

test("group stats: net, change, extreme", () => {
  const weeks = Array.from({ length: 30 }, (_, i) => wk(i * 10));
  const s = groupStats(weeks, 0);
  assert.ok(s);
  assert.equal(s.net, 290);
  assert.equal(s.chg1, 10);
  assert.equal(s.extreme, "long");
  assert.equal(s.streak, 29);
});

test("symbol → COT market", () => {
  assert.equal(cotForSymbol("GC=F")?.key, "GOLD");
  assert.equal(cotForSymbol(undefined, "EURUSD.r")?.key, "EUR");
  assert.equal(cotForSymbol("#US500")?.key, "SPX");
  assert.equal(cotForSymbol("mt5:USDJPY")?.key, "JPY");
  assert.equal(cotForSymbol("AAPL"), null);
});

test("expected latest report is a Tuesday before the last Friday release", () => {
  // Fri 2026-12-18 21:00 UTC (after release) → Tue 2026-12-15
  assert.equal(
    new Date(expectedLatest(Date.UTC(2026, 11, 18, 21))).toISOString().slice(0, 10),
    "2026-12-15"
  );
  // Fri 2026-12-18 12:00 UTC (before release) → Tue 2026-12-08
  assert.equal(
    new Date(expectedLatest(Date.UTC(2026, 11, 18, 12))).toISOString().slice(0, 10),
    "2026-12-08"
  );
});
