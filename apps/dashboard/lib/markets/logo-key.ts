/**
 * Stock logos kept in the database (convex/symbollogos.ts, served at
 * <site>/logos/<KEY>.svg): the key of a ticker, the same for the file
 * names of the logo set ("BRK.B.svg") and the app's symbols ("BRK-B",
 * "mt5:AAPL.US", "MSFT.NAS").
 */

/** Exchanges of the logo set, the first one wins a ticker listed twice. */
export const LOGO_MICS = ["XNYS", "XNAS", "OTCM"] as const;

const NOT_STOCK = /[=^]|-USDT?$/;
const BROKER_SUFFIX =
  /[.](US|USA|NAS|NASDAQ|NYSE|NYS|OQ|N|OTC|PINK|R|M|PRO|CASH|STP|ECN)$|[#!]$/;
/** Broker contract/series tag after the exchange: "META.NAS-24". */
const CONTRACT = /[.][A-Z]{1,6}-\d{1,3}$/;
const TRAIL_NUM = /-\d{1,3}$/;
const SEP = /[./_ ]+/g;
const SVG_EXT = /\.svg$/i;
const SVG_TAG = /<svg[\s>]/i;
const VALID = /^[A-Z0-9][A-Z0-9-]{0,11}$/;

/**
 * "BRK.B" / "brk-b" / "mt5:BRK.B.US" → "BRK-B", "mt5:META.NAS-24" → "META";
 * null when not a stock.
 */
export function logoKey(symbol: string): string | null {
  let s = symbol.trim().toUpperCase();
  if (s.startsWith("MT5:")) {
    s = s.slice(4);
  }
  if (!s || NOT_STOCK.test(s)) {
    return null;
  }
  if (CONTRACT.test(s)) {
    s = s.replace(TRAIL_NUM, "");
  }
  s = s.replace(BROKER_SUFFIX, "");
  s = s.replace(SEP, "-");
  return VALID.test(s) ? s : null;
}

/** Key of a logo file name: "BRK.B.svg" → "BRK-B". */
export function logoKeyOfFile(name: string): string | null {
  const base = name.replace(SVG_EXT, "");
  const s = base.trim().toUpperCase().replace(SEP, "-");
  return VALID.test(s) ? s : null;
}

const UNSAFE =
  /<script|<foreignObject|\son[a-z]+\s*=|javascript:|(?:xlink:)?href\s*=\s*["']\s*(?:https?:|data:text)/i;

/** A logo SVG that is safe to serve: an <svg> with no script or links out. */
export function safeSvg(svg: string): boolean {
  const s = svg.trim();
  return (
    s.length > 0 && s.length < 900_000 && SVG_TAG.test(s) && !UNSAFE.test(s)
  );
}
