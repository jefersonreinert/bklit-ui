"use client";

import { useEffect, useState } from "react";
import { loadImage, printDocument } from "@/lib/pos/print-page";
import { storageUrl } from "@/lib/pos/storage-url";
import type { Facts } from "./facts";
import {
  type FlyerLook,
  flyerSvg,
  H,
  type Measure,
  roughMeasure,
  SCRIPT,
  SERIF,
  W,
} from "./template";

/**
 * Flyers in the browser: the fonts (kept inside the page, because an SVG
 * turned into a picture cannot load them), the print window and the PDF.
 */

export type Paper = "A4" | "A5";
const MM: Record<Paper, [number, number]> = { A4: [210, 297], A5: [148, 210] };

const FONT_CSS =
  "https://fonts.googleapis.com/css2?family=Great+Vibes&family=Libre+Baskerville:wght@400;700&display=block";

const dataUrl = (blob: Blob) =>
  new Promise<string>((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result));
    r.onerror = () => reject(new Error("file"));
    r.readAsDataURL(blob);
  });

async function fetchData(url: string) {
  const res = await fetch(url);
  if (!res.ok) {
    throw new Error("file");
  }
  return await dataUrl(await res.blob());
}

/** The two families with their files inside; "" when there is no network. */
async function buildFonts() {
  const css = await (await fetch(FONT_CSS)).text();
  // Other alphabets come as blocks named in a comment: keep only Latin
  const blocks = [...css.matchAll(/(?:\/\*\s*([\w-]+)\s*\*\/\s*)?(@font-face\s*\{[^}]*\})/g)]
    .filter((m) => !m[1] || m[1].startsWith("latin"))
    .map((m) => m[2] as string);
  const out = await Promise.all(
    blocks.map(async (b) => {
      const url = b.match(/url\(([^)]+)\)/)?.[1];
      return url ? b.replace(url, await fetchData(url)) : "";
    })
  );
  const style = document.createElement("style");
  style.textContent = out.join("\n");
  document.head.append(style);
  await Promise.all([
    document.fonts.load("40px 'Great Vibes'"),
    document.fonts.load("40px 'Libre Baskerville'", "aġ"),
    document.fonts.load("700 40px 'Libre Baskerville'", "aġ"),
  ]);
  return out.join("\n");
}

let fonts: Promise<string> | null = null;
function loadFlyerFonts() {
  fonts ??= buildFonts().catch(() => {
    // Try again next time; until then the device's own fonts are used
    fonts = null;
    return "";
  });
  return fonts;
}

let pen: CanvasRenderingContext2D | null = null;
const measure: Measure = (text, px, font, bold) => {
  pen ??= document.createElement("canvas").getContext("2d");
  if (!pen) {
    return roughMeasure(text, px, font, bold);
  }
  pen.font = `${bold ? "700 " : ""}100px ${font === "script" ? SCRIPT : SERIF}`;
  return (pen.measureText(text).width * px) / 100;
};

/** True when the flyer's fonts are in the page (or could not be loaded). */
export function useFlyerFonts() {
  const [ready, setReady] = useState(false);
  useEffect(() => {
    let on = true;
    loadFlyerFonts().then(() => on && setReady(true));
    return () => {
      on = false;
    };
  }, []);
  return ready;
}

export const drawFlyer = (facts: Facts, look: FlyerLook) =>
  flyerSvg(facts, look, measure);

export interface FlyerRow {
  facts: Record<string, string>;
  status: "draft" | "approved";
  crest: "grapes" | "bar" | "image" | "none";
  art: "vineyard" | "photo" | "image" | "none";
  tone: "cream" | "white";
  crestUrl: string | null;
  artUrl: string | null;
  photoUrl: string | null;
  design?: "sheet" | "page";
  pageUrl?: string | null;
}

/** The look of a saved flyer; a missing picture falls back to a drawing. */
export function lookOf(f: FlyerRow, barLogo: string | undefined): FlyerLook {
  const crestHref = f.crest === "bar" ? barLogo : f.crestUrl;
  const artHref = f.art === "photo" ? f.photoUrl : f.artUrl;
  const pick = (kind: string, href: string | null | undefined) =>
    href && (kind === "image" || kind === "bar" || kind === "photo");
  let crest: FlyerLook["crest"] = "grapes";
  if (f.crest === "none") {
    crest = "none";
  } else if (pick(f.crest, crestHref)) {
    crest = "image";
  }
  let art: FlyerLook["art"] = "vineyard";
  if (f.art === "none") {
    art = "none";
  } else if (pick(f.art, artHref)) {
    art = "image";
  }
  return {
    crest,
    art,
    tone: f.tone,
    draft: f.status !== "approved",
    crestHref: crestHref ? storageUrl(crestHref) : null,
    artHref: artHref ? storageUrl(artHref) : null,
    pageHref:
      f.design === "page" && f.pageUrl ? storageUrl(f.pageUrl) : null,
  };
}

/** Print window of the system, on A4 or A5 paper without margins. */
export async function printFlyer(facts: Facts, look: FlyerLook, paper: Paper) {
  const css = await loadFlyerFonts();
  const [w, h] = MM[paper];
  printDocument(
    `<!DOCTYPE html><html><head><meta charset="utf-8"><title>Flyer</title><style>${css}
@page{size:${w}mm ${h}mm;margin:0}html,body{margin:0;padding:0}svg{display:block;width:${w}mm;height:${h - 0.5}mm;-webkit-print-color-adjust:exact;print-color-adjust:exact}</style></head><body>${drawFlyer(facts, look).svg}</body></html>`
  );
}

/** The page as pixels. */
async function paint(facts: Facts, look: FlyerLook, width: number) {
  const css = await loadFlyerFonts();
  const c = document.createElement("canvas");
  c.width = Math.round(width);
  c.height = Math.round((width * H) / W);
  const ctx = c.getContext("2d");
  if (!ctx) {
    throw new Error("canvas");
  }
  // Pictures are drawn apart: Safari may skip images nested in an SVG
  const { svg, pictures } = drawFlyer(facts, { ...look, noImages: true });
  const page = await loadImage(
    `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg.replace(">", `><style>${css}</style>`))}`
  );
  // Safari needs a moment to decode the fonts inside the picture
  await new Promise((r) => setTimeout(r, 200));
  const u = c.width / W;
  const v = c.height / H;
  const sheet = () => ctx.drawImage(page, 0, 0, c.width, c.height);
  const under = pictures.some((p) => p.cover);
  if (!under) {
    sheet();
  }
  for (const p of pictures) {
    const img = await loadImage(await fetchData(p.href));
    const fit = p.cover ? Math.max : Math.min;
    const k = fit(p.w / img.width, p.h / img.height);
    const iw = img.width * k;
    const ih = img.height * k;
    ctx.drawImage(img, (p.x + (p.w - iw) / 2) * u, (p.y + (p.h - ih) / 2) * v, iw * u, ih * v);
  }
  if (under) {
    sheet();
  }
  return c;
}

/** Our drawing of the sheet, the layout the AI follows. */
export async function flyerLayout(facts: Facts, look: FlyerLook) {
  const { ean: _, ...words } = facts;
  const c = await paint(words, { ...look, draft: false, pageHref: null }, 1024);
  return c.toDataURL("image/jpeg", 0.85);
}

/** The same page as a PDF at 300 dpi. */
export async function flyerPdf(facts: Facts, look: FlyerLook, paper: Paper) {
  const [w, h] = MM[paper];
  const [{ jsPDF }, c] = await Promise.all([
    import("jspdf"),
    paint(facts, look, (w / 25.4) * 300),
  ]);
  const pdf = new jsPDF({ unit: "mm", format: [w, h], compress: true });
  pdf.addImage(c.toDataURL("image/jpeg", 0.93), "JPEG", 0, 0, w, h);
  return pdf.output("blob");
}

export const flyerFile = (name: string) =>
  `flyer-${name.normalize("NFD").replace(/[^\w]+/g, "-").replace(/^-|-$/g, "").toLowerCase() || "vinho"}.pdf`;
