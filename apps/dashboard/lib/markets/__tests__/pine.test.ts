import assert from "node:assert/strict";
import { test } from "node:test";
import {
  mergePine,
  PINE_TEMPLATES,
  pineErrorOf,
  pineInputs,
  pineTitle,
  pineWarnings,
  runPine,
} from "../pine";

const candles = Array.from({ length: 300 }, (_, i) => {
  const close = 100 + Math.sin(i / 8) * 5 + i * 0.02;
  return {
    time: Date.UTC(2026, 0, 1) + i * 60_000,
    open: close + (i % 3 === 0 ? 0.3 : -0.3),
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

const DRAW = `//@version=6
indicator("D", overlay=true, max_labels_count=500)
if bar_index == last_bar_index - 20
    label.new(bar_index, high, "Topo", color=color.red, textcolor=color.white, style=label.style_label_down, size=size.small)
    line.new(bar_index-10, low, bar_index, high, color=color.blue, width=2, style=line.style_dashed, extend=extend.right)
    box.new(bar_index-20, high, bar_index-5, low, border_color=color.orange, bgcolor=color.new(color.orange, 80), text="Zona")
    l1 = line.new(bar_index-30, 90, bar_index, 90)
    l2 = line.new(bar_index-30, 95, bar_index, 95)
    linefill.new(l1, l2, color.new(color.green, 70))
    polyline.new(array.from(chart.point.from_index(bar_index-5, 100), chart.point.from_index(bar_index, 98)), line_color=color.purple)
    label.new(time, close, "T", xloc=xloc.bar_time, yloc=yloc.abovebar, style=label.style_circle)
var t = table.new(position.bottom_left, 3, 2)
if barstate.islast
    table.cell(t, 0, 0, "A")
    table.cell(t, 0, 1, "merged")
    table.merge_cells(t, 0, 1, 2, 1)
p1 = plot(ta.sma(close, 10), "A")
p2 = plot(ta.sma(close, 30), "B", offset=2)
fill(p1, p2, color.new(color.blue, 85), "F")
plot(close, "N", color = close > open ? color.green : na)
barcolor(close > open ? color.green : na)
plotchar(close > open, "C", "▲", location.belowbar, color.green)
plotcandle(open, high, low, close, "PC")
`;

test("drawings come back placed on the chart's candles", async () => {
  const r = await runPine(DRAW, candles);
  const at = candles.length - 1 - 20;
  const d = r.drawings;
  assert.equal(d.labels.length, 2);
  assert.equal(d.labels[0]?.x, at);
  assert.equal(d.labels[0]?.text, "Topo");
  assert.equal(d.labels[0]?.style, "label_down");
  // xloc.bar_time lands on the same candle
  assert.equal(Math.round(d.labels[1]?.x ?? -1), at);
  assert.equal(d.labels[1]?.yloc, "abovebar");
  assert.equal(d.lines.length, 3);
  assert.equal(d.lines[0]?.x1, at - 10);
  assert.equal(d.lines[0]?.extend, "r");
  assert.equal(d.boxes[0]?.text, "Zona");
  assert.equal(d.linefills.length, 1);
  assert.equal(d.polylines[0]?.points.length, 2);
  const table = d.tables[0];
  assert.equal(table?.position, "bottom_left");
  assert.equal(table?.cells[1]?.[0]?.colSpan, 3);
  assert.equal(table?.cells[1]?.[1], null);
});

test("fills, na colours, offset, barcolor, plotchar, plotcandle", async () => {
  const r = await runPine(DRAW, candles);
  assert.equal(r.fills[0]?.plot1, "A");
  assert.equal(r.fills[0]?.plot2, "B");
  const n = r.plots.find((p) => p.title === "N");
  const down = candles.findIndex((c) => c.close < c.open);
  assert.equal(n?.colors[down], "transparent");
  const b = r.plots.find((p) => p.title === "B");
  const a = r.plots.find((p) => p.title === "A");
  // offset=2: B is drawn two candles later
  const firstA = a?.values.findIndex((v) => v !== null) ?? -1;
  const firstB = b?.values.findIndex((v) => v !== null) ?? -1;
  assert.equal(firstB - firstA, 20 + 2);
  assert.ok(r.barColors?.some((c) => c === "#4CAF50"));
  const ch = r.plots.find((p) => p.style === "char");
  assert.equal(ch?.char, "▲");
  assert.equal(r.candles[0]?.ohlc.at(-1)?.[3], candles.at(-1)?.close);
});

test("TradingView-only parts are explained", async () => {
  const src = `// comment with volume
import toodegrees/forex_factory_utility/17 as ffUtil
//@version=6
indicator("x")
s = request.seed("a", "b", close)
plot(close)`;
  const w = pineWarnings(src);
  assert.ok(w[0]?.includes("toodegrees/forex_factory_utility/17"));
  assert.ok(w.some((x) => x.startsWith("request.seed")));
  assert.ok(!w.some((x) => x.startsWith("volume")), "comments are ignored");
  try {
    await runPine(src, candles);
    assert.fail("should not run");
  } catch (e) {
    const err = pineErrorOf(e);
    assert.ok(err.message.includes("bibliotecas publicadas no TradingView"));
    assert.ok(err.message.includes("toodegrees/forex_factory_utility/17"));
  }
});
