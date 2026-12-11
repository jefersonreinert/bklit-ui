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
  /** Key stats, dividends, company profile and analyst estimates */
  stats: KeyStats;
  dividends: Dividends | null;
  profile: Profile | null;
  estimates: Estimate[];
  /** Financial statements per fiscal year / quarter (oldest first) */
  statements: { annual: Period[]; quarterly: Period[] };
}

export interface KeyStats {
  avgVolume: number | null;
  floatShares: number | null;
  sharesOutstanding: number | null;
  revenueTtm: number | null;
  netIncomeTtm: number | null;
  priceToSales: number | null;
  enterpriseValue: number | null;
  evToEbitda: number | null;
  bookValue: number | null;
}

export interface Dividends {
  /** Annual dividend per share */
  rate: number | null;
  yield: number | null;
  payoutRatio: number | null;
  exDate: number | null;
  payDate: number | null;
}

export interface Profile {
  sector: string;
  industry: string;
  ceo: string;
  website: string;
  city: string;
  country: string;
  employees: number | null;
  description: string;
}

export interface Range3 {
  avg: number | null;
  low: number | null;
  high: number | null;
  analysts: number | null;
}

export interface Estimate {
  /** "0q" this quarter, "+1q", "0y" this fiscal year, "+1y" */
  period: string;
  endDate: string;
  eps: Range3;
  revenue: Range3;
}

export interface Period {
  /** ISO date of the period end */
  date: string;
  revenue: number | null;
  netIncome: number | null;
  assets: number | null;
  liabilities: number | null;
  operatingCashFlow: number | null;
  capex: number | null;
  freeCashFlow: number | null;
  eps: number | null;
}

/** Timeseries types fetched for the statements (prefixed annual/quarterly). */
export const STATEMENT_TYPES: Record<string, keyof Omit<Period, "date">> = {
  TotalRevenue: "revenue",
  NetIncome: "netIncome",
  TotalAssets: "assets",
  TotalLiabilitiesNetMinorityInterest: "liabilities",
  OperatingCashFlow: "operatingCashFlow",
  CapitalExpenditure: "capex",
  FreeCashFlow: "freeCashFlow",
  DilutedEPS: "eps",
};

/** Used only where the line above is missing. */
export const STATEMENT_FALLBACK: Record<string, keyof Omit<Period, "date">> = {
  OperatingRevenue: "revenue",
  BasicEPS: "eps",
};

function emptyPeriod(date: string): Period {
  return {
    date,
    revenue: null,
    netIncome: null,
    assets: null,
    liabilities: null,
    operatingCashFlow: null,
    capex: null,
    freeCashFlow: null,
    eps: null,
  };
}

function freqOf(type: string): "annual" | "quarterly" | null {
  if (type.startsWith("annual")) {
    return "annual";
  }
  return type.startsWith("quarterly") ? "quarterly" : null;
}

function addValues(
  map: Map<string, Period>,
  key: keyof Omit<Period, "date">,
  values: Any[],
  onlyMissing = false
) {
  for (const v of values) {
    const date = String(v?.asOfDate ?? "");
    const value = num(v?.reportedValue);
    if (!date || value == null) {
      continue;
    }
    const p = map.get(date) ?? emptyPeriod(date);
    if (onlyMissing && p[key] != null) {
      continue;
    }
    p[key] = value;
    map.set(date, p);
  }
}

/** Yahoo fundamentals-timeseries JSON → annual and quarterly periods. */
export function parseStatements(json: unknown): Fundamentals["statements"] {
  const out = {
    annual: new Map<string, Period>(),
    quarterly: new Map<string, Period>(),
  };
  const results: Any[] = (json as Any)?.timeseries?.result ?? [];
  // Main lines first, then the fallbacks fill what is still missing
  for (const [table, onlyMissing] of [
    [STATEMENT_TYPES, false],
    [STATEMENT_FALLBACK, true],
  ] as const) {
    for (const r of results) {
      const type = String(r?.meta?.type?.[0] ?? "");
      const freq = freqOf(type);
      const key = freq ? table[type.slice(freq.length)] : undefined;
      if (freq && key) {
        addValues(out[freq], key, r[type] ?? [], onlyMissing);
      }
    }
  }
  const sorted = (m: Map<string, Period>) =>
    [...m.values()].sort((a, b) => a.date.localeCompare(b.date));
  return { annual: sorted(out.annual), quarterly: sorted(out.quarterly) };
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
const CEO = /\bCEO\b|Chief Executive/i;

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

function keyStats(r: Any): KeyStats {
  const sd = r.summaryDetail ?? {};
  const ks = r.defaultKeyStatistics ?? {};
  const fd = r.financialData ?? {};
  return {
    avgVolume:
      num(sd.averageVolume) ??
      num(r.price?.averageDailyVolume3Month) ??
      num(sd.averageVolume10days),
    floatShares: num(ks.floatShares),
    sharesOutstanding: num(ks.sharesOutstanding),
    revenueTtm: num(fd.totalRevenue),
    netIncomeTtm: num(ks.netIncomeToCommon),
    priceToSales: num(sd.priceToSalesTrailing12Months),
    enterpriseValue: num(ks.enterpriseValue),
    evToEbitda: num(ks.enterpriseToEbitda),
    bookValue: num(ks.bookValue),
  };
}

function dividendsOf(r: Any): Dividends | null {
  const sd = r.summaryDetail ?? {};
  const cal = r.calendarEvents ?? {};
  const d: Dividends = {
    rate: num(sd.dividendRate) ?? num(sd.trailingAnnualDividendRate),
    yield: num(sd.dividendYield) ?? num(sd.trailingAnnualDividendYield),
    payoutRatio: num(sd.payoutRatio),
    exDate: num(sd.exDividendDate) ?? num(cal.exDividendDate),
    payDate: num(cal.dividendDate),
  };
  return d.rate || d.yield ? d : null;
}

function profileOf(r: Any): Profile | null {
  const p = r.assetProfile ?? r.summaryProfile;
  if (!p) {
    return null;
  }
  const officers: Any[] = p.companyOfficers ?? [];
  const ceo = officers.find((o) => CEO.test(String(o?.title)))?.name ?? "";
  return {
    sector: String(p.sector ?? ""),
    industry: String(p.industry ?? ""),
    ceo: String(ceo),
    website: String(p.website ?? ""),
    city: String(p.city ?? ""),
    country: String(p.country ?? ""),
    employees: num(p.fullTimeEmployees),
    description: String(p.longBusinessSummary ?? ""),
  };
}

const range3 = (e: Any, analysts: string): Range3 => ({
  avg: num(e?.avg),
  low: num(e?.low),
  high: num(e?.high),
  analysts: num(e?.[analysts]),
});

function estimatesOf(r: Any): Estimate[] {
  const trend: Any[] = r.earningsTrend?.trend ?? [];
  return trend
    .filter((t) => ["0q", "+1q", "0y", "+1y"].includes(String(t?.period)))
    .map((t) => ({
      period: String(t.period),
      endDate: String(t.endDate ?? ""),
      eps: range3(t.earningsEstimate, "numberOfAnalysts"),
      revenue: range3(t.revenueEstimate, "numberOfAnalysts"),
    }));
}

/**
 * Annual revenue from quoteSummary's yearly chart where the timeseries has
 * none (fiscal year = year of the period end).
 */
function withYearlyRevenue(
  st: Fundamentals["statements"],
  yearly: Any[]
): Fundamentals["statements"] {
  const byYear = new Map<string, number>();
  for (const y of yearly) {
    const rev = num(y?.revenue);
    if (rev != null) {
      byYear.set(String(y?.date), rev);
    }
  }
  if (byYear.size === 0) {
    return st;
  }
  const annual = st.annual.map((p) =>
    p.revenue == null
      ? { ...p, revenue: byYear.get(p.date.slice(0, 4)) ?? null }
      : p
  );
  return { ...st, annual };
}

/** quoteSummary JSON → Fundamentals (null when Yahoo has none). */
export function parseFundamentals(
  symbol: string,
  json: unknown,
  timeseries?: unknown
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
    stats: keyStats(r),
    dividends: dividendsOf(r),
    profile: profileOf(r),
    estimates: estimatesOf(r),
    statements: withYearlyRevenue(
      parseStatements(timeseries),
      r.earnings?.financialsChart?.yearly ?? []
    ),
  };
  const hasAny =
    out.marketCap != null ||
    out.trailingPE != null ||
    out.earnings.length > 0 ||
    out.recommendationMean != null;
  return hasAny ? out : null;
}
