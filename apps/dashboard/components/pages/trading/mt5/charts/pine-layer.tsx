import { type ReactNode, useId, useMemo } from "react";
import type {
  PineBox,
  PineCandles,
  PineDrawings,
  PineFill,
  PineLabel,
  PineLine,
  PineOutput,
  PinePlot,
  PinePolyline,
  PineResult,
  PineTable,
} from "@/lib/markets/pine";
import { useChart } from "./chart-context";

/**
 * Draws Pine Script® output: plots (every style), fills, plotcandle /
 * plotbar, and the drawing objects (label, line, box, linefill, polyline,
 * table). Overlay scripts go on the candles; the others get a pane under
 * the chart that follows the same visible window.
 */

interface Frame {
  /** First visible candle (index in the full series) */
  start: number;
  /** Visible candles */
  count: number;
  /** x of a visible slot (0 = first visible candle) */
  x: (i: number) => number;
  y: (v: number) => number;
  width: number;
  height: number;
  column: number;
  /** Candle high/low by full-series index (overlay only) */
  bar?: (index: number) => { high: number; low: number } | undefined;
}

/** x of any full-series index, also outside the window (lines, boxes) */
const gx = (f: Frame, index: number) => f.x(index - f.start);

const FONT: Record<string, number> = {
  tiny: 8,
  small: 10,
  normal: 12,
  auto: 11,
  large: 16,
  huge: 22,
};
const fontOf = (size: string | undefined) => FONT[size ?? "normal"] ?? 12;

const DASH: Record<string, string | undefined> = {
  style_dashed: "6 4",
  style_dotted: "2 3",
};

function lastValue(plot: PinePlot): number | null {
  for (let i = plot.values.length - 1; i >= 0; i--) {
    const v = plot.values[i];
    if (v !== null && v !== undefined) {
      return v;
    }
  }
  return null;
}

const visible = (c: string | undefined) => c !== "transparent";

/* --------------------------------- Shapes --------------------------------- */

function shapePath(shape: string | undefined, cx: number, cy: number, r: number) {
  const s = shape ?? "";
  if (s.includes("arrow") && s.includes("down")) {
    return `M${cx - r * 0.4},${cy - r}h${r * 0.8}v${r}h${r * 0.5}L${cx},${cy + r}L${cx - r * 0.9},${cy}h${r * 0.5}Z`;
  }
  if (s.includes("arrow")) {
    return `M${cx - r * 0.4},${cy + r}h${r * 0.8}v${-r}h${r * 0.5}L${cx},${cy - r}L${cx - r * 0.9},${cy}h${r * 0.5}Z`;
  }
  if (s.includes("down")) {
    return `M${cx - r},${cy - r * 0.8}L${cx + r},${cy - r * 0.8}L${cx},${cy + r * 0.9}Z`;
  }
  if (s.includes("up")) {
    return `M${cx - r},${cy + r * 0.8}L${cx + r},${cy + r * 0.8}L${cx},${cy - r * 0.9}Z`;
  }
  if (s.includes("xcross")) {
    return `M${cx - r},${cy - r}L${cx + r},${cy + r}M${cx + r},${cy - r}L${cx - r},${cy + r}`;
  }
  if (s.includes("cross")) {
    return `M${cx - r},${cy}h${r * 2}M${cx},${cy - r}v${r * 2}`;
  }
  if (s.includes("square")) {
    return `M${cx - r},${cy - r}h${r * 2}v${r * 2}h${-r * 2}Z`;
  }
  if (s.includes("diamond")) {
    return `M${cx},${cy - r}L${cx + r},${cy}L${cx},${cy + r}L${cx - r},${cy}Z`;
  }
  if (s.includes("flag")) {
    return `M${cx - r * 0.7},${cy + r}V${cy - r}L${cx + r},${cy - r * 0.5}L${cx - r * 0.7},${cy}`;
  }
  return `M${cx - r},${cy}a${r},${r} 0 1,0 ${r * 2},0a${r},${r} 0 1,0 ${-r * 2},0`;
}
const strokeOnly = (shape: string | undefined) =>
  !!shape && (shape.includes("cross") || shape.includes("flag"));

/** y of a mark at the bar (plotshape / plotchar location) */
function markY(
  f: Frame,
  index: number,
  loc: string,
  value: number,
  gap: number
): number {
  const bar = f.bar?.(index);
  const l = loc.toLowerCase();
  if (l.includes("absolute")) {
    return f.y(value);
  }
  if (l.includes("bottom")) {
    return f.height - gap;
  }
  if (l.includes("top") || !bar) {
    return gap;
  }
  if (l.includes("below")) {
    return f.y(bar.low) + gap;
  }
  return f.y(bar.high) - gap;
}

/* ---------------------------------- Plots --------------------------------- */

function segments(plot: PinePlot, f: Frame, step = false): string {
  let d = "";
  let open = false;
  for (let i = 0; i < f.count; i++) {
    const at = f.start + i;
    const v = plot.values[at];
    if (v === null || v === undefined || !visible(plot.colors[at])) {
      open = false;
      continue;
    }
    const x = f.x(i);
    const y = f.y(v);
    if (!open) {
      d += `M${x.toFixed(1)},${y.toFixed(1)}`;
    } else if (step) {
      d += `H${x.toFixed(1)}V${y.toFixed(1)}`;
    } else {
      d += `L${x.toFixed(1)},${y.toFixed(1)}`;
    }
    open = true;
  }
  return d;
}

function PlotMarks({ plot, f }: { plot: PinePlot; f: Frame }) {
  if (plot.hidden) {
    return null;
  }
  const items: ReactNode[] = [];
  const colorAt = (at: number) => plot.colors[at] ?? plot.color;
  switch (plot.style) {
    case "hline": {
      const v = lastValue(plot);
      if (v === null) {
        return null;
      }
      const y = f.y(v);
      return (
        <line
          stroke={plot.color}
          strokeDasharray="4 4"
          strokeOpacity={0.8}
          strokeWidth={1}
          x1={0}
          x2={f.width}
          y1={y}
          y2={y}
        />
      );
    }
    case "background":
      for (let i = 0; i < f.count; i++) {
        const at = f.start + i;
        const v = plot.values[at];
        const c = colorAt(at);
        if (v !== null && v !== undefined && visible(c)) {
          items.push(
            <rect
              fill={c}
              height={f.height}
              key={i}
              width={f.column + 0.5}
              x={f.x(i) - f.column / 2}
              y={0}
            />
          );
        }
      }
      return <g>{items}</g>;
    case "histogram":
    case "columns": {
      const zero = f.y(0);
      const w = Math.max(1, f.column * (plot.style === "columns" ? 0.7 : 0.35));
      for (let i = 0; i < f.count; i++) {
        const at = f.start + i;
        const v = plot.values[at];
        const c = colorAt(at);
        if (v === null || v === undefined || !visible(c)) {
          continue;
        }
        const y = f.y(v);
        items.push(
          <rect
            fill={c}
            height={Math.max(0.5, Math.abs(zero - y))}
            key={i}
            width={w}
            x={f.x(i) - w / 2}
            y={Math.min(zero, y)}
          />
        );
      }
      return <g>{items}</g>;
    }
    case "circles":
    case "cross": {
      const r = Math.max(1.5, plot.width + 0.5);
      for (let i = 0; i < f.count; i++) {
        const at = f.start + i;
        const v = plot.values[at];
        const c = colorAt(at);
        if (v === null || v === undefined || !visible(c)) {
          continue;
        }
        const d = shapePath(plot.style === "cross" ? "cross" : "circle", f.x(i), f.y(v), r);
        items.push(
          plot.style === "cross" ? (
            <path d={d} key={i} stroke={c} strokeWidth={1.2} />
          ) : (
            <path d={d} fill={c} key={i} />
          )
        );
      }
      return <g>{items}</g>;
    }
    case "area": {
      // Filled to the bottom of the plot, with the line on top
      let d = "";
      let first = -1;
      let lastX = 0;
      const flush = () => {
        if (first >= 0) {
          d += `L${lastX.toFixed(1)},${f.height}L${first.toFixed(1)},${f.height}Z`;
        }
        first = -1;
      };
      for (let i = 0; i < f.count; i++) {
        const at = f.start + i;
        const v = plot.values[at];
        if (v === null || v === undefined || !visible(plot.colors[at])) {
          flush();
          continue;
        }
        const x = f.x(i);
        d += `${first < 0 ? "M" : "L"}${x.toFixed(1)},${f.y(v).toFixed(1)}`;
        if (first < 0) {
          first = x;
        }
        lastX = x;
      }
      flush();
      return (
        <g>
          <path d={d} fill={plot.color} fillOpacity={0.35} />
          <path
            d={segments(plot, f)}
            fill="none"
            stroke={plot.color}
            strokeWidth={plot.width}
          />
        </g>
      );
    }
    case "shape":
    case "char": {
      const size = fontOf(plot.size ?? "small");
      const r = Math.max(3, Math.min(size * 0.5, f.column * 0.45 + 2));
      for (let i = 0; i < f.count; i++) {
        const at = f.start + i;
        const v = plot.values[at];
        const c = colorAt(at);
        if (v === null || v === undefined || !visible(c)) {
          continue;
        }
        let shape = plot.shapes?.[at] ?? plot.shape;
        let loc = plot.locations?.[at] ?? plot.location ?? "AboveBar";
        // plotarrow: the sign of the value picks the direction
        if (shape?.includes("arrow") && plot.style === "shape" && !plot.shapes?.[at]) {
          shape = v < 0 ? "arrow_down" : "arrow_up";
          loc = v < 0 ? "AboveBar" : "BelowBar";
        }
        const cy = markY(f, at, loc, v, r * 2.2);
        if (plot.style === "char") {
          items.push(
            <text
              dominantBaseline="central"
              fill={c}
              fontSize={size}
              key={i}
              textAnchor="middle"
              x={f.x(i)}
              y={cy}
            >
              {plot.chars?.[at] ?? plot.char ?? "★"}
            </text>
          );
          continue;
        }
        const d = shapePath(shape, f.x(i), cy, r);
        items.push(
          strokeOnly(shape) ? (
            <path d={d} fill="none" key={i} stroke={c} strokeWidth={1.5} />
          ) : (
            <path d={d} fill={c} key={i} />
          )
        );
      }
      return <g>{items}</g>;
    }
    default: {
      const step = plot.style === "stepline";
      const varying = plot.colors.some(
        (c, i) =>
          i > 0 && c !== undefined && visible(c) && c !== plot.colors[i - 1]
      );
      if (!varying) {
        return (
          <path
            d={segments(plot, f, step)}
            fill="none"
            stroke={plot.color}
            strokeLinejoin="round"
            strokeWidth={plot.width}
          />
        );
      }
      // Line coloured bar by bar
      for (let i = 1; i < f.count; i++) {
        const at = f.start + i;
        const a = plot.values[at - 1];
        const b = plot.values[at];
        const c = colorAt(at);
        if (
          a === null ||
          b === null ||
          a === undefined ||
          b === undefined ||
          !visible(c)
        ) {
          continue;
        }
        const x0 = f.x(i - 1);
        const x1 = f.x(i);
        items.push(
          <path
            d={
              step
                ? `M${x0},${f.y(a)}H${x1}V${f.y(b)}`
                : `M${x0},${f.y(a)}L${x1},${f.y(b)}`
            }
            fill="none"
            key={i}
            stroke={c}
            strokeLinecap="round"
            strokeWidth={plot.width}
          />
        );
      }
      return <g>{items}</g>;
    }
  }
}

/* ---------------------------------- Fills --------------------------------- */

function FillMarks({
  fill,
  result,
  f,
}: {
  fill: PineFill;
  result: PineResult;
  f: Frame;
}) {
  const find = (name: string) =>
    result.plots.find((p) => p.title === name || p.key === name);
  const p1 = find(fill.plot1);
  const p2 = find(fill.plot2);
  if (!(p1 && p2)) {
    return null;
  }
  // Between two hlines: a band across the whole plot
  if (p1.style === "hline" && p2.style === "hline") {
    const a = lastValue(p1);
    const b = lastValue(p2);
    if (a === null || b === null) {
      return null;
    }
    const y1 = f.y(a);
    const y2 = f.y(b);
    return (
      <rect
        fill={fill.color}
        height={Math.abs(y2 - y1)}
        width={f.width}
        x={0}
        y={Math.min(y1, y2)}
      />
    );
  }
  const quads: ReactNode[] = [];
  for (let i = 1; i < f.count; i++) {
    const at = f.start + i;
    const a0 = p1.values[at - 1];
    const a1 = p1.values[at];
    const b0 = p2.values[at - 1];
    const b1 = p2.values[at];
    const c = fill.colors[at] ?? fill.color;
    if (
      a0 == null ||
      a1 == null ||
      b0 == null ||
      b1 == null ||
      !visible(c)
    ) {
      continue;
    }
    const x0 = f.x(i - 1);
    const x1 = f.x(i);
    quads.push(
      <path
        d={`M${x0},${f.y(a0)}L${x1},${f.y(a1)}L${x1},${f.y(b1)}L${x0},${f.y(b0)}Z`}
        fill={c}
        key={i}
      />
    );
  }
  return <g>{quads}</g>;
}

/* --------------------------- plotcandle / plotbar -------------------------- */

function CandleMarks({ candles, f }: { candles: PineCandles; f: Frame }) {
  const items: ReactNode[] = [];
  const bw = Math.max(1, f.column * 0.7);
  for (let i = 0; i < f.count; i++) {
    const at = f.start + i;
    const v = candles.ohlc[at];
    const custom = candles.colors[at];
    if (!v || !visible(custom)) {
      continue;
    }
    const [o, h, l, c] = v;
    const up = c >= o;
    const color = custom ?? (candles.color || (up ? "#089981" : "#F23645"));
    const x = f.x(i);
    if (candles.bar) {
      items.push(
        <path
          d={`M${x},${f.y(h)}V${f.y(l)}M${x - bw / 2},${f.y(o)}H${x}M${x},${f.y(c)}H${x + bw / 2}`}
          fill="none"
          key={i}
          stroke={color}
          strokeWidth={1}
        />
      );
      continue;
    }
    const top = f.y(Math.max(o, c));
    items.push(
      <g key={i}>
        <line
          stroke={candles.wickColor ?? color}
          x1={x}
          x2={x}
          y1={f.y(h)}
          y2={f.y(l)}
        />
        <rect
          fill={color}
          height={Math.max(1, f.y(Math.min(o, c)) - top)}
          stroke={candles.borderColor ?? color}
          strokeWidth={0.5}
          width={bw}
          x={x - bw / 2}
          y={top}
        />
      </g>
    );
  }
  return <g>{items}</g>;
}

/* -------------------------------- Drawings -------------------------------- */

/** Pixel ends of a line, stretched to the plot edges when extended */
function linePoints(l: PineLine, f: Frame) {
  let x1 = gx(f, l.x1);
  let y1 = f.y(l.y1);
  let x2 = gx(f, l.x2);
  let y2 = f.y(l.y2);
  const far = 20_000;
  const dx = x2 - x1;
  const dy = y2 - y1;
  const len = Math.hypot(dx, dy) || 1;
  const ux = dx / len;
  const uy = dy / len;
  if (l.extend === "r" || l.extend === "both" || l.extend === "right") {
    x2 += ux * far;
    y2 += uy * far;
  }
  if (l.extend === "l" || l.extend === "both" || l.extend === "left") {
    x1 -= ux * far;
    y1 -= uy * far;
  }
  return { x1, y1, x2, y2 };
}

function arrowHead(x: number, y: number, fromX: number, fromY: number, w: number) {
  const a = Math.atan2(y - fromY, x - fromX);
  const s = 6 + w * 2;
  const p1 = `${x - s * Math.cos(a - 0.45)},${y - s * Math.sin(a - 0.45)}`;
  const p2 = `${x - s * Math.cos(a + 0.45)},${y - s * Math.sin(a + 0.45)}`;
  return `M${x},${y}L${p1}L${p2}Z`;
}

function LineMark({ l, f }: { l: PineLine; f: Frame }) {
  const p = linePoints(l, f);
  const arrows = l.style.includes("arrow");
  return (
    <g>
      <line
        stroke={l.color}
        strokeDasharray={DASH[l.style]}
        strokeLinecap="round"
        strokeWidth={l.width}
        x1={p.x1}
        x2={p.x2}
        y1={p.y1}
        y2={p.y2}
      />
      {arrows && (l.style.includes("right") || l.style.includes("both")) ? (
        <path d={arrowHead(p.x2, p.y2, p.x1, p.y1, l.width)} fill={l.color} />
      ) : null}
      {arrows && (l.style.includes("left") || l.style.includes("both")) ? (
        <path d={arrowHead(p.x1, p.y1, p.x2, p.y2, l.width)} fill={l.color} />
      ) : null}
    </g>
  );
}

function TextLines({
  text,
  x,
  y,
  size,
  color,
  anchor,
}: {
  text: string;
  x: number;
  y: number;
  size: number;
  color: string;
  anchor: "start" | "middle" | "end";
}) {
  const rows = text.split("\n");
  const lh = size * 1.25;
  const top = y - ((rows.length - 1) * lh) / 2;
  return (
    <text
      dominantBaseline="central"
      fill={color}
      fontSize={size}
      textAnchor={anchor}
    >
      {rows.map((r, i) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: text rows
        <tspan key={i} x={x} y={top + i * lh}>
          {r}
        </tspan>
      ))}
    </text>
  );
}

const textWidth = (text: string, size: number) =>
  Math.max(...text.split("\n").map((r) => [...r].length), 1) * size * 0.6;

function BoxMark({ b, f }: { b: PineBox; f: Frame }) {
  let x1 = gx(f, Math.min(b.left, b.right));
  let x2 = gx(f, Math.max(b.left, b.right));
  if (b.extend === "r" || b.extend === "both" || b.extend === "right") {
    x2 = Math.max(x2, f.width + 50);
  }
  if (b.extend === "l" || b.extend === "both" || b.extend === "left") {
    x1 = Math.min(x1, -50);
  }
  const y1 = f.y(Math.max(b.top, b.bottom));
  const y2 = f.y(Math.min(b.top, b.bottom));
  const w = Math.max(1, x2 - x1);
  const h = Math.max(1, y2 - y1);
  let text: ReactNode = null;
  if (b.text) {
    const size =
      b.textSize === "auto" ? Math.max(8, Math.min(14, h * 0.5)) : fontOf(b.textSize);
    const pad = 4;
    const tx =
      b.hAlign === "left" ? x1 + pad : b.hAlign === "right" ? x2 - pad : x1 + w / 2;
    const rows = b.text.split("\n").length;
    const half = (rows * size * 1.25) / 2;
    const ty =
      b.vAlign === "top" ? y1 + pad + half : b.vAlign === "bottom" ? y2 - pad - half : y1 + h / 2;
    text = (
      <TextLines
        anchor={b.hAlign === "left" ? "start" : b.hAlign === "right" ? "end" : "middle"}
        color={b.textColor}
        size={size}
        text={b.text}
        x={tx}
        y={ty}
      />
    );
  }
  return (
    <g>
      <rect
        fill={b.bgColor}
        height={h}
        stroke={b.borderWidth > 0 ? b.borderColor : "none"}
        strokeDasharray={DASH[b.borderStyle]}
        strokeWidth={b.borderWidth}
        width={w}
        x={x1}
        y={y1}
      />
      {text}
    </g>
  );
}

function LabelMark({ l, f }: { l: PineLabel; f: Frame }) {
  const size = fontOf(l.size);
  const x = gx(f, l.x);
  const index = Math.round(l.x);
  const bar = f.bar?.(index);
  let y = f.y(l.y);
  if (l.yloc === "abovebar" && bar) {
    y = f.y(bar.high);
  } else if (l.yloc === "belowbar" && bar) {
    y = f.y(bar.low);
  }
  const style = l.style;
  const pad = 4;
  const tw = l.text ? textWidth(l.text, size) : 0;
  const th = l.text ? l.text.split("\n").length * size * 1.25 : 0;
  const anchor =
    l.align === "left" ? "start" : l.align === "right" ? "end" : "middle";

  // Text only
  if (style === "none" || style === "text_outline") {
    return (
      <g>
        {l.tooltip ? <title>{l.tooltip}</title> : null}
        <TextLines anchor="middle" color={l.textColor} size={size} text={l.text} x={x} y={y} />
      </g>
    );
  }

  // Shapes with the text next to them
  if (!style.startsWith("label")) {
    const r = Math.max(4, size * 0.55);
    let shapeY = y;
    if (l.yloc === "abovebar") {
      shapeY = y - r - 3;
    } else if (l.yloc === "belowbar") {
      shapeY = y + r + 3;
    }
    const d = shapePath(style, x, shapeY, r);
    const textY = shapeY + (l.yloc === "belowbar" ? r + th / 2 + 2 : -(r + th / 2 + 2));
    return (
      <g>
        {l.tooltip ? <title>{l.tooltip}</title> : null}
        {strokeOnly(style) ? (
          <path d={d} fill="none" stroke={l.color} strokeWidth={1.5} />
        ) : (
          <path d={d} fill={l.color} />
        )}
        {l.text ? (
          <TextLines anchor="middle" color={l.color} size={size} text={l.text} x={x} y={textY} />
        ) : null}
      </g>
    );
  }

  // Bubble with a pointer to the point
  const w = tw + pad * 3;
  const h = Math.max(th, size) + pad * 2;
  const tip = 6;
  let bx = x - w / 2;
  let by = y - tip - h;
  let pointer = `M${x - 5},${y - tip}L${x + 5},${y - tip}L${x},${y}Z`;
  if (style.includes("up")) {
    by = y + tip;
    pointer = `M${x - 5},${y + tip}L${x + 5},${y + tip}L${x},${y}Z`;
  } else if (style.includes("left")) {
    bx = x + tip;
    by = y - h / 2;
    pointer = `M${x + tip},${y - 5}L${x + tip},${y + 5}L${x},${y}Z`;
  } else if (style.includes("right")) {
    bx = x - tip - w;
    by = y - h / 2;
    pointer = `M${x - tip},${y - 5}L${x - tip},${y + 5}L${x},${y}Z`;
  } else if (style.includes("center")) {
    by = y - h / 2;
    pointer = "";
  }
  const tx = anchor === "start" ? bx + pad * 1.5 : anchor === "end" ? bx + w - pad * 1.5 : bx + w / 2;
  return (
    <g>
      {l.tooltip ? <title>{l.tooltip}</title> : null}
      {pointer ? <path d={pointer} fill={l.color} /> : null}
      <rect fill={l.color} height={h} rx={3} width={w} x={bx} y={by} />
      {l.text ? (
        <TextLines
          anchor={anchor}
          color={l.textColor}
          size={size}
          text={l.text}
          x={tx}
          y={by + h / 2}
        />
      ) : null}
    </g>
  );
}

/** Catmull-Rom → cubic Bézier through the points (curved polylines) */
function curvePath(pts: { x: number; y: number }[], closed: boolean) {
  if (pts.length < 3) {
    return pts.map((p, i) => `${i ? "L" : "M"}${p.x},${p.y}`).join("");
  }
  const at = (i: number) =>
    closed
      ? (pts[(i + pts.length) % pts.length] as { x: number; y: number })
      : (pts[Math.max(0, Math.min(pts.length - 1, i))] as { x: number; y: number });
  let d = `M${at(0).x},${at(0).y}`;
  const n = closed ? pts.length : pts.length - 1;
  for (let i = 0; i < n; i++) {
    const p0 = at(i - 1);
    const p1 = at(i);
    const p2 = at(i + 1);
    const p3 = at(i + 2);
    d += `C${p1.x + (p2.x - p0.x) / 6},${p1.y + (p2.y - p0.y) / 6} ${p2.x - (p3.x - p1.x) / 6},${p2.y - (p3.y - p1.y) / 6} ${p2.x},${p2.y}`;
  }
  return d;
}

function PolylineMark({ p, f }: { p: PinePolyline; f: Frame }) {
  const pts = p.points.map((pt) => ({ x: gx(f, pt.x), y: f.y(pt.y) }));
  if (pts.length < 2) {
    return null;
  }
  const d = p.curved
    ? curvePath(pts, p.closed)
    : `${pts.map((pt, i) => `${i ? "L" : "M"}${pt.x},${pt.y}`).join("")}${p.closed ? "Z" : ""}`;
  return (
    <path
      d={d}
      fill={p.fillColor || "none"}
      stroke={p.lineColor}
      strokeDasharray={DASH[p.style]}
      strokeWidth={p.width}
    />
  );
}

function DrawingMarks({ d, f }: { d: PineDrawings; f: Frame }) {
  return (
    <g>
      {d.linefills.map((lf, i) => {
        const a = linePoints(lf.a, f);
        const b = linePoints(lf.b, f);
        return (
          <path
            d={`M${a.x1},${a.y1}L${a.x2},${a.y2}L${b.x2},${b.y2}L${b.x1},${b.y1}Z`}
            fill={lf.color}
            // biome-ignore lint/suspicious/noArrayIndexKey: drawing order
            key={`lf${i}`}
          />
        );
      })}
      {d.boxes.map((b, i) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: drawing order
        <BoxMark b={b} f={f} key={`b${i}`} />
      ))}
      {d.polylines.map((p, i) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: drawing order
        <PolylineMark f={f} key={`p${i}`} p={p} />
      ))}
      {d.lines.map((l, i) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: drawing order
        <LineMark f={f} key={`l${i}`} l={l} />
      ))}
      {d.labels.map((l, i) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: drawing order
        <LabelMark f={f} key={`t${i}`} l={l} />
      ))}
    </g>
  );
}

/** Everything of one script, in Pine's order: fills, plots, drawings */
function ResultMarks({ result, f, drawings }: { result: PineResult; f: Frame; drawings: PineDrawings }) {
  return (
    <g>
      {result.plots
        .filter((p) => p.style === "background")
        .map((p) => (
          <PlotMarks f={f} key={p.key} plot={p} />
        ))}
      {result.fills.map((fl) => (
        <FillMarks f={f} fill={fl} key={fl.key} result={result} />
      ))}
      {result.candles.map((c) => (
        <CandleMarks candles={c} f={f} key={c.key} />
      ))}
      {result.plots
        .filter((p) => p.style !== "background")
        .map((p) => (
          <PlotMarks f={f} key={p.key} plot={p} />
        ))}
      <DrawingMarks d={drawings} f={f} />
    </g>
  );
}

const EMPTY: PineDrawings = {
  labels: [],
  lines: [],
  boxes: [],
  linefills: [],
  polylines: [],
  tables: [],
};

/** Split drawings: those that go on the candles (force_overlay) vs the pane */
function pick(d: PineDrawings, onCandles: boolean): PineDrawings {
  const keep = <T extends { overlay: boolean }>(xs: T[]) =>
    xs.filter((x) => x.overlay === onCandles);
  return {
    labels: keep(d.labels),
    lines: keep(d.lines),
    boxes: keep(d.boxes),
    linefills: keep(d.linefills),
    polylines: keep(d.polylines),
    tables: keep(d.tables),
  };
}

/* --------------------------------- Overlay -------------------------------- */

/** Overlay scripts (and force_overlay drawings of pane scripts), on the candles. */
export function PineOverlay({ outputs }: { outputs: PineOutput[] }) {
  const { data, fullData, viewStart, xScale, yScale, innerWidth, innerHeight, columnWidth } =
    useChart();
  const clipId = `pine-clip-${useId().replace(/:/g, "")}`;
  const results = outputs.filter((o) => o.result);
  if (results.length === 0) {
    return null;
  }
  const all = (fullData ?? data) as { high: number; low: number }[];
  const f: Frame = {
    start: viewStart ?? 0,
    count: data.length,
    x: (i) => xScale(i) ?? 0,
    y: (v) => yScale(v) ?? 0,
    width: innerWidth,
    height: innerHeight,
    column: columnWidth,
    bar: (i) => all[i],
  };
  return (
    <g className="pointer-events-none" clipPath={`url(#${clipId})`}>
      <defs>
        <clipPath id={clipId}>
          <rect height={innerHeight} width={innerWidth} x={0} y={0} />
        </clipPath>
      </defs>
      {results.map((o) => {
        const r = o.result as PineResult;
        return r.overlay ? (
          <ResultMarks
            drawings={{ ...r.drawings, tables: [] }}
            f={f}
            key={o.script.id}
            result={r}
          />
        ) : (
          <DrawingMarks d={pick(r.drawings, true)} f={f} key={o.script.id} />
        );
      })}
    </g>
  );
}

/** Legend on the chart: one line per overlay script with its latest values. */
export function PineLegend({
  outputs,
  precision,
}: {
  outputs: PineOutput[];
  precision: number;
}) {
  const overlay = outputs.filter((o) => o.result?.overlay || o.error);
  if (overlay.length === 0) {
    return null;
  }
  return (
    <g className="pointer-events-none select-none" fontSize={10}>
      {overlay.map((o, n) => (
        <text key={o.script.id} x={4} y={14 + n * 13}>
          <tspan fill="var(--fg-muted)">{o.result?.title ?? o.script.name} </tspan>
          {o.error ? (
            <tspan fill="var(--down)">erro</tspan>
          ) : (
            o.result?.plots
              .filter((p) => !p.hidden && (p.style === "line" || p.style === "stepline" || p.style === "area"))
              .slice(0, 6)
              .map((p) => {
                const v = lastValue(p);
                return (
                  <tspan fill={p.color} key={p.key}>
                    {v === null ? "—" : v.toFixed(precision)}{" "}
                  </tspan>
                );
              })
          )}
        </text>
      ))}
    </g>
  );
}

/* --------------------------------- Tables --------------------------------- */

const POSITION: Record<string, React.CSSProperties> = {
  top_left: { top: 0, left: 0 },
  top_center: { top: 0, left: "50%", transform: "translateX(-50%)" },
  top_right: { top: 0, right: 0 },
  middle_left: { top: "50%", left: 0, transform: "translateY(-50%)" },
  middle_center: { top: "50%", left: "50%", transform: "translate(-50%,-50%)" },
  middle_right: { top: "50%", right: 0, transform: "translateY(-50%)" },
  bottom_left: { bottom: 0, left: 0 },
  bottom_center: { bottom: 0, left: "50%", transform: "translateX(-50%)" },
  bottom_right: { bottom: 0, right: 0 },
};

function TableMark({ t }: { t: PineTable }) {
  const border =
    t.borderWidth > 0 ? `${t.borderWidth}px solid ${t.borderColor || "#787B86"}` : undefined;
  return (
    <table
      className="absolute m-1 border-collapse font-sans leading-tight"
      style={{
        ...(POSITION[t.position.replace(/^position\./, "")] ?? POSITION.top_right),
        background: t.bgColor || undefined,
        outline:
          t.frameWidth > 0 ? `${t.frameWidth}px solid ${t.frameColor || "#787B86"}` : undefined,
      }}
    >
      <tbody>
        {t.cells.map((row, r) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: table rows
          <tr key={r}>
            {row.map((c, col) =>
              c ? (
                <td
                  colSpan={c.colSpan}
                  // biome-ignore lint/suspicious/noArrayIndexKey: table cells
                  key={col}
                  rowSpan={c.rowSpan}
                  style={{
                    background: c.bgColor || undefined,
                    border,
                    color: c.textColor,
                    fontSize: fontOf(c.size === "auto" ? "small" : c.size),
                    padding: "2px 6px",
                    textAlign: c.hAlign as React.CSSProperties["textAlign"],
                    verticalAlign:
                      c.vAlign === "center" ? "middle" : (c.vAlign as React.CSSProperties["verticalAlign"]),
                    whiteSpace: "pre",
                  }}
                  title={c.tooltip || undefined}
                >
                  {c.text}
                </td>
              ) : null
            )}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/** Tables over a plot area (HTML, like TradingView's screen-fixed tables). */
export function PineTables({
  tables,
  inset,
}: {
  tables: PineTable[];
  inset: { top: number; right: number; bottom: number; left: number };
}) {
  if (tables.length === 0) {
    return null;
  }
  return (
    <div className="pointer-events-none absolute" style={inset}>
      {tables.map((t, i) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: table order
        <TableMark key={i} t={t} />
      ))}
    </div>
  );
}

/** Tables shown on the candle chart: overlay scripts + force_overlay ones. */
export function overlayTables(outputs: PineOutput[]): PineTable[] {
  return outputs.flatMap((o) =>
    o.result
      ? o.result.overlay
        ? o.result.drawings.tables
        : o.result.drawings.tables.filter((t) => t.overlay)
      : []
  );
}

/* ---------------------------------- Panes --------------------------------- */

export interface ChartView {
  start: number;
  count: number;
}

/** A non-overlay script in its own pane under the candles. */
export function PinePane({
  output,
  view,
  width,
  height,
  left,
  right,
}: {
  output: PineOutput;
  view: ChartView | null;
  width: number;
  height: number;
  left: number;
  right: number;
}) {
  const inner = Math.max(0, width - left - right);
  const top = 16;
  const bottom = 4;
  const plotH = Math.max(10, height - top - bottom);
  const result = output.result;
  const drawings = useMemo(
    () => (result ? pick(result.drawings, false) : EMPTY),
    [result]
  );

  const frame = useMemo(() => {
    if (!(view && result) || view.count === 0) {
      return null;
    }
    let lo = Number.POSITIVE_INFINITY;
    let hi = Number.NEGATIVE_INFINITY;
    const take = (v: number | null | undefined) => {
      if (v !== null && v !== undefined && Number.isFinite(v)) {
        lo = Math.min(lo, v);
        hi = Math.max(hi, v);
      }
    };
    const end = view.start + view.count;
    const inView = (x: number) => x >= view.start - 1 && x <= end;
    for (const p of result.plots) {
      if (p.hidden || p.style === "background" || p.style === "shape" || p.style === "char") {
        continue;
      }
      if (p.style === "hline") {
        take(lastValue(p));
        continue;
      }
      for (let i = view.start; i < end; i++) {
        take(p.values[i]);
      }
      if (p.style === "histogram" || p.style === "columns" || p.style === "area") {
        take(0);
      }
    }
    for (const c of result.candles) {
      for (let i = view.start; i < end; i++) {
        const v = c.ohlc[i];
        if (v) {
          take(v[1]);
          take(v[2]);
        }
      }
    }
    for (const l of drawings.labels) {
      if (inView(l.x)) {
        take(l.y);
      }
    }
    for (const b of drawings.boxes) {
      if (inView(b.left) || inView(b.right)) {
        take(b.top);
        take(b.bottom);
      }
    }
    for (const l of drawings.lines) {
      if (inView(l.x1)) {
        take(l.y1);
      }
      if (inView(l.x2)) {
        take(l.y2);
      }
    }
    if (!Number.isFinite(lo)) {
      lo = 0;
      hi = 1;
    }
    const pad = (hi - lo || 1) * 0.08;
    lo -= pad;
    hi += pad;
    const column = inner / view.count;
    const padX = column / 2;
    const step = view.count > 1 ? (inner - padX * 2) / (view.count - 1) : 0;
    const f: Frame = {
      start: view.start,
      count: view.count,
      x: (i) => padX + i * step,
      y: (v) => plotH - ((v - lo) / (hi - lo)) * plotH,
      width: inner,
      height: plotH,
      column,
    };
    return { f, lo, hi };
  }, [view, result, drawings, inner, plotH]);

  const clipId = `pane-clip-${useId().replace(/:/g, "")}`;
  const digits = frame && Math.abs(frame.hi) < 10 ? 4 : 2;
  const plots = result?.plots ?? [];

  return (
    <div className="relative border-t" style={{ height, width }}>
      <svg className="block" height={height} width={width}>
        <text className="select-none" fontSize={10} x={left + 4} y={11}>
          <tspan fill="var(--fg-muted)">
            {result?.title ?? output.script.name}{" "}
          </tspan>
          {output.error ? (
            <tspan fill="var(--down)">erro: {output.error.message.slice(0, 80)}</tspan>
          ) : (
            plots
              .filter(
                (p) =>
                  !p.hidden &&
                  p.style !== "hline" &&
                  p.style !== "background" &&
                  p.style !== "shape" &&
                  p.style !== "char"
              )
              .slice(0, 6)
              .map((p) => {
                const v = lastValue(p);
                return (
                  <tspan fill={p.color} key={p.key}>
                    {v === null ? "—" : v.toFixed(digits)}{" "}
                  </tspan>
                );
              })
          )}
        </text>
        {frame && result ? (
          <>
            <defs>
              <clipPath id={clipId}>
                <rect height={plotH} width={inner} x={0} y={0} />
              </clipPath>
            </defs>
            <g clipPath={`url(#${clipId})`} transform={`translate(${left},${top})`}>
              <ResultMarks drawings={drawings} f={frame.f} result={result} />
            </g>
            <g className="select-none" fill="var(--fg-muted)" fontSize={10}>
              <text x={left + inner + 6} y={top + 8}>
                {frame.hi.toFixed(digits)}
              </text>
              <text x={left + inner + 6} y={top + plotH}>
                {frame.lo.toFixed(digits)}
              </text>
            </g>
          </>
        ) : null}
      </svg>
      <PineTables
        inset={{ top, right, bottom, left }}
        tables={drawings.tables}
      />
    </div>
  );
}
