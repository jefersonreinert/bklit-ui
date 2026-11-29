"use client";

import { useEffect, useMemo, useState } from "react";
import { encode } from "uqr";
import { Button } from "@/components/ui/button";
import { Icon } from "@/lib/icons";
import { cn } from "@/lib/utils";

/**
 * Sommelier IA → a nice QR code and a print-ready table card (A6) with the
 * bar's logo: download in print resolution, print / save as PDF, share
 * (phone share sheet with the image and link) or download just the QR.
 * Everything is drawn here as SVG, so it stays sharp at any size.
 */

type Style = "light" | "night";

const STYLES: Record<
  Style,
  {
    label: string;
    bg: string;
    ink: string;
    muted: string;
    accent: string;
    tile: string;
    qr: string;
    invertLogo: boolean;
  }
> = {
  light: {
    label: "Claro",
    bg: "#f7f1e8",
    ink: "#2b1a1d",
    muted: "#7a6468",
    accent: "#7b1e2b",
    tile: "#ffffff",
    qr: "#3a1219",
    invertLogo: false,
  },
  night: {
    label: "Noite",
    bg: "#2a0f15",
    ink: "#f6ead7",
    muted: "#c9b49a",
    accent: "#c8a15a",
    tile: "#fbf6ee",
    qr: "#2a0f15",
    invertLogo: true,
  },
};

const esc = (s: string) =>
  s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");

/** Wine glass, drawn in a 100×100 box. */
const GLASS =
  "M30 12h40c2 14 1 26-4 34-4 6-10 9-14 10v24h14v6H34v-6h14V56c-4-1-10-4-14-10-5-8-6-20-4-34z";

/**
 * The QR as SVG markup inside a `size` box at (x, y): round dots, rounded
 * finder "eyes" and a wine glass in the middle (ECC H keeps it readable).
 */
export function qrMarkup(
  value: string,
  x: number,
  y: number,
  size: number,
  color: string,
  accent: string,
  bg: string
) {
  const { data, size: n } = encode(value, { ecc: "H", border: 0 });
  const cell = size / n;
  const inFinder = (cx: number, cy: number) =>
    (cx < 7 && cy < 7) || (cx >= n - 7 && cy < 7) || (cx < 7 && cy >= n - 7);
  // Clear a centred square for the glass (about 18% of the code)
  const hole = Math.ceil(n * 0.18) | 1;
  const h0 = Math.floor((n - hole) / 2);
  const inHole = (cx: number, cy: number) =>
    cx >= h0 && cx < h0 + hole && cy >= h0 && cy < h0 + hole;

  let dots = "";
  data.forEach((row, cy) => {
    row.forEach((on, cx) => {
      if (on && !inFinder(cx, cy) && !inHole(cx, cy)) {
        dots += `<circle cx="${(x + (cx + 0.5) * cell).toFixed(2)}" cy="${(y + (cy + 0.5) * cell).toFixed(2)}" r="${(cell * 0.49).toFixed(2)}"/>`;
      }
    });
  });
  const eye = (cx: number, cy: number) => {
    const ox = x + cx * cell;
    const oy = y + cy * cell;
    return `<rect x="${ox + cell / 2}" y="${oy + cell / 2}" width="${cell * 6}" height="${cell * 6}" rx="${cell * 1.8}" fill="none" stroke="${color}" stroke-width="${cell}"/><rect x="${ox + cell * 2}" y="${oy + cell * 2}" width="${cell * 3}" height="${cell * 3}" rx="${cell}" fill="${color}"/>`;
  };
  const hc = x + (h0 + hole / 2) * cell;
  const hy = y + (h0 + hole / 2) * cell;
  const hr = (hole * cell) / 2;
  const g = (hr * 1.3) / 100;
  return `<g fill="${color}">${dots}</g>${eye(0, 0)}${eye(n - 7, 0)}${eye(0, n - 7)}<circle cx="${hc}" cy="${hy}" r="${hr * 0.98}" fill="${bg}"/><circle cx="${hc}" cy="${hy}" r="${hr * 0.86}" fill="none" stroke="${accent}" stroke-width="${cell * 0.5}"/><path d="${GLASS}" fill="${accent}" transform="translate(${hc - 50 * g} ${hy - 49 * g}) scale(${g})"/>`;
}

/** Just the QR on a white tile (square PNG/SVG). */
export function qrOnlySvg(value: string, s: (typeof STYLES)[Style]) {
  const W = 1000;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${W}" viewBox="0 0 ${W} ${W}"><rect width="${W}" height="${W}" rx="60" fill="${s.tile}"/>${qrMarkup(value, 80, 80, W - 160, s.qr, s.accent, s.tile)}</svg>`;
}

/** Where the logo sits on the card (card units). */
const LOGO_BOX = { x: 1050 / 2 - 190, y: 96, w: 380, h: 170 };

/** A6 portrait table card (105 × 148 mm), 10 units per mm. */
export function cardSvg(o: {
  value: string;
  name: string;
  logo: string | null;
  style: Style;
  /** Leave the logo out (drawn separately on the canvas when exporting). */
  noLogo?: boolean;
}) {
  const s = STYLES[o.style];
  const W = 1050;
  const H = 1480;
  const q = 540;
  const qx = (W - q) / 2;
  const qy = 600;
  const serif = "Georgia, 'Times New Roman', serif";
  const sans = "'Helvetica Neue', Helvetica, Arial, sans-serif";
  const logo = o.logo
    ? o.noLogo
      ? ""
      : `<image href="${o.logo}" x="${LOGO_BOX.x}" y="${LOGO_BOX.y}" width="${LOGO_BOX.w}" height="${LOGO_BOX.h}" preserveAspectRatio="xMidYMid meet"/>`
    : `<text x="${W / 2}" y="210" text-anchor="middle" font-family="${serif}" font-size="64" letter-spacing="6" fill="${s.ink}">${esc(o.name.toUpperCase())}</text>`;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
<rect width="${W}" height="${H}" fill="${s.bg}"/>
<rect x="36" y="36" width="${W - 72}" height="${H - 72}" rx="28" fill="none" stroke="${s.accent}" stroke-width="3"/>
<rect x="50" y="50" width="${W - 100}" height="${H - 100}" rx="20" fill="none" stroke="${s.accent}" stroke-opacity="0.35" stroke-width="1.5"/>
${logo}
<line x1="${W / 2 - 60}" y1="312" x2="${W / 2 + 60}" y2="312" stroke="${s.accent}" stroke-width="3"/>
<text x="${W / 2}" y="402" text-anchor="middle" font-family="${serif}" font-size="76" fill="${s.ink}">Sommelier IA</text>
<text x="${W / 2}" y="462" text-anchor="middle" font-family="${sans}" font-size="30" fill="${s.muted}">Pergunte ao nosso sommelier · Ask our sommelier</text>
<text x="${W / 2}" y="506" text-anchor="middle" font-family="${sans}" font-size="26" fill="${s.muted}">Vinhos, harmonizações e histórias · Wines, pairings &amp; stories</text>
<rect x="${qx - 56}" y="${qy - 56}" width="${q + 112}" height="${q + 112}" rx="44" fill="${s.tile}"/>
${qrMarkup(o.value, qx, qy, q, s.qr, s.accent, s.tile)}
<text x="${W / 2}" y="${qy + q + 120}" text-anchor="middle" font-family="${sans}" font-size="34" font-weight="600" fill="${s.ink}">Aponte a câmera do celular</text>
<text x="${W / 2}" y="${qy + q + 164}" text-anchor="middle" font-family="${sans}" font-size="28" fill="${s.muted}">Point your phone camera · 8 idiomas / languages</text>
<text x="${W / 2}" y="${H - 92}" text-anchor="middle" font-family="${serif}" font-size="26" letter-spacing="4" fill="${s.accent}">${esc(o.name.toUpperCase())}</text>
</svg>`;
}

const svgUrl = (svg: string) =>
  `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;

/** Renders SVG markup to a PNG blob at `scale`. */
function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("image"));
    img.src = src;
  });
}

/**
 * Renders SVG markup to a PNG blob at `scale`. An overlay image (the logo)
 * is drawn on the canvas itself: Safari may skip images nested in an SVG.
 */
async function svgToPng(
  svg: string,
  width: number,
  height: number,
  scale: number,
  overlay?: { src: string; x: number; y: number; w: number; h: number }
): Promise<Blob> {
  const img = await loadImage(svgUrl(svg));
  const c = document.createElement("canvas");
  c.width = Math.round(width * scale);
  c.height = Math.round(height * scale);
  const ctx = c.getContext("2d");
  if (!ctx) {
    throw new Error("canvas");
  }
  ctx.drawImage(img, 0, 0, c.width, c.height);
  if (overlay) {
    const logo = await loadImage(overlay.src);
    const k = Math.min(overlay.w / logo.width, overlay.h / logo.height);
    const w = logo.width * k;
    const h = logo.height * k;
    ctx.drawImage(
      logo,
      (overlay.x + (overlay.w - w) / 2) * scale,
      (overlay.y + (overlay.h - h) / 2) * scale,
      w * scale,
      h * scale
    );
  }
  return await new Promise((resolve, reject) =>
    c.toBlob((b) => (b ? resolve(b) : reject(new Error("png"))), "image/png")
  );
}

/** The logo in one flat colour (for the dark card), keeping its alpha. */
async function recolor(src: string, hex: string): Promise<string | null> {
  try {
    const img = await loadImage(src);
    const c = document.createElement("canvas");
    c.width = img.width;
    c.height = img.height;
    const ctx = c.getContext("2d");
    if (!ctx) {
      return null;
    }
    ctx.drawImage(img, 0, 0);
    ctx.globalCompositeOperation = "source-in";
    ctx.fillStyle = hex;
    ctx.fillRect(0, 0, c.width, c.height);
    return c.toDataURL("image/png");
  } catch {
    return null;
  }
}

/** Same-origin image → data URL, so the card can be exported as PNG. */
async function toDataUrl(src: string): Promise<string | null> {
  if (src.startsWith("data:")) {
    return src;
  }
  try {
    const r = await fetch(src);
    if (!r.ok) {
      return null;
    }
    const b = await r.blob();
    return await new Promise((ok) => {
      const fr = new FileReader();
      fr.onload = () => ok(String(fr.result));
      fr.onerror = () => ok(null);
      fr.readAsDataURL(b);
    });
  } catch {
    return null;
  }
}

function download(blob: Blob, name: string) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}

export function SommelierQrCard({
  link,
  name,
  logo,
  company,
}: {
  link: string;
  name: string;
  /** Logo URL or data URL ("" / null = the bar's name in text). */
  logo: string | null;
  company: string;
}) {
  const [style, setStyle] = useState<Style>("light");
  const [logoData, setLogoData] = useState<string | null>(null);
  const [logoNight, setLogoNight] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    setLogoData(null);
    setLogoNight(null);
    if (logo) {
      toDataUrl(logo).then(async (d) => {
        if (!(alive && d)) {
          return;
        }
        setLogoData(d);
        const night = await recolor(d, STYLES.night.ink);
        if (alive) {
          setLogoNight(night);
        }
      });
    }
    return () => {
      alive = false;
    };
  }, [logo]);

  const cardLogo =
    style === "night" && STYLES.night.invertLogo ? logoNight : logoData;
  const card = useMemo(
    () => cardSvg({ value: link, name, logo: cardLogo, style }),
    [link, name, cardLogo, style]
  );
  const file = `sommelier-${company}-${style}`;

  const run = async (what: string, fn: () => Promise<void>) => {
    setBusy(what);
    setNote(null);
    try {
      await fn();
    } catch (err) {
      if ((err as Error)?.name !== "AbortError") {
        setNote("Não deu certo. Tente baixar a imagem.");
      }
    } finally {
      setBusy(null);
    }
  };

  // A6 at 300 dpi = 1240 × 1748 px
  const cardPng = () =>
    svgToPng(
      cardSvg({ value: link, name, logo: cardLogo, style, noLogo: true }),
      1050,
      1480,
      1240 / 1050,
      cardLogo ? { src: cardLogo, ...LOGO_BOX } : undefined
    );

  const downloadCard = () =>
    run("card", async () => download(await cardPng(), `${file}.png`));

  const downloadQr = () =>
    run("qr", async () =>
      download(
        await svgToPng(qrOnlySvg(link, STYLES[style]), 1000, 1000, 1.2),
        `qr-${file}.png`
      )
    );

  const print = () => {
    const w = window.open("", "_blank");
    if (!w) {
      setNote("Permita pop-ups para imprimir.");
      return;
    }
    w.document.write(
      `<!doctype html><html><head><meta charset="utf-8"><title>Sommelier IA · ${esc(name)}</title><style>@page{size:105mm 148mm;margin:0}html,body{margin:0;padding:0}img{display:block;width:105mm;height:148mm}</style></head><body><img src="${svgUrl(card)}" alt=""></body></html>`
    );
    w.document.close();
    w.onload = () => {
      w.focus();
      w.print();
    };
  };

  const share = () =>
    run("share", async () => {
      const blob = await cardPng();
      const png = new File([blob], `${file}.png`, { type: "image/png" });
      const text = `Sommelier IA · ${name}: ${link}`;
      if (navigator.canShare?.({ files: [png] })) {
        await navigator.share({
          files: [png],
          title: `Sommelier IA · ${name}`,
          text,
        });
        return;
      }
      if (navigator.share) {
        await navigator.share({
          title: `Sommelier IA · ${name}`,
          text,
          url: link,
        });
        return;
      }
      await navigator.clipboard.writeText(link).catch(() => undefined);
      download(blob, `${file}.png`);
      setNote("Link copiado e imagem baixada para você enviar.");
    });

  return (
    <div className="flex flex-col gap-4 sm:flex-row sm:items-start">
      <div className="mx-auto w-full max-w-[260px] shrink-0 sm:mx-0">
        {/* biome-ignore lint/performance/noImgElement: generated SVG preview */}
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          alt="Cartão do Sommelier IA para imprimir"
          className="aspect-[105/148] w-full rounded-xl shadow-md ring-1 ring-black/5"
          src={svgUrl(card)}
        />
      </div>
      <div className="flex min-w-0 flex-1 flex-col gap-3">
        <div>
          <h3 className="font-semibold">Cartão com QR code</h3>
          <p className="text-muted-foreground text-sm">
            Pronto para imprimir em A6 (10,5 × 14,8 cm), para as mesas e as
            máquinas.
          </p>
        </div>
        <div className="flex gap-2">
          {(Object.keys(STYLES) as Style[]).map((k) => (
            <button
              aria-pressed={style === k}
              className={cn(
                "flex items-center gap-2 rounded-full border px-3 py-1.5 text-sm transition-colors",
                style === k ? "border-foreground bg-muted" : "hover:bg-muted/60"
              )}
              key={k}
              onClick={() => setStyle(k)}
              type="button"
            >
              <span
                className="size-4 rounded-full ring-1 ring-black/10"
                style={{
                  background: `linear-gradient(135deg, ${STYLES[k].bg} 50%, ${STYLES[k].accent} 50%)`,
                }}
              />
              {STYLES[k].label}
            </button>
          ))}
        </div>
        <div className="flex flex-wrap gap-2">
          <Button disabled={busy !== null} onClick={share} size="sm">
            <Icon className="size-4" name="IconShareOs" />
            {busy === "share" ? "Preparando…" : "Compartilhar"}
          </Button>
          <Button
            disabled={busy !== null}
            onClick={downloadCard}
            size="sm"
            variant="outline"
          >
            <Icon className="size-4" name="IconFileDownload" />
            {busy === "card" ? "Gerando…" : "Baixar para imprimir"}
          </Button>
          <Button onClick={print} size="sm" variant="outline">
            <Icon className="size-4" name="IconPrinter" />
            Imprimir / PDF
          </Button>
          <Button
            disabled={busy !== null}
            onClick={downloadQr}
            size="sm"
            variant="ghost"
          >
            {busy === "qr" ? "Gerando…" : "Só o QR (PNG)"}
          </Button>
        </div>
        {note ? <p className="text-muted-foreground text-xs">{note}</p> : null}
        <p className="text-muted-foreground text-xs">
          A imagem sai em 300 dpi. Na gráfica, peça A6 em papel couché fosco 300
          g.
        </p>
      </div>
    </div>
  );
}
