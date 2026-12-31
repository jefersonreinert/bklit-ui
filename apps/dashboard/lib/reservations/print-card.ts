import type { MirrorBooking } from "./tableo-mirror";

/**
 * Reservation cards to print: one page per reservation, with the bar's logo
 * and a modern golden frame, at any paper size. Each card is drawn as SVG
 * (10 units per mm), so it stays sharp and the same drawing serves the
 * preview, the printer and the PDF. The card is for the guests' table, so
 * its texts are in English like the bar's other printed material.
 */

export interface PaperSize {
  /** Millimetres. */
  w: number;
  h: number;
}

/** A paper to choose: one card per page, or a grid of cards on a sheet. */
export interface Paper extends PaperSize {
  id: string;
  label: string;
  cols?: number;
  rows?: number;
}

export const PAPER_SIZES: Paper[] = [
  { id: "a4x2", label: "A4 deitada · 2 reservas", w: 297, h: 210, cols: 2 },
  { id: "a4x1", label: "A4 deitada · 1 reserva", w: 297, h: 210 },
  {
    id: "a4x4",
    label: "A4 deitada · 4 reservas",
    w: 297,
    h: 210,
    cols: 2,
    rows: 2,
  },
  { id: "a6", label: "A6 · 105 × 148 mm", w: 105, h: 148 },
  { id: "a7", label: "A7 · 74 × 105 mm", w: 74, h: 105 },
  { id: "a5", label: "A5 · 148 × 210 mm", w: 148, h: 210 },
  { id: "10x15", label: "Foto · 100 × 150 mm", w: 100, h: 150 },
  { id: "80x100", label: "Bobina 80 mm · 80 × 100 mm", w: 80, h: 100 },
  { id: "58x80", label: "Bobina 58 mm · 58 × 80 mm", w: 58, h: 80 },
  { id: "80x50", label: "Etiqueta · 80 × 50 mm", w: 80, h: 50 },
];

export const MIN_MM = 40;
export const MAX_MM = 420;

/** A typed size kept inside what the card can be drawn at. */
export const clampMm = (n: number) =>
  Number.isFinite(n) ? Math.min(MAX_MM, Math.max(MIN_MM, Math.round(n))) : 100;

/** Cards on one page of this paper. */
export const perPage = (p: Pick<Paper, "cols" | "rows">) =>
  (p.cols ?? 1) * (p.rows ?? 1);

/** Size of each card on this paper. */
export const cardSize = (p: Omit<Paper, "id" | "label">): PaperSize => ({
  w: p.w / (p.cols ?? 1),
  h: p.h / (p.rows ?? 1),
});

/** Office printers leave about 5 mm around an A4 sheet blank. */
const A4_EDGE = 6;
export const edgeOf = (p: PaperSize) =>
  Math.min(p.w, p.h) >= 200 ? A4_EDGE : 0;

/** "gold" for colour printers; "black" for thermal ones (no colour ink). */
export type CardInk = "gold" | "black";

export interface CardOptions {
  size: PaperSize;
  ink: CardInk;
  /** Least distance from the paper's edge to the frame, in mm. */
  edge?: number;
  showGuests: boolean;
  showTable: boolean;
  showDate: boolean;
  showNote: boolean;
  /** Bar name, used when there is no logo. */
  venue: string;
  logo: string | null;
  /** Leave the logo out (drawn on the canvas itself when making the PDF). */
  noLogo?: boolean;
}

export type CardBooking = Pick<
  MirrorBooking,
  "guest" | "time" | "covers" | "tables" | "day" | "comment"
>;

interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

const SERIF = "Georgia, 'Times New Roman', serif";
const SANS = "'Segoe UI', 'Helvetica Neue', Helvetica, Arial, sans-serif";

const esc = (s: string) =>
  s
    // biome-ignore lint/suspicious/noControlCharactersInRegex: not valid in SVG
    .replace(/[\u0000-\u001f]/g, " ")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");

let ctx: CanvasRenderingContext2D | null | undefined;

/** Text width at font size 1 (measured in a browser, estimated elsewhere). */
function widthOf(text: string, family: string, weight: number) {
  if (ctx === undefined) {
    ctx =
      typeof document === "undefined"
        ? null
        : document.createElement("canvas").getContext("2d");
  }
  if (ctx) {
    ctx.font = `${weight} 100px ${family}`;
    return ctx.measureText(text).width / 100;
  }
  return text.length * 0.6;
}

/** Splits into at most `lines` lines that fit `max` at font size `size`. */
export function wrap(
  text: string,
  max: number,
  size: number,
  lines: number,
  family = SANS,
  weight = 400
) {
  const fits = (s: string) => widthOf(s, family, weight) * size <= max;
  const out: string[] = [];
  let line = "";
  for (const word of text.trim().split(/\s+/)) {
    const next = line ? `${line} ${word}` : word;
    if (fits(next) || !line) {
      line = next;
    } else {
      out.push(line);
      line = word;
    }
  }
  if (line) {
    out.push(line);
  }
  const kept = out.slice(0, lines);
  return kept.map((l, i) => {
    const cut = i === lines - 1 && out.length > lines;
    if (!cut && fits(l)) {
      return l;
    }
    let s = l;
    while (s && !fits(`${s}…`)) {
      s = s.slice(0, -1);
    }
    return `${s.trimEnd()}…`;
  });
}

function text(
  s: string,
  o: {
    x: number;
    y: number;
    size: number;
    max: number;
    fill: string;
    family?: string;
    weight?: number;
    /** Letter spacing, in em. */
    spacing?: number;
    italic?: boolean;
  }
) {
  const family = o.family ?? SANS;
  const weight = o.weight ?? 400;
  const sp = o.spacing ?? 0;
  const unit = widthOf(s, family, weight) + sp * s.length;
  const size = Math.min(o.size, o.max / Math.max(unit, 0.01));
  // The last letter's spacing would push the text off centre
  const x = o.x + (sp * size) / 2;
  return `<text x="${x.toFixed(1)}" y="${o.y.toFixed(1)}" text-anchor="middle" font-family="${family}" font-size="${size.toFixed(1)}" font-weight="${weight}"${sp ? ` letter-spacing="${(sp * size).toFixed(1)}"` : ""}${o.italic ? ' font-style="italic"' : ""} fill="${o.fill}">${esc(s)}</text>`;
}

/** Golden double frame with stepped (art deco) corners. */
function frame(W: number, H: number, stroke: string, edge = 0) {
  const s = Math.min(W, H);
  // Label printers cannot print the last 2 mm of the paper
  const a = Math.max(25, edge * 10, s * 0.035);
  const b = a + s * 0.022;
  const step = s * 0.05;
  const line = (i: number, c: number) =>
    `M${i + c} ${i}H${W - i - c}V${i + c}H${W - i}V${H - i - c}H${W - i - c}V${H - i}H${i + c}V${H - i - c}H${i}V${i + c}H${i + c}Z`;
  const thick = Math.max(5, s * 0.009);
  const thin = Math.max(2, s * 0.003);
  const d = s * 0.011;
  const dot = (x: number, y: number) =>
    `<path d="M${x} ${y - d}L${x + d} ${y}L${x} ${y + d}L${x - d} ${y}Z" fill="${stroke}"/>`;
  const c = a + step * 0.42;
  return {
    inset: b + s * 0.035,
    svg: `<path d="${line(a, step)}" fill="none" stroke="${stroke}" stroke-width="${thick}" stroke-linejoin="round"/><path d="${line(b, step)}" fill="none" stroke="${stroke}" stroke-width="${thin}"/>${dot(c, c)}${dot(W - c, c)}${dot(c, H - c)}${dot(W - c, H - c)}`,
  };
}

const guests = (n: number) => `${n} ${n === 1 ? "guest" : "guests"}`;

const dateText = (day: string) =>
  new Date(`${day}T12:00:00Z`).toLocaleDateString("en-GB", {
    timeZone: "UTC",
    weekday: "long",
    day: "numeric",
    month: "long",
  });

const NUMBERED = /^table\s*/i;

/** "Table 07" + "Table 08" → "Table 07 + 08". */
export function tableText(tables: string[]) {
  if (!tables.length) {
    return "";
  }
  return `Table ${tables.map((t) => t.replace(NUMBERED, "")).join(" + ")}`;
}

/** Where the logo and the texts go: side by side on wide paper. */
function layout({ size, edge }: Pick<CardOptions, "size" | "edge">) {
  const W = size.w * 10;
  const H = size.h * 10;
  const { inset } = frame(W, H, "", edge);
  const inner = { x: inset, y: inset, w: W - inset * 2, h: H - inset * 2 };
  if (W > H * 1.2) {
    const w = Math.min(inner.w * 0.4, inner.h);
    const logo: Box = { x: inner.x, y: inner.y, w, h: inner.h };
    const gap = inner.w * 0.03;
    const body: Box = {
      x: inner.x + w + gap,
      y: inner.y,
      w: inner.w - w - gap,
      h: inner.h,
    };
    return { W, H, logo, body };
  }
  const h = Math.min(inner.h * 0.38, inner.w * 0.85);
  const logo: Box = { x: inner.x, y: inner.y, w: inner.w, h };
  const body: Box = {
    x: inner.x,
    y: inner.y + h,
    w: inner.w,
    h: inner.h - h,
  };
  return { W, H, logo, body };
}

export const logoBox = (o: Pick<CardOptions, "size" | "edge">): Box => layout(o).logo;

/** One reservation as an SVG page of the chosen paper size. */
export function cardSvg(b: CardBooking, o: CardOptions) {
  const { W, H, logo, body } = layout(o);
  const gold = o.ink === "gold";
  const stroke = gold ? "url(#gold)" : "#000000";
  const accent = gold ? "#9a7328" : "#000000";
  const main = gold ? "#2b1a1d" : "#000000";
  const soft = gold ? "#6d5a4c" : "#000000";
  const cx = body.x + body.w / 2;
  const note = o.showNote ? b.comment.trim() : "";
  const details = [
    o.showGuests ? guests(b.covers) : "",
    o.showTable ? tableText(b.tables) : "",
  ]
    .filter(Boolean)
    .join("  ·  ");

  // Rows share the height left by the logo, in proportion to their weight
  type Row = { h: number; draw: (y: number, h: number) => string };
  const rows: Row[] = [
    {
      h: 1,
      draw: (y, h) =>
        text("RESERVED", {
          x: cx,
          y: y + h * 0.72,
          size: h * 0.5,
          max: body.w * 0.9,
          fill: accent,
          weight: 600,
          spacing: 0.34,
        }),
    },
    {
      h: 0.5,
      draw: (y, h) => {
        const m = y + h / 2;
        const l = body.w * 0.26;
        const d = Math.min(h * 0.2, body.w * 0.02);
        const g = d * 2.4;
        // Thin rectangles: a gradient stroke vanishes on a flat line
        const t = Math.max(2.5, W * 0.003);
        return `<rect x="${cx - g - l}" y="${m - t / 2}" width="${l}" height="${t}" fill="${accent}"/><rect x="${cx + g}" y="${m - t / 2}" width="${l}" height="${t}" fill="${accent}"/><path d="M${cx} ${m - d}L${cx + d} ${m}L${cx} ${m + d}L${cx - d} ${m}Z" fill="${accent}"/>`;
      },
    },
    {
      h: 1.9,
      draw: (y, h) => {
        const name = b.guest.trim() || "Guest";
        const size = h * 0.56;
        const max = body.w * 0.94;
        const one = widthOf(name, SERIF, 700) * size <= max * 1.35;
        // Long names: a smaller font until both lines hold the whole name
        let small = h * 0.42;
        let lines = one ? [name] : wrap(name, max, small, 2, SERIF, 700);
        while (lines.at(-1)?.endsWith("…") && small > h * 0.2) {
          small *= 0.94;
          lines = wrap(name, max, small, 2, SERIF, 700);
        }
        return lines
          .map((l, i) =>
            text(l, {
              x: cx,
              y:
                lines.length === 1
                  ? y + h * 0.68
                  : y + h * (0.42 + i * 0.46),
              size: lines.length === 1 ? size : small,
              max,
              fill: main,
              family: SERIF,
              weight: 700,
            })
          )
          .join("");
      },
    },
    {
      h: 1.7,
      draw: (y, h) =>
        text(b.time, {
          x: cx,
          y: y + h * 0.74,
          size: h * 0.78,
          max: body.w * 0.8,
          fill: accent,
          family: SERIF,
          weight: 400,
        }),
    },
  ];
  if (details) {
    rows.push({
      h: 1.05,
      draw: (y, h) =>
        text(details, {
          x: cx,
          y: y + h * 0.68,
          size: h * 0.56,
          max: body.w * 0.92,
          fill: main,
          weight: 600,
        }),
    });
  }
  if (note) {
    rows.push({
      h: 1.3,
      draw: (y, h) =>
        wrap(note, body.w * 0.86, h * 0.29, 2)
          .map((l, i) =>
            text(l, {
              x: cx,
              y: y + h * (0.36 + i * 0.4),
              size: h * 0.29,
              max: body.w * 0.9,
              fill: soft,
              italic: true,
            })
          )
          .join(""),
    });
  }
  if (o.showDate) {
    rows.push({
      h: 0.8,
      draw: (y, h) =>
        text(dateText(b.day), {
          x: cx,
          y: y + h * 0.66,
          size: h * 0.48,
          max: body.w * 0.8,
          fill: soft,
          spacing: 0.04,
        }),
    });
  }
  const total = rows.reduce((a, r) => a + r.h, 0);
  // Tall, narrow paper: rows stop growing and the block is centred
  const unit = Math.min(body.h / total, body.w * 0.19);
  let y = body.y + (body.h - unit * total) / 2;
  let drawn = "";
  for (const r of rows) {
    drawn += r.draw(y, r.h * unit);
    y += r.h * unit;
  }

  const lx = logo.x + logo.w / 2;
  const ly = logo.y + logo.h / 2;
  let mark = "";
  if (!o.logo) {
    mark = text(o.venue.toUpperCase(), {
      x: lx,
      y: ly + logo.h * 0.06,
      size: logo.h * 0.24,
      max: logo.w * 0.86,
      fill: main,
      family: SERIF,
      spacing: 0.12,
    });
  } else if (!o.noLogo) {
    mark = `<image href="${o.logo}" x="${logo.x}" y="${logo.y}" width="${logo.w}" height="${logo.h}" preserveAspectRatio="xMidYMid meet"/>`;
  }
  // userSpaceOnUse: one sheen across the whole card
  const defs = gold
    ? `<defs><linearGradient id="gold" gradientUnits="userSpaceOnUse" x1="0" y1="0" x2="${W}" y2="${H}"><stop offset="0" stop-color="#8f6a1f"/><stop offset=".22" stop-color="#e3c36b"/><stop offset=".45" stop-color="#b0862c"/><stop offset=".68" stop-color="#ecd28a"/><stop offset="1" stop-color="#8f6a1f"/></linearGradient></defs>`
    : "";
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">${defs}<rect width="${W}" height="${H}" fill="#ffffff"/>${frame(W, H, stroke, o.edge).svg}${mark}${drawn}</svg>`;
}

export const svgUrl = (svg: string) =>
  `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;

/** The list in groups of what fits on each page. */
export function pagesOf<T>(list: T[], each: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < list.length; i += each) {
    out.push(list.slice(i, i + each));
  }
  return out;
}

/** Printable document: the reservations on pages of the chosen paper. */
export function printHtml(
  list: CardBooking[],
  o: CardOptions,
  paper: Omit<Paper, "id" | "label">
) {
  const { w, h } = paper;
  const pages = pagesOf(list, perPage(paper))
    .map(
      (page) =>
        `<section>${page.map((b) => `<div>${cardSvg(b, o)}</div>`).join("")}</section>`
    )
    .join("");
  // Slightly under the page height: rounding would add a blank page
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Reservations</title><style>@page{size:${w}mm ${h}mm;margin:0}html,body{margin:0;padding:0;background:#fff}*{-webkit-print-color-adjust:exact;print-color-adjust:exact}section{display:grid;grid-template:repeat(${paper.rows ?? 1},minmax(0,1fr))/repeat(${paper.cols ?? 1},minmax(0,1fr));width:${w}mm;height:${h - 0.2}mm;overflow:hidden;break-after:page;break-inside:avoid}section:last-child{break-after:auto}svg{display:block;width:100%;height:100%}</style></head><body>${pages}</body></html>`;
}
