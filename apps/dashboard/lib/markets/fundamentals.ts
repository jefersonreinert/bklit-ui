/**
 * Company fundamentals for the symbol overview (Yahoo Finance
 * quoteSummary): valuation, margins, analysts, earnings history and the
 * next earnings date. Only stocks (and some ETFs) have them.
 */

export interface EarningsQuarter {
  /** "3Q 2025" */
  quarter: string;
  actual: number | null;
  estimate: number | null;
  /** surprise in % */
  surprise: number | null;
}

export interface FinancialQuarter {
  quarter: string;
  revenue: number | null;
  earnings: number | null;
}

export interface Fundamentals {
  symbol: string;
  currency: string;
  marketCap: number | null;
  trailingPE: number | null;
  forwardPE: number | null;
  priceToBook: number | null;
  epsTrailing: number | null;
  epsForward: number | null;
  dividendYield: number | null;
  beta: number | null;
  week52Change: number | null;
  grossMargin: number | null;
  operatingMargin: number | null;
  profitMargin: number | null;
  returnOnEquity: number | null;
  revenueGrowth: number | null;
  earningsGrowth: number | null;
  /** 1 = strong buy … 5 = strong sell */
  recommendationMean: number | null;
  recommendationKey: string;
  analysts: number | null;
  targetLow: number | null;
  targetMean: number | null;
  targetHigh: number | null;
  currentPrice: number | null;
  /** strong buy, buy, hold, sell, strong sell (current month) */
  ratings: [number, number, number, number, number] | null;
  nextEarnings: number | null;
  nextEpsEstimate: number | null;
  nextRevenueEstimate: number | null;
  earnings: EarningsQuarter[];
  financials: FinancialQuarter[];
}

type Raw = { raw?: number } | number | undefined | null;

const num = (v: Raw): number | null => {
  if (typeof v === "number") {
    return Number.isFinite(v) ? v : null;
  }
  const r = v?.raw;
  return typeof r === "number" && Number.isFinite(r) ? r : null;
};

// biome-ignore lint/suspicious/noExplicitAny: Yahoo JSON
type Any = any;

const QUARTER = /^(\d)Q(\d{4})$/;

function quarterLabel(q: string) {
  const m = QUARTER.exec(q);
  return m ? `${m[1]}T ${m[2]}` : q;
}

function earningsRows(history: Any[]): EarningsQuarter[] {
  return history
    .map((h: Any) => {
      const date = num(h?.quarter);
      const d = date ? new Date(date * 1000) : null;
      return {
        at: date ?? 0,
        quarter: d
          ? `${Math.floor(d.getUTCMonth() / 3) + 1}T ${d.getUTCFullYear()}`
          : String(h?.period ?? ""),
        actual: num(h?.epsActual),
        estimate: num(h?.epsEstimate),
        surprise: (() => {
          const s = num(h?.surprisePercent);
          return s == null ? null : s * 100;
        })(),
      };
    })
    .sort((a, b) => a.at - b.at)
    .map(({ at: _at, ...rest }) => rest);
}

function valuation(r: Any) {
  const sd = r.summaryDetail ?? {};
  const ks = r.defaultKeyStatistics ?? {};
  return {
    marketCap: num(sd.marketCap) ?? num(r.price?.marketCap),
    trailingPE: num(sd.trailingPE),
    forwardPE: num(sd.forwardPE) ?? num(ks.forwardPE),
    priceToBook: num(ks.priceToBook),
    epsTrailing: num(ks.trailingEps),
    epsForward: num(ks.forwardEps),
    dividendYield: num(sd.dividendYield),
    beta: num(sd.beta) ?? num(ks.beta),
    week52Change: num(ks["52WeekChange"]),
  };
}

function quality(r: Any) {
  const fd = r.financialData ?? {};
  return {
    grossMargin: num(fd.grossMargins),
    operatingMargin: num(fd.operatingMargins),
    profitMargin:
      num(fd.profitMargins) ?? num(r.defaultKeyStatistics?.profitMargins),
    returnOnEquity: num(fd.returnOnEquity),
    revenueGrowth: num(fd.revenueGrowth),
    earningsGrowth: num(fd.earningsGrowth),
  };
}

function ratingsOf(trend: Any): Fundamentals["ratings"] {
  if (!trend) {
    return null;
  }
  return [
    Number(trend.strongBuy) || 0,
    Number(trend.buy) || 0,
    Number(trend.hold) || 0,
    Number(trend.sell) || 0,
    Number(trend.strongSell) || 0,
  ];
}

function analysts(r: Any) {
  const fd = r.financialData ?? {};
  return {
    recommendationMean: num(fd.recommendationMean),
    recommendationKey: String(fd.recommendationKey ?? ""),
    analysts: num(fd.numberOfAnalystOpinions),
    targetLow: num(fd.targetLowPrice),
    targetMean: num(fd.targetMeanPrice),
    targetHigh: num(fd.targetHighPrice),
    currentPrice: num(fd.currentPrice),
    ratings: ratingsOf(r.recommendationTrend?.trend?.[0]),
  };
}

function results(r: Any) {
  const cal = r.calendarEvents?.earnings ?? {};
  const quarterly: Any[] = r.earnings?.financialsChart?.quarterly ?? [];
  return {
    nextEarnings: num(cal.earningsDate?.[0]),
    nextEpsEstimate: num(cal.earningsAverage),
    nextRevenueEstimate: num(cal.revenueAverage),
    earnings: earningsRows(r.earningsHistory?.history ?? []),
    financials: quarterly.map((q: Any) => ({
      quarter: quarterLabel(String(q?.date ?? "")),
      revenue: num(q?.revenue),
      earnings: num(q?.earnings),
    })),
  };
}

/** quoteSummary JSON → Fundamentals (null when Yahoo has none). */
export function parseFundamentals(
  symbol: string,
  json: unknown
): Fundamentals | null {
  const r: Any = (json as Any)?.quoteSummary?.result?.[0];
  if (!r) {
    return null;
  }
  const out: Fundamentals = {
    symbol,
    currency: String(
      r.financialData?.financialCurrency ?? r.summaryDetail?.currency ?? ""
    ),
    ...valuation(r),
    ...quality(r),
    ...analysts(r),
    ...results(r),
  };
  const hasAny =
    out.marketCap != null ||
    out.trailingPE != null ||
    out.earnings.length > 0 ||
    out.recommendationMean != null;
  return hasAny ? out : null;
}
