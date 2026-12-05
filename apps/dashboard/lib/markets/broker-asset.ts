import { logoKey } from "./logo-key";

/**
 * Who a broker symbol really is ("US2000", "XAUUSD", "AAPL.NAS",
 * "BTCUSD"...), without asking anyone: the app's own name for it (a Yahoo
 * symbol when there is one, for icons and quotes) and the clean ticker to
 * show. Broker catalog fields (path, ISIN...) make it sure; the name alone
 * is enough for the common ones.
 */

export type AssetKind =
  | "forex"
  | "index"
  | "commodity"
  | "crypto"
  | "stock"
  | "bond"
  | "other";

/** Broker index names → Yahoo index. */
const INDICES: Record<string, string> = {
  US500: "^GSPC",
  SPX500: "^GSPC",
  SP500: "^GSPC",
  USTEC: "^NDX",
  NAS100: "^NDX",
  US100: "^NDX",
  NDX100: "^NDX",
  US30: "^DJI",
  DJ30: "^DJI",
  WS30: "^DJI",
  US2000: "^RUT",
  RUSSELL2000: "^RUT",
  RTY: "^RUT",
  DE40: "^GDAXI",
  GER40: "^GDAXI",
  DAX40: "^GDAXI",
  UK100: "^FTSE",
  FTSE100: "^FTSE",
  JP225: "^N225",
  NIKKEI225: "^N225",
  VIX: "^VIX",
  USDX: "DX-Y.NYB",
  DXY: "DX-Y.NYB",
  AUS200: "^AXJO",
  ASX200: "^AXJO",
  HK50: "^HSI",
  HSI50: "^HSI",
  CHINAH: "^HSCE",
  ES35: "^IBEX",
  SPA35: "^IBEX",
  F40: "^FCHI",
  FRA40: "^FCHI",
  STOXX50: "^STOXX50E",
  EUSTX50: "^STOXX50E",
  IT40: "FTSEMIB.MI",
  NETH25: "^AEX",
  SE30: "^OMX",
  SWI20: "^SSMI",
  CA60: "^GSPTSE",
  TECDE30: "^TECDAX",
  MIDDE50: "^MDAXI",
  MIDDE60: "^MDAXI",
};

/** Broker commodity names → Yahoo future. */
const COMMODITIES: Record<string, string> = {
  XAUUSD: "GC=F",
  GOLD: "GC=F",
  XAGUSD: "SI=F",
  SILVER: "SI=F",
  XTIUSD: "CL=F",
  USOIL: "CL=F",
  WTI: "CL=F",
  XBRUSD: "BZ=F",
  UKOIL: "BZ=F",
  BRENT: "BZ=F",
  XNGUSD: "NG=F",
  NATGAS: "NG=F",
  XCUUSD: "HG=F",
  COPPER: "HG=F",
  XPDUSD: "PA=F",
  XPTUSD: "PL=F",
  CORN: "ZC=F",
  WHEAT: "ZW=F",
  SBEAN: "ZS=F",
  SOYBEAN: "ZS=F",
  SUGAR: "SB=F",
  COFFEE: "KC=F",
  COCOA: "CC=F",
  UKCOCOA: "CC=F",
  COTTON: "CT=F",
  OJ: "OJ=F",
};

/** Metal crosses and futures codes: "XAUEUR" → gold, "GCG27_CFD" → gold. */
const METAL_PREFIX: [string, string][] = [
  ["XAU", "GC=F"],
  ["XAG", "SI=F"],
  ["XPT", "PL=F"],
  ["XPD", "PA=F"],
];
const FUTURE_CODE = /^(GC|SI|CL|BR|NG|HG)[FGHJKMNQUVXZ]?\d{1,2}$/;
const FUTURE_ROOT: Record<string, string> = {
  GC: "GC=F",
  SI: "SI=F",
  CL: "CL=F",
  BR: "BZ=F",
  NG: "NG=F",
  HG: "HG=F",
};

function commodityOf(base: string): string | null {
  const direct = COMMODITIES[base];
  if (direct) {
    return direct;
  }
  const metal = METAL_PREFIX.find(
    ([p]) => base.startsWith(p) && base.length === 6
  );
  if (metal) {
    return metal[1];
  }
  const fut = FUTURE_CODE.exec(base);
  return fut?.[1] ? (FUTURE_ROOT[fut[1]] ?? null) : null;
}

/** Broker suffixes after the name: ".cash", ".r", "_i", "m"... */
const SUFFIX =
  /([._-](CASH|SPOT|CFD|R|M|PRO|ECN|STP|I|A|B|C|Z\d|[A-Z]\d{1,2}|24_7)|[#!]|M)$/;

/** "US2000.cash" → "US2000", "#AAPL" → "AAPL", "EURUSDm" → "EURUSD" */
export function baseName(symbol: string): string {
  let s = symbol.toUpperCase().replace(/^MT5:/, "").replace(/^#/, "");
  for (let i = 0; i < 2; i++) {
    const next = s.replace(SUFFIX, "");
    if (next === s || next.length < 3) {
      break;
    }
    s = next;
  }
  return s;
}

const CURRENCY = /^[A-Z]{3}$/;

export interface BrokerHint {
  /** Catalog folder, e.g. "Stock CFD's\\Nasdaq\\AAPL.NAS" */
  path?: string;
  isin?: string;
  baseCur?: string;
  quoteCur?: string;
}

export interface AssetIdentity {
  kind: AssetKind;
  /** Short name to show: "AAPL", "US2000", "BTCUSD" */
  ticker: string;
  /** The app's own symbol for icons/quotes ("^RUT", "GC=F", "BTC-USD"), if any */
  appSymbol: string | null;
}

function kindOfPath(path: string): AssetKind | null {
  const top = path.split("\\")[0]?.toLowerCase() ?? "";
  if (top.includes("forex") || top.includes("fx")) {
    return "forex";
  }
  if (top.includes("indic") || top.includes("index")) {
    return "index";
  }
  if (
    top.includes("commod") ||
    top.includes("metal") ||
    top.includes("energ")
  ) {
    return "commodity";
  }
  if (top.includes("crypto")) {
    return "crypto";
  }
  if (top.includes("bond")) {
    return "bond";
  }
  if (
    top.includes("stock") ||
    top.includes("share") ||
    top.includes("equit") ||
    top.includes("etf")
  ) {
    return "stock";
  }
  return null;
}

/** Identity of a broker symbol; `hint` (catalog) makes it certain. */
export function brokerAsset(
  symbol: string,
  hint: BrokerHint = {}
): AssetIdentity {
  const raw = symbol.replace(/^mt5:/i, "");
  const base = baseName(raw);
  const byPath = hint.path ? kindOfPath(hint.path) : null;

  const index = INDICES[base];
  if (index && byPath !== "stock") {
    return { kind: "index", ticker: base, appSymbol: index };
  }
  const commodity = commodityOf(base);
  if (commodity && byPath !== "stock" && byPath !== "crypto") {
    return { kind: "commodity", ticker: base, appSymbol: commodity };
  }
  if (
    byPath === "crypto" ||
    (!byPath &&
      /^(BTC|ETH|SOL|XRP|BNB|DOGE|ADA|DOT|LTC|LINK|AVAX)(USD|USDT|EUR)$/.test(
        base
      ))
  ) {
    const coin = base.replace(/(USDT|USD|EUR)$/, "");
    return { kind: "crypto", ticker: base, appSymbol: `${coin}-USD` };
  }
  if (byPath === "stock" || hint.isin) {
    const key = logoKey(raw) ?? base;
    return { kind: "stock", ticker: key.replace(/-/g, "."), appSymbol: key };
  }
  if (
    byPath === "forex" ||
    (!byPath &&
      base.length === 6 &&
      CURRENCY.test(base.slice(0, 3)) &&
      CURRENCY.test(base.slice(3)))
  ) {
    return {
      kind: "forex",
      ticker: base.slice(0, 6),
      appSymbol: `${base.slice(0, 6)}=X`,
    };
  }
  return { kind: byPath ?? "other", ticker: base, appSymbol: null };
}
