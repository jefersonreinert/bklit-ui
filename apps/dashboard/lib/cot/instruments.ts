import type { CotReport } from "./reports";

/**
 * Commitments of Traders: the markets the app follows. `report` is the
 * detailed report of the market (TFF for financial futures, Disaggregated
 * for commodities); every market also has the Legacy report. `inverse` =
 * the chart pair is quoted the other way (JPY futures up → USDJPY down).
 */

export type CotGroup = "Moedas" | "Metais" | "Índices" | "Energia" | "Cripto";

export interface CotInstrument {
  key: string;
  /** CFTC contract market code */
  code: string;
  name: string;
  group: CotGroup;
  exchange: string;
  report: Exclude<CotReport, "legacy">;
  /** The app's (Yahoo) symbol for price and logo */
  yahoo: string;
  /** Short chart ticker ("EURUSD") */
  ticker: string;
  /** Broker / chart names that follow this market */
  symbols: string[];
  inverse?: boolean;
}

const fx = (
  key: string,
  code: string,
  name: string,
  yahoo: string,
  ticker: string,
  inverse = false,
  exchange = "CME"
): CotInstrument => ({
  key,
  code,
  name,
  group: "Moedas",
  exchange,
  report: "tff",
  yahoo,
  ticker,
  symbols: [ticker],
  inverse,
});

const asset = (
  key: string,
  code: string,
  name: string,
  group: CotGroup,
  exchange: string,
  report: "tff" | "disagg",
  yahoo: string,
  symbols: string[]
): CotInstrument => ({
  key,
  code,
  name,
  group,
  exchange,
  report,
  yahoo,
  ticker: symbols[0] ?? key,
  symbols,
});

export const COT_INSTRUMENTS: CotInstrument[] = [
  fx("EUR", "099741", "Euro", "EURUSD=X", "EURUSD"),
  fx("GBP", "096742", "Libra esterlina", "GBPUSD=X", "GBPUSD"),
  fx("JPY", "097741", "Iene japonês", "JPY=X", "USDJPY", true),
  fx("AUD", "232741", "Dólar australiano", "AUDUSD=X", "AUDUSD"),
  fx("CAD", "090741", "Dólar canadense", "CAD=X", "USDCAD", true),
  fx("CHF", "092741", "Franco suíço", "CHF=X", "USDCHF", true),
  fx("NZD", "112741", "Dólar neozelandês", "NZDUSD=X", "NZDUSD"),
  {
    ...fx("USD", "098662", "Índice do dólar", "DX-Y.NYB", "DXY", false, "ICE"),
    symbols: ["DXY", "USDX", "USDINDEX"],
  },
  fx("MXN", "095741", "Peso mexicano", "MXN=X", "USDMXN", true),
  fx("BRL", "102741", "Real brasileiro", "BRL=X", "USDBRL", true),
  asset("GOLD", "088691", "Ouro", "Metais", "COMEX", "disagg", "GC=F", ["XAUUSD", "GOLD"]),
  asset("SILVER", "084691", "Prata", "Metais", "COMEX", "disagg", "SI=F", ["XAGUSD", "SILVER"]),
  asset("COPPER", "085692", "Cobre", "Metais", "COMEX", "disagg", "HG=F", ["COPPER", "XCUUSD", "HG"]),
  asset("SPX", "13874A", "S&P 500", "Índices", "CME", "tff", "^GSPC", ["US500", "SPX500", "SPX", "ES"]),
  asset("NDX", "209742", "Nasdaq 100", "Índices", "CME", "tff", "^NDX", ["US100", "NAS100", "USTEC", "NQ"]),
  asset("DJI", "124603", "Dow Jones", "Índices", "CBOT", "tff", "^DJI", ["US30", "DJ30", "YM"]),
  asset("RTY", "239742", "Russell 2000", "Índices", "CME", "tff", "^RUT", ["US2000", "RUSSELL", "RTY"]),
  asset("WTI", "067651", "Petróleo WTI", "Energia", "NYMEX", "disagg", "CL=F", ["USOIL", "WTI", "XTIUSD", "CL"]),
  asset("NG", "023651", "Gás natural", "Energia", "NYMEX", "disagg", "NG=F", ["NATGAS", "XNGUSD", "NG"]),
  asset("BTC", "133741", "Bitcoin", "Cripto", "CME", "tff", "BTC-USD", ["BTCUSD", "BTC"]),
];

export const COT_GROUPS: CotGroup[] = [
  "Moedas",
  "Metais",
  "Índices",
  "Energia",
  "Cripto",
];

export const cotInstrument = (key: string) =>
  COT_INSTRUMENTS.find((i) => i.key === key.toUpperCase()) ?? null;

const BROKER_SUFFIX = /[.\-_](?:[A-Z]{1,4}|CASH|PRO|ECN|RAW)$/i;

/**
 * The COT market that moves a symbol, from any of its names (Yahoo
 * "GC=F", label "XAUUSD", broker "EURUSD.r", "#US500"…), if any.
 */
export function cotForSymbol(
  ...names: (string | undefined)[]
): CotInstrument | null {
  for (const raw of names) {
    if (!raw) {
      continue;
    }
    const up = raw.toUpperCase();
    const byYahoo = COT_INSTRUMENTS.find((i) => i.yahoo === up);
    if (byYahoo) {
      return byYahoo;
    }
    const clean = up
      .replace(/^MT5:/, "")
      .replace(/^[#.]+/, "")
      .replace(BROKER_SUFFIX, "")
      .replace(/[^A-Z0-9]/g, "");
    const hit =
      COT_INSTRUMENTS.find((i) => i.symbols.includes(clean)) ??
      COT_INSTRUMENTS.find((i) =>
        i.symbols.some((s) => s.length >= 5 && clean.startsWith(s))
      );
    if (hit) {
      return hit;
    }
  }
  return null;
}
