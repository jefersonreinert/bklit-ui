import assert from "node:assert/strict";
import { test } from "node:test";
import { PINE_TEMPLATES, pineErrorOf, pineTitle, runPine } from "../pine";

const candles = Array.from({ length: 300 }, (_, i) => {
  const close = 100 + Math.sin(i / 8) * 5 + i * 0.02;
  return {
    time: Date.UTC(2026, 0, 1) + i * 60_000,
    open: close - 0.3,
    high: close + 0.6,
    low: close - 0.8,
    close,
  };
});

test("every template compiles and plots on the candles", async () => {
  for (const t of PINE_TEMPLATES) {
    const r = await runPine(t.source, candles);
    assert.ok(r.plots.length > 0, t.name);
    const line = r.plots.find((p) => p.style !== "hline");
    assert.ok(line, `${t.name}: has a series`);
    assert.equal(line.values.length, candles.length);
    assert.ok(
      line.values.some((v) => v !== null),
      `${t.name}: has values`
    );
  }
});

test("overlay flag and pane plots", async () => {
  const rsi = PINE_TEMPLATES.find((t) => t.name === "RSI");
  const sma = PINE_TEMPLATES.find((t) => t.name.includes("SMA"));
  assert.ok(rsi && sma);
  assert.equal((await runPine(rsi.source, candles)).overlay, false);
  assert.equal((await runPine(sma.source, candles)).overlay, true);
  const macd = await runPine(
    PINE_TEMPLATES.find((t) => t.name === "MACD")?.source ?? "",
    candles
  );
  assert.ok(macd.plots.some((p) => p.style === "histogram"));
});

test("syntax errors point at the line", async () => {
  try {
    await runPine('//@version=6\nindicator("x")\nplot(close +)', candles);
    assert.fail("should not compile");
  } catch (e) {
    const err = pineErrorOf(e);
    assert.equal(err.line, 3);
  }
});

test("title from indicator()", () => {
  assert.equal(pineTitle('indicator("Minha média", overlay=true)'), "Minha média");
  assert.equal(pineTitle("plot(close)"), null);
});
