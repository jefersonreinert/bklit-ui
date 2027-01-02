import { eanBars } from "./ean";
import type { FactKey, Facts } from "./facts";

/**
 * The flyer page as SVG (A4 portrait, 10 units per mm; A5 is the same page
 * printed smaller). Everything is drawn here, so small print and the
 * barcode are exact. Empty facts are left out and the rest spreads to fill
 * the page; long texts make the type smaller until all of it fits.
 */

export const W = 2100;
export const H = 2970;
export const SCRIPT = "'Great Vibes', 'Snell Roundhand', 'Segoe Script', cursive";
export const SERIF = "'Libre Baskerville', Baskerville, Georgia, 'Times New Roman', serif";

export interface FlyerLook {
  crest: "grapes" | "image" | "none";
  art: "vineyard" | "image" | "none";
  tone: "cream" | "white";
  /** Crosses the page while nobody approved it. */
  draft: boolean;
  crestHref?: string | null;
  artHref?: string | null;
  /** Leaves pictures out of the SVG (drawn apart when making a PDF). */
  noImages?: boolean;
  /** Whole page drawn by the AI: only the barcode is ours. */
  pageHref?: string | null;
}

export interface Picture {
  href: string;
  x: number;
  y: number;
  w: number;
  h: number;
  /** Fills its box and lies under the drawing (the AI's page). */
  cover?: boolean;
}

/** Width of a text in page units. */
export type Measure = (text: string, px: number, font: "script" | "serif", bold: boolean) => number;

/** Rough widths, for the server and tests (the browser measures for real). */
export const roughMeasure: Measure = (t, px, font, bold) =>
  t.length * px * (font === "script" ? 0.42 : bold ? 0.64 : 0.58);

const esc = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

const INK = "#2a2421";
const BRONZE = "#8a5a36";
const WINE = "#8a2f2f";
const CX = W / 2;
const LEFT = 235;
const RIGHT = W - LEFT;

/** Line icons in a 24 × 24 box. */
const ICONS = {
  barrel: "M7 3h10c2 5 2 13 0 18H7C5 16 5 8 7 3zM5.8 8h12.4M5.8 16h12.4M10 3c-.8 6-.8 12 0 18M14 3c.8 6 .8 12 0 18",
  grapes: "M12 7V3c2-1 4-1 5 0-1 2-3 2-5 2M8 9.500a1.900 1.900 0 1 0 .01 0M12 9.500a1.900 1.900 0 1 0 .01 0M16 9.500a1.900 1.900 0 1 0 .01 0M10 13a1.900 1.900 0 1 0 .01 0M14 13a1.900 1.900 0 1 0 .01 0M12 16.500a1.900 1.900 0 1 0 .01 0",
  pin: "M12 21.500c-4-5-6.500-8.300-6.500-11.800a6.500 6.500 0 0 1 13 0c0 3.500-2.500 6.800-6.500 11.800zM12 7.500a2.300 2.300 0 1 0 .01 0",
  glass: "M7.500 3h9c.8 5-.5 9.500-4.500 9.500S6.700 8 7.500 3zM12 12.500V20M8.500 20.500h7M7.300 7.500h9.400",
  fork: "M7 3v5.500M5 3v4c0 3 4 3 4 0V3M7 9v12M16.500 21V3c-2.500 1.500-3.500 5-3 10h3",
  calendar: "M4 6h16v14.500H4zM4 10.500h16M8 3.500V7M16 3.500V7M8 14h.01M12 14h.01M16 14h.01M8 17.300h.01M12 17.300h.01M16 17.300h.01",
  percent: "M18 5.500l-12 13M7.500 5a2.300 2.300 0 1 0 .01 0M16.500 14.400a2.300 2.300 0 1 0 .01 0",
  bottle: "M10 2.500h4v5.500c2 1.200 2.800 2.500 2.800 4.500v9H7.200v-9c0-2 .8-3.300 2.800-4.500zM10 5h4M7.200 13.500h9.600M7.200 18h9.600",
  globe: "M12 3a9 9 0 1 0 .01 0M3 12h18M12 3c-5 5-5 13 0 18M12 3c5 5 5 13 0 18M4.500 7.500h15M4.500 16.500h15",
  leaf: "M5 19c-2-9 4-14.500 15-14.500 0 11-5.500 16.500-14 14M3.500 21.500C7 15 11 11.500 15.500 9",
} as const;
type IconName = keyof typeof ICONS;

const icon = (name: IconName, cx: number, cy: number, size: number) =>
  `<path d="${ICONS[name]}" transform="translate(${cx - size / 2} ${cy - size / 2}) scale(${size / 24})" fill="none" stroke="${BRONZE}" stroke-width="1.400" stroke-linecap="round" stroke-linejoin="round"/>`;

interface TextStyle {
  px: number;
  bold?: boolean;
  font?: "script" | "serif";
  fill?: string;
  spacing?: number;
  anchor?: "start" | "middle";
}

const text = (s: string, x: number, y: number, o: TextStyle) =>
  `<text x="${x}" y="${y}" font-family="${o.font === "script" ? SCRIPT : SERIF}" font-size="${o.px}"${o.bold ? ' font-weight="700"' : ""} fill="${o.fill ?? INK}"${o.spacing ? ` letter-spacing="${o.spacing}"` : ""} text-anchor="${o.anchor ?? "middle"}">${esc(s)}</text>`;

const dots = (x1: number, x2: number, y: number) =>
  `<line x1="${x1}" y1="${y}" x2="${x2}" y2="${y}" stroke="${BRONZE}" stroke-width="4" stroke-linecap="round" stroke-dasharray="0.100 12"/>`;

/** Breaks a text into lines no wider than `max`; words too long are cut. */
export function wrap(s: string, max: number, width: (t: string) => number) {
  const lines: string[] = [];
  let line = "";
  for (const word of s.split(/\s+/).filter(Boolean)) {
    let w = word;
    const next = line ? `${line} ${w}` : w;
    if (width(next) <= max) {
      line = next;
      continue;
    }
    if (line) {
      lines.push(line);
    }
    while (width(w) > max && w.length > 1) {
      let n = w.length - 1;
      while (n > 1 && width(w.slice(0, n)) > max) {
        n--;
      }
      lines.push(w.slice(0, n));
      w = w.slice(n);
    }
    line = w;
  }
  if (line) {
    lines.push(line);
  }
  return lines;
}

/** A bunch of grapes with two leaves, in a 200 × 200 box. */
function grapes(x: number, y: number, size: number) {
  const balls = [
    [64, 88], [100, 88], [136, 88],
    [82, 118], [118, 118],
    [100, 148],
  ]
    .map(([cx, cy]) => `<circle cx="${cx}" cy="${cy}" r="17"/><path d="M${(cx as number) - 8} ${(cy as number) - 5}a10 10 0 0 1 7-6" stroke-width="3"/>`)
    .join("");
  return `<g transform="translate(${x} ${y}) scale(${size / 200})" fill="none" stroke="${BRONZE}" stroke-width="5" stroke-linecap="round" stroke-linejoin="round">${balls}<path d="M100 68V28c0-8 6-14 14-14"/><path d="M98 56C80 62 52 56 40 30c26-8 50 0 58 26zM98 56C84 48 66 40 52 36"/><path d="M103 50c8-20 30-30 58-22-8 24-34 34-58 22zM103 50c14-4 30-12 44-18"/><path d="M28 104c-10 40 20 74 60 80M172 104c10 40-20 74-60 80" stroke-width="3"/></g>`;
}

/** Hills with rows of vines and a low sun, in a 1000 × 420 box. */
function vineyard(x: number, y: number, w: number, h: number) {
  const s = Math.min(w / 1000, h / 420);
  const rows: string[] = [];
  // Rows fan out from a point behind the near hill
  for (let i = -7; i <= 7; i++) {
    const x1 = 500 + i * 24;
    const x2 = 500 + i * 96;
    rows.push(`<path d="M${x1} ${232 + i * i * 0.5}L${x2} 400"/>`);
    for (let k = 1; k <= 5; k++) {
      const t = (k / 5) ** 1.5;
      const px = x1 + (x2 - x1) * t;
      const py = 232 + i * i * 0.5 + (168 - i * i * 0.5) * t;
      const r = 4 + 12 * t;
      if (px > 30 && px < 970) {
        rows.push(`<path d="M${px - r} ${py}c0-${r * 1.4} ${r * 2}-${r * 1.4} ${r * 2} 0" stroke-width="3"/>`);
      }
    }
  }
  const rays = [-60, -36, -12, 12, 36, 60]
    .map((a) => {
      const r = ((a - 90) * Math.PI) / 180;
      const p = (d: number) => `${(690 + Math.cos(r) * d).toFixed(1)} ${(128 + Math.sin(r) * d).toFixed(1)}`;
      return `<path d="M${p(62)}L${p(82)}"/>`;
    })
    .join("");
  return `<g transform="translate(${x + (w - 1000 * s) / 2} ${y + (h - 420 * s) / 2}) scale(${s})" fill="none" stroke="${BRONZE}" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"><path d="M642 142a48 48 0 1 1 96-6"/>${rays}<path d="M20 190c120-70 210-60 320-10 100-70 260-80 380-20 90-30 180-20 260 20"/><path d="M20 262c200-50 380-44 480-32 160-16 320-4 480 36"/><path d="M196 152v-34h44v32M190 120l28-22 28 22M228 150v-16h-12v16" stroke-width="3.500"/><path d="M286 160c-9-20-9-44 0-62 9 18 9 42 0 62zM308 168c-7-16-7-34 0-50 7 16 7 34 0 50z" stroke-width="3"/>${rows.join("")}</g>`;
}

function barcode(code: string, x: number, y: number, w: number, h: number) {
  const b = eanBars(code);
  if (!b) {
    return "";
  }
  const u = w / b.bars.length;
  const bars = [...b.bars.matchAll(/1+/g)]
    .map((m) => `<rect x="${(x + m.index * u).toFixed(2)}" y="${y}" width="${(m[0].length * u).toFixed(2)}" height="${h - 38}"/>`)
    .join("");
  // White behind and around it: readers need the quiet zone
  return `<rect x="${x - u * 11}" y="${y - 12}" width="${w + u * 18}" height="${h + 20}" fill="#fff"/><g fill="#000">${bars}</g>${text(b.digits, x + w / 2, y + h - 4, { px: 32, fill: "#000", spacing: 4 })}`;
}

interface Block {
  h: number;
  /** Space above it. */
  gap: number;
  draw: (y: number) => string;
}

const COLUMN_L: [FactKey, string, IconName][] = [
  ["aging", "Aging", "barrel"],
  ["grape", "Grape variety", "grapes"],
  ["origin", "Origin", "pin"],
  ["tasting", "Tasting notes", "glass"],
  ["pairing", "Food pairing", "fork"],
];
const COLUMN_R: [FactKey, string, IconName][] = [
  ["vintage", "Vintage", "calendar"],
  ["alcohol", "Alcohol", "percent"],
  ["size", "Bottle size", "bottle"],
  ["country", "Country", "globe"],
  ["appellation", "Appellation", "leaf"],
];
const STRIP: [FactKey, string, IconName][] = [
  ["grape", "Grape variety", "grapes"],
  ["origin", "Origin", "pin"],
  ["style", "Style", "glass"],
  ["size", "Bottle size", "bottle"],
  ["alcohol", "Alcohol", "percent"],
];

const draftMark = `<text x="${CX}" y="${H / 2}" transform="rotate(-38 ${CX} ${H / 2})" text-anchor="middle" font-family="Arial, sans-serif" font-size="460" font-weight="700" letter-spacing="40" fill="${WINE}" fill-opacity="0.13">DRAFT</text>`;

/** The AI's page with the real barcode in the corner it left empty. */
function pageSvg(facts: Facts, look: FlyerLook, href: string) {
  const page: Picture = { href, x: 0, y: 0, w: W, h: H, cover: true };
  const image = look.noImages
    ? ""
    : `<image href="${esc(href)}" x="0" y="0" width="${W}" height="${H}" preserveAspectRatio="xMidYMid slice"/>`;
  const code = facts.ean ? barcode(facts.ean, 1545, 2640, 340, 176) : "";
  return {
    svg: `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">${image}${code}${look.draft ? draftMark : ""}</svg>`,
    pictures: [page],
    scale: 1,
    overflow: false,
  };
}

export function flyerSvg(facts: Facts, look: FlyerLook, measure: Measure = roughMeasure) {
  if (look.pageHref) {
    return pageSvg(facts, look, look.pageHref);
  }
  const pictures: Picture[] = [];
  const picture = (href: string, x: number, y: number, w: number, h: number) => {
    pictures.push({ href, x, y, w, h });
    return look.noImages
      ? ""
      : `<image href="${esc(href)}" x="${x}" y="${y}" width="${w}" height="${h}" preserveAspectRatio="xMidYMid meet"/>`;
  };
  const widthOf = (o: TextStyle) => (t: string) =>
    measure(t, o.px, o.font ?? "serif", Boolean(o.bold)) + (o.spacing ?? 0) * t.length;

  const centred = (s: string | undefined, o: TextStyle, gap: number, max = 1560): Block[] => {
    if (!s) {
      return [];
    }
    const lines = wrap(s, max, widthOf(o));
    const lh = o.px * 1.42;
    return [{ gap, h: lines.length * lh, draw: (y) => lines.map((l, i) => text(l, CX, y + lh * i + o.px, o)).join("") }];
  };

  /** The name as big as it fits: one line, or two for a long one. */
  const title = (k: number): Block => {
    const name = facts.name ?? "";
    const w = widthOf({ px: 100, font: "script" })(name) / 100;
    let px = Math.min(330 * k, 1560 / Math.max(w, 0.1));
    let lines = [name];
    if (px < 190 * k && name.includes(" ")) {
      px = 210 * k;
      do {
        px -= 6;
        lines = wrap(name, 1560, widthOf({ px, font: "script" }));
      } while (px > 90 && lines.length > 2);
    }
    const lh = px * 1.02;
    return {
      gap: 10 * k,
      h: lines.length * lh + px * 0.22,
      draw: (y) => lines.map((l, i) => text(l, CX, y + lh * i + px * 0.86, { px, font: "script" })).join(""),
    };
  };

  const column = (rows: [FactKey, string, IconName][], x: number, w: number, k: number) => {
    const r = 46 * k;
    const label: TextStyle = { px: 27 * k, fill: BRONZE, spacing: 3.5 * k, anchor: "start" };
    const value: TextStyle = { px: 27 * k, bold: true, anchor: "start" };
    const tx = x + r * 2 + 40 * k;
    return rows
      .filter(([key]) => facts[key])
      .map(([key, name, ic], i, all): Block => {
        const lines = wrap(facts[key] ?? "", x + w - tx, widthOf(value));
        const lh = value.px * 1.36;
        const h = Math.max(r * 2 + 16 * k, 42 * k + lines.length * lh + 18 * k);
        return {
          gap: 0,
          h: h + 14 * k,
          draw: (y) =>
            `<circle cx="${x + r}" cy="${y + h / 2}" r="${r}" fill="none" stroke="${BRONZE}" stroke-width="2.500"/>${icon(ic, x + r, y + h / 2, r * 1.25)}${text(`${name.toUpperCase()}:`, tx, y + 32 * k, label)}${lines
              .map((l, n) => text(l, tx, y + 42 * k + lh * (n + 1) - 8 * k, value))
              .join("")}${i < all.length - 1 ? dots(tx, x + w, y + h + 7 * k) : ""}`,
        };
      });
  };

  const columns = (k: number): Block[] => {
    const l = column(COLUMN_L, LEFT + 20, 760, k);
    const r = column(COLUMN_R, CX + 70, 760, k);
    const hl = l.reduce((s, b) => s + b.h, 0);
    const hr = r.reduce((s, b) => s + b.h, 0);
    const h = Math.max(hl, hr);
    if (!h) {
      return [];
    }
    // The shorter column spreads to the height of the other one
    const draw = (list: Block[], used: number, y: number) => {
      const extra = list.length > 1 ? Math.min((h - used) / (list.length - 1), 60 * k) : 0;
      let at = y;
      return list
        .map((b) => {
          const s = b.draw(at);
          at += b.h + extra;
          return s;
        })
        .join("");
    };
    return [{
      gap: 40 * k,
      h,
      draw: (y) =>
        `${draw(l, hl, y)}${draw(r, hr, y)}${l.length && r.length ? `<line x1="${CX + 20}" y1="${y}" x2="${CX + 20}" y2="${y + h}" stroke="${BRONZE}" stroke-width="2.500"/>` : ""}`,
    }];
  };

  const edition = (k: number): Block[] => {
    const t: TextStyle = { px: 32 * k, fill: BRONZE, spacing: 8 * k };
    const head = (facts.editionTitle ?? "").toUpperCase();
    const half = widthOf(t)(head) / 2 + 40;
    const line = (y: number, side: number) =>
      `<line x1="${CX + side * half}" y1="${y}" x2="${CX + side * (half + 140)}" y2="${y}" stroke="${BRONZE}" stroke-width="2.500"/>`;
    return [
      ...(head
        ? [{ gap: 36 * k, h: 46 * k, draw: (y: number) => `${text(head, CX, y + 32 * k, t)}${line(y + 21 * k, -1)}${line(y + 21 * k, 1)}` }]
        : []),
      ...centred(facts.editionText, { px: 29 * k, bold: true }, head ? 4 * k : 30 * k, 1250),
    ];
  };

  const strip = (k: number): Block[] => {
    const cells = STRIP.map(([key, name, ic]) => ({ name, ic, v: facts[key] ?? "" })).filter((c) => c.v);
    if (cells.length < 2) {
      return [];
    }
    const cw = (RIGHT - LEFT) / cells.length;
    const label: TextStyle = { px: 21 * k, fill: BRONZE, spacing: 1.5 * k, anchor: "start" };
    const value: TextStyle = { px: 23 * k, bold: true, anchor: "start" };
    const made = cells.map((c) => ({ ...c, lines: wrap(c.v, cw - 112 * k - 24, widthOf(value)) }));
    const h = 78 * k + Math.max(...made.map((c) => c.lines.length)) * 31 * k;
    const rule = (y: number) => `<line x1="${LEFT - 60}" y1="${y}" x2="${RIGHT + 60}" y2="${y}" stroke="${BRONZE}" stroke-width="2.500"/>`;
    return [{
      gap: 34 * k,
      h,
      draw: (y) =>
        `${rule(y)}${rule(y + h)}${made
          .map((c, i) => {
            const x = LEFT + cw * i;
            return `${i ? `<line x1="${x - 8}" y1="${y + 26 * k}" x2="${x - 8}" y2="${y + h - 26 * k}" stroke="${BRONZE}" stroke-width="2.500"/>` : ""}${icon(c.ic, x + 56 * k, y + h / 2, 66 * k)}${text(c.name.toUpperCase(), x + 112 * k, y + 44 * k, label)}${c.lines
              .map((l, n) => text(l, x + 112 * k, y + (78 + 31 * n) * k, value))
              .join("")}`;
          })
          .join("")}`,
    }];
  };

  const bottom = (k: number): Block[] => {
    const code = facts.ean && eanBars(facts.ean) ? facts.ean : "";
    const t: TextStyle = { px: 27 * k, spacing: 4 * k };
    const made = facts.producedBy ? `Produced and bottled by ${facts.producedBy}`.toUpperCase() : "";
    // Beside the barcode when there is one, else in the middle
    const mid = code ? (LEFT + RIGHT - 400) / 2 : CX;
    const lines = made ? wrap(made, code ? 1180 : 1500, widthOf(t)) : [];
    if (!(code || lines.length)) {
      return [];
    }
    const h = Math.max(lines.length * 42 * k, code ? 176 : 0);
    return [{
      gap: 40 * k,
      h,
      draw: (y) =>
        `${lines.map((l, i) => text(l, mid, y + (h - lines.length * 42 * k) / 2 + 42 * k * i + 30 * k, t)).join("")}${code ? barcode(code, RIGHT - 350, y, 380, 176) : ""}`,
    }];
  };

  const build = (k: number) => {
    const head: Block[] = [];
    if (look.crest === "image" && look.crestHref) {
      const href = look.crestHref;
      head.push({ gap: 0, h: 270 * k, draw: (y) => picture(href, CX - 300 * k, y, 600 * k, 270 * k) });
    } else if (look.crest !== "none") {
      head.push({ gap: 0, h: 250 * k, draw: (y) => grapes(CX - 125 * k, y, 250 * k) });
    }
    head.push(
      title(k),
      ...centred((facts.region || facts.country)?.toUpperCase(), { px: 56 * k, spacing: 18 * k }, 0),
      ...centred(facts.appellation?.toUpperCase(), { px: 29 * k, bold: true, spacing: 5 * k }, 12 * k),
      ...centred(facts.quality?.toUpperCase(), { px: 38 * k, spacing: 10 * k, fill: WINE }, 12 * k),
      ...centred(facts.vintage, { px: 54 * k, spacing: 7 * k }, 10 * k),
      ...centred(facts.estate?.toUpperCase(), { px: 31 * k, spacing: 7 * k }, 4 * k)
    );
    const paragraphs = (facts.text ?? "").split(/\n+/).map((p) => p.trim()).filter(Boolean);
    const tail: Block[] = [
      ...(paragraphs.length
        ? [{ gap: 20 * k, h: 10, draw: (y: number) => dots(LEFT + 270, RIGHT - 270, y) }]
        : []),
      ...paragraphs.flatMap((p, i) => centred(p, { px: 31 * k, bold: true }, (i ? 12 : 26) * k, 1160)),
      ...columns(k),
      ...edition(k),
      ...strip(k),
      ...bottom(k),
    ];
    const size = (l: Block[]) => l.reduce((s, b) => s + b.gap + b.h, 0);
    return { head, tail, used: size(head) + size(tail) };
  };

  const TOP = 190;
  const room = H - TOP - 170;
  const drawn = look.art === "vineyard" || (look.art === "image" && Boolean(look.artHref));
  const need = drawn ? 300 : 0;
  let k = 1.12;
  let page = build(k);
  while (page.used + need > room && k > 0.4) {
    k -= 0.03;
    page = build(k);
  }
  const free = Math.max(0, room - page.used);
  const artH = drawn ? Math.min(free, look.art === "image" ? 900 : 560) : 0;
  // What is still free opens the space between the blocks
  const gaps = page.head.length + page.tail.length + 1;
  const air = Math.min((free - artH) / gaps, 70);
  let y = TOP + Math.max(0, (free - artH - air * gaps) / 2);
  const flow = (list: Block[]) =>
    list
      .map((b) => {
        y += b.gap;
        const s = b.draw(y);
        y += b.h + air;
        return s;
      })
      .join("\n");
  const head = flow(page.head);
  let art = "";
  if (artH > 120) {
    const pad = 24;
    art =
      look.art === "image" && look.artHref
        ? picture(look.artHref, LEFT + 180, y + pad, RIGHT - LEFT - 360, artH - pad * 2)
        : vineyard(LEFT + 180, y + pad, RIGHT - LEFT - 360, artH - pad * 2);
  }
  y += artH + air;
  const tail = flow(page.tail);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}"><rect width="${W}" height="${H}" fill="${look.tone === "cream" ? "#f7f1e4" : "#fff"}"/><rect x="110" y="110" width="${W - 220}" height="${H - 220}" fill="none" stroke="${BRONZE}" stroke-width="3"/>
${head}
${art}
${tail}
${look.draft ? draftMark : ""}</svg>`;
  return { svg, pictures, scale: k, overflow: page.used > room };
}
