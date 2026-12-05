import assert from "node:assert/strict";
import { test } from "node:test";
import {
  mergePine,
  PINE_TEMPLATES,
  pineErrorOf,
  pineInputs,
  pineTitle,
  runPine,
} from "../pine";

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

test("inputs change the result", async () => {
  const src = `//@version=6
indicator("T", overlay=true)
len = input.int(20, "Período")
plot(ta.sma(close, len), "L")
`;
  const a = await runPine(src, candles);
  const b = await runPine(src, candles, { Período: 5 });
  assert.notEqual(a.plots[0]?.values.at(-1), b.plots[0]?.values.at(-1));
  const meta = await pineInputs(src);
  assert.equal(meta[0]?.title, "Período");
  assert.equal(meta[0]?.defval, 20);
});

const script = (id: string, updatedAt: number, name = id) => ({
  id,
  name,
  source: "x",
  onChart: false,
  updatedAt,
});
const remote = (sid: string, updatedAt: number, over = {}) => ({
  sid,
  name: sid,
  source: "x",
  onChart: false,
  inputs: null,
  deleted: false,
  updatedAt,
  ...over,
});

test("merge: newest wins, local-only goes up", () => {
  const m = mergePine(
    [script("a", 10, "a-local"), script("b", 50, "b-local"), script("c", 5)],
    {},
    [remote("a", 20, { name: "a-remote" }), remote("b", 30), remote("d", 1)]
  );
  const byId = Object.fromEntries(m.pine.map((s) => [s.id, s]));
  assert.equal(byId.a?.name, "a-remote");
  assert.equal(byId.b?.name, "b-local");
  assert.ok(byId.d);
  assert.deepEqual(m.push.map((p) => p.sid).sort(), ["b", "c"]);
});

test("merge: deletes travel both ways", () => {
  // Deleted elsewhere after our last edit: gone here
  let m = mergePine([script("a", 10)], {}, [remote("a", 20, { deleted: true })]);
  assert.equal(m.pine.length, 0);
  // Deleted here after the server's copy: tombstone goes up, not re-added
  m = mergePine([], { a: 30 }, [remote("a", 20)]);
  assert.equal(m.pine.length, 0);
  assert.equal(m.push[0]?.deleted, true);
  // Edited elsewhere after our delete: comes back
  m = mergePine([], { a: 10 }, [remote("a", 20)]);
  assert.equal(m.pine.length, 1);
  assert.deepEqual(m.deleted, {});
});
