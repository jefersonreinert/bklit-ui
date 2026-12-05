/**
 * Turns a PineTS run (ctx.plots) into what the chart draws: series aligned
 * to the chart's candles plus the script's drawings (label, line, box,
 * table, linefill, polyline). Bar positions become indexes of the chart's
 * candle list, so the chart can place everything with its own scales.
 */

export type PinePlotStyle =
  | "line"
  | "stepline"
  | "area"
  | "circles"
  | "cross"
  | "histogram"
  | "columns"
  | "hline"
  | "background"
  | "shape"
  | "char";

export interface PinePlot {
  key: string;
  title: string;
  style: PinePlotStyle;
  color: string;
  width: number;
  /** One per candle (same order as the candles); null = no value */
  values: (number | null)[];
  /** Per-candle colour; "transparent" when the script gave na */
  colors: (string | undefined)[];
  /** Per-candle shape / location / char (plotshape, plotchar, plotarrow) */
  shapes?: (string | undefined)[];
  locations?: (string | undefined)[];
  chars?: (string | undefined)[];
  shape?: string;
  location?: string;
  char?: string;
  size?: string;
  /** Hidden from the chart (display=display.none) but kept for fills */
  hidden?: boolean;
}

/** fill() between two plots or two hlines */
export interface PineFill {
  key: string;
  plot1: string;
  plot2: string;
  color: string;
  colors: (string | undefined)[];
}

/** plotcandle / plotbar */
export interface PineCandles {
  key: string;
  title: string;
  bar: boolean;
  color: string;
  wickColor?: string;
  borderColor?: string;
  ohlc: ([number, number, number, number] | null)[];
  colors: (string | undefined)[];
}

export interface PineLabel {
  x: number;
  y: number;
  /** "price" | "abovebar" | "belowbar" */
  yloc: string;
  text: string;
  color: string;
  textColor: string;
  style: string;
  size: string;
  align: string;
  tooltip: string;
  overlay: boolean;
}

export interface PineLine {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  extend: string;
  color: string;
  style: string;
  width: number;
  overlay: boolean;
}

export interface PineBox {
  left: number;
  top: number;
  right: number;
  bottom: number;
  extend: string;
  borderColor: string;
  borderStyle: string;
  borderWidth: number;
  bgColor: string;
  text: string;
  textColor: string;
  textSize: string;
  hAlign: string;
  vAlign: string;
  overlay: boolean;
}

export interface PineLinefill {
  a: PineLine;
  b: PineLine;
  color: string;
  overlay: boolean;
}

export interface PinePolyline {
  points: { x: number; y: number }[];
  curved: boolean;
  closed: boolean;
  lineColor: string;
  fillColor: string;
  style: string;
  width: number;
  overlay: boolean;
}

export interface PineTableCell {
  text: string;
  textColor: string;
  bgColor: string;
  size: string;
  hAlign: string;
  vAlign: string;
  tooltip: string;
  colSpan: number;
  rowSpan: number;
}

export interface PineTable {
  position: string;
  bgColor: string;
  frameColor: string;
  frameWidth: number;
  borderColor: string;
  borderWidth: number;
  /** rows × columns; null = empty or covered by a merge */
  cells: (PineTableCell | null)[][];
  overlay: boolean;
}

export interface PineDrawings {
  labels: PineLabel[];
  lines: PineLine[];
  boxes: PineBox[];
  linefills: PineLinefill[];
  polylines: PinePolyline[];
  tables: PineTable[];
}

export interface PineResult {
  title: string;
  overlay: boolean;
  plots: PinePlot[];
  fills: PineFill[];
  candles: PineCandles[];
  /** barcolor(): candle colour per chart candle (undefined = untouched) */
  barColors: (string | undefined)[] | null;
  drawings: PineDrawings;
}

/** Pine's default blue (used when a drawing has no colour). */
export const PINE_BLUE = "#2962FF";

type Raw = Record<string, unknown>;

/**
 * Text of a value. PineTS colours are objects that turn into "#RRGGBB"
 * through toJSON / toString, so they are read like strings.
 */
function text(v: unknown): string | null {
  if (typeof v === "string") {
    return v;
  }
  if (v && typeof v === "object") {
    const j = (v as { toJSON?: () => unknown }).toJSON?.();
    if (typeof j === "string") {
      return j;
    }
    const t = String(v);
    return t === "[object Object]" ? null : t;
  }
  return null;
}

/** Pine's na: NaN (or a missing value) */
const isNa = (v: unknown) =>
  v === null || v === undefined || (typeof v === "number" && Number.isNaN(v));

const str = (v: unknown, fallback = ""): string => {
  const t = text(v);
  return t && t !== "" ? t : fallback;
};
/** A drawing colour: na → transparent, unset ("") → Pine's default */
const col = (v: unknown, fallback: string): string =>
  typeof v === "number" && Number.isNaN(v) ? "transparent" : str(v, fallback);

const num = (v: unknown, fallback = 0): number =>
  typeof v === "number" && Number.isFinite(v) ? v : fallback;

function styleOf(
  raw: Raw
): PinePlotStyle | "fill" | "barcolor" | "candle" | "bar" | null {
  const s = String(raw.style ?? "line").replace(/^style_/, "");
  switch (s) {
    case "hline":
    case "background":
    case "fill":
    case "barcolor":
    case "candle":
    case "bar":
    case "char":
    case "area":
    case "circles":
    case "cross":
    case "columns":
    case "histogram":
    case "stepline":
      return s;
    case "areabr":
      return "area";
    case "stepline_diamond":
      return "stepline";
    case "shape":
    case "arrow":
      return "shape";
    case "line":
    case "linebr":
      return "line";
    default:
      return null;
  }
}

function toNumber(v: unknown): number | null {
  if (typeof v === "number") {
    return Number.isFinite(v) ? v : null;
  }
  if (typeof v === "boolean") {
    return v ? 1 : null;
  }
  return null;
}

/**
 * Bar index / time → chart index. `bi` positions count from the first
 * bar given to the script (`from` in the chart's list); `bt` are times.
 */
export function positionMapper(times: number[], from: number) {
  return (x: number, xloc: unknown): number => {
    if (xloc === "bt") {
      if (times.length === 0) {
        return 0;
      }
      let lo = 0;
      let hi = times.length - 1;
      if (x <= (times[0] ?? 0)) {
        const step = (times[1] ?? 0) - (times[0] ?? 0) || 60_000;
        return (x - (times[0] ?? 0)) / step;
      }
      const last = times[hi] ?? 0;
      if (x >= last) {
        const step = last - (times[hi - 1] ?? last - 60_000) || 60_000;
        return hi + (x - last) / step;
      }
      while (hi - lo > 1) {
        const mid = (lo + hi) >> 1;
        if ((times[mid] ?? 0) <= x) {
          lo = mid;
        } else {
          hi = mid;
        }
      }
      const a = times[lo] ?? 0;
      const b = times[hi] ?? a;
      return lo + (b > a ? (x - a) / (b - a) : 0);
    }
    return from + x;
  };
}

/** Latest snapshot of a drawing collection (`__labels__` etc.) */
function latest(plots: Record<string, Raw>, key: string): Raw[] {
  const data = plots[key]?.data as { value: unknown }[] | undefined;
  const value = data?.at(-1)?.value;
  return Array.isArray(value)
    ? (value as Raw[]).filter((d) => d && !d._deleted)
    : [];
}

function toLine(l: Raw, at: ReturnType<typeof positionMapper>): PineLine {
  return {
    x1: at(num(l.x1), l.xloc),
    y1: num(l.y1),
    x2: at(num(l.x2), l.xloc),
    y2: num(l.y2),
    extend: str(l.extend, "none"),
    color: col(l.color, PINE_BLUE),
    style: str(l.style, "style_solid"),
    width: num(l.width, 1),
    overlay: l.force_overlay === true,
  };
}

function drawingsOf(
  plots: Record<string, Raw>,
  at: ReturnType<typeof positionMapper>
): PineDrawings {
  const labels = latest(plots, "__labels__").map((l) => ({
    x: at(num(l.x), l.xloc),
    y: num(l.y),
    yloc: l.yloc === "ab" ? "abovebar" : l.yloc === "bl" ? "belowbar" : "price",
    text: str(l.text),
    color: col(l.color, PINE_BLUE),
    textColor: col(l.textcolor, "#FFFFFF"),
    style: str(l.style, "style_label_down").replace(/^style_/, ""),
    size: str(l.size, "normal"),
    align: str(l.textalign, "center"),
    tooltip: str(l.tooltip),
    overlay: l.force_overlay === true,
  }));
  const lines = latest(plots, "__lines__").map((l) => toLine(l, at));
  const boxes = latest(plots, "__boxes__").map((b) => ({
    left: at(num(b.left), b.xloc),
    top: num(b.top),
    right: at(num(b.right), b.xloc),
    bottom: num(b.bottom),
    extend: str(b.extend, "none"),
    borderColor: col(b.border_color, PINE_BLUE),
    borderStyle: str(b.border_style, "style_solid"),
    borderWidth: num(b.border_width, 1),
    bgColor: col(b.bgcolor, `${PINE_BLUE}33`),
    text: str(b.text),
    textColor: col(b.text_color, "#000000"),
    textSize: str(b.text_size, "auto"),
    hAlign: str(b.text_halign, "center"),
    vAlign: str(b.text_valign, "center"),
    overlay: b.force_overlay === true,
  }));
  const linefills = latest(plots, "__linefills__")
    .filter((f) => f.line1 && f.line2)
    .map((f) => ({
      a: toLine(f.line1 as Raw, at),
      b: toLine(f.line2 as Raw, at),
      color: col(f.color, `${PINE_BLUE}33`),
      overlay: f.force_overlay === true,
    }));
  const polylines = latest(plots, "__polylines__").map((p) => ({
    points: ((p.points ?? []) as Raw[]).map((pt) => ({
      x: p.xloc === "bt" ? at(num(pt.time), "bt") : at(num(pt.index), "bi"),
      y: num(pt.price),
    })),
    curved: p.curved === true,
    closed: p.closed === true,
    lineColor: col(p.line_color, PINE_BLUE),
    fillColor: col(p.fill_color, ""),
    style: str(p.line_style, "style_solid"),
    width: num(p.line_width, 1),
    overlay: p.force_overlay === true,
  }));
  const tables = latest(plots, "__tables__").map((t) => {
    const rows = ((t.cells ?? []) as (Raw | null)[][]).map((row) =>
      row.map((c): PineTableCell | null =>
        c && !c._merged
          ? {
              text: str(c.text),
              textColor: col(c.text_color, "#000000"),
              bgColor: col(c.bgcolor, ""),
              size: str(c.text_size, "normal"),
              hAlign: str(c.text_halign, "center"),
              vAlign: str(c.text_valign, "center"),
              tooltip: str(c.tooltip),
              colSpan: 1,
              rowSpan: 1,
            }
          : null
      )
    );
    for (const m of (t.merges ?? []) as Raw[]) {
      const cell = rows[num(m.startRow)]?.[num(m.startCol)];
      if (cell) {
        cell.colSpan = num(m.endCol) - num(m.startCol) + 1;
        cell.rowSpan = num(m.endRow) - num(m.startRow) + 1;
      }
    }
    return {
      position: str(t.position, "top_right"),
      bgColor: col(t.bgcolor, ""),
      frameColor: col(t.frame_color, ""),
      frameWidth: num(t.frame_width),
      borderColor: col(t.border_color, ""),
      borderWidth: num(t.border_width),
      cells: rows,
      overlay: t.force_overlay === true,
    };
  });
  return { labels, lines, boxes, linefills, polylines, tables };
}

/**
 * @param plots ctx.plots of the run
 * @param meta ctx.indicator
 * @param times open time of each chart candle
 * @param from chart index of the first bar given to the script
 */
export function toPineResult(
  plots: Record<string, Raw>,
  meta: Raw,
  times: number[],
  from: number
): PineResult {
  const size = times.length;
  const index = new Map<number, number>();
  for (let i = from; i < size; i++) {
    index.set(times[i] ?? 0, i);
  }
  const at = positionMapper(times, from);
  const out: PineResult = {
    title: String(meta.shorttitle || meta.title || "Indicador"),
    overlay: meta.overlay !== false,
    plots: [],
    fills: [],
    candles: [],
    barColors: null,
    drawings: drawingsOf(plots, at),
  };

  for (const [key, plot] of Object.entries(plots)) {
    if (key.startsWith("__")) {
      continue;
    }
    const options = (plot.options ?? {}) as Raw;
    const style = styleOf(options);
    if (!style) {
      continue;
    }
    const data = (plot.data ?? []) as {
      time: number;
      value: unknown;
      options?: Raw;
    }[];
    const offset = num(options.offset);
    const slot = (time: number) => {
      const i = index.get(time);
      if (i === undefined) {
        return undefined;
      }
      const j = i + offset;
      return j >= 0 && j < size ? j : undefined;
    };
    // A series colour that is na on a bar hides that bar: the plot has no
    // fixed colour and only some bars carry one
    const naHides =
      isNa(options.color) && data.some((p) => !!text(p.options?.color));
    const colorOf = (p: { options?: Raw }) => {
      const c = p.options?.color;
      const t = text(c);
      if (t) {
        return t;
      }
      return naHides || (c !== undefined && isNa(c))
        ? "transparent"
        : undefined;
    };

    if (style === "fill") {
      const colors: (string | undefined)[] = new Array(size).fill(undefined);
      for (const p of data) {
        const j = slot(p.time);
        if (j !== undefined) {
          colors[j] = colorOf(p);
        }
      }
      out.fills.push({
        key,
        plot1: String(options.plot1 ?? ""),
        plot2: String(options.plot2 ?? ""),
        color: str(options.color, `${PINE_BLUE}33`),
        colors,
      });
      continue;
    }
    if (style === "barcolor") {
      out.barColors ??= new Array(size).fill(undefined);
      for (const p of data) {
        const j = slot(p.time);
        const c = text(p.options?.color);
        if (j !== undefined && p.value && c) {
          out.barColors[j] = c;
        }
      }
      continue;
    }
    if (style === "candle" || style === "bar") {
      const ohlc: PineCandles["ohlc"] = new Array(size).fill(null);
      const colors: (string | undefined)[] = new Array(size).fill(undefined);
      for (const p of data) {
        const j = slot(p.time);
        const v = p.value;
        if (
          j !== undefined &&
          Array.isArray(v) &&
          v.length >= 4 &&
          v.every((x) => typeof x === "number" && Number.isFinite(x))
        ) {
          ohlc[j] = v.slice(0, 4) as [number, number, number, number];
          colors[j] = colorOf(p);
        }
      }
      out.candles.push({
        key,
        title: String(plot.title ?? key),
        bar: style === "bar",
        color: str(options.color, ""),
        wickColor: str(options.wickcolor) || undefined,
        borderColor: str(options.bordercolor) || undefined,
        ohlc,
        colors,
      });
      continue;
    }

    const values: (number | null)[] = new Array(size).fill(null);
    const colors: (string | undefined)[] = new Array(size).fill(undefined);
    const marks = style === "shape" || style === "char";
    const shapes = marks ? new Array<string | undefined>(size) : undefined;
    const locations = marks ? new Array<string | undefined>(size) : undefined;
    const chars =
      style === "char" ? new Array<string | undefined>(size) : undefined;
    for (const p of data) {
      const j = slot(p.time);
      if (j === undefined) {
        continue;
      }
      values[j] = toNumber(p.value);
      colors[j] = colorOf(p);
      if (shapes && locations) {
        shapes[j] = text(p.options?.shape) ?? undefined;
        locations[j] = text(p.options?.location) ?? undefined;
      }
      if (chars) {
        chars[j] = text(p.options?.char) ?? undefined;
      }
    }
    out.plots.push({
      key,
      title: String(plot.title ?? key),
      style,
      color: str(options.color, PINE_BLUE),
      width: num(options.linewidth, 1) || 1,
      values,
      colors,
      shapes,
      locations,
      chars,
      shape: text(options.shape) ?? undefined,
      location: text(options.location) ?? undefined,
      char: text(options.char) ?? undefined,
      size: text(options.size) ?? undefined,
      hidden: options.display === "none",
    });
  }
  return out;
}
