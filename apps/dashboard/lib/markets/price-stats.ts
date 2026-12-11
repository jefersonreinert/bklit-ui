import type { HistoryPoint } from "./history";

/**
 * Statistics of any asset from one year of daily candles (indices, forex,
 * crypto, stocks): returns per period and per month, volatility, ranges,
 * up/down days, drawdown and moving averages.
 */

export interface PeriodReturn {
  label: string;
  pct: number;
}

export interface MonthStat {
  /** "jan", "fev"… */
  label: string;
  /** change of the month in % */
  pct: number;
  /** average daily range (high − low) / close, in % */
  range: number;
}

export interface PriceStats {
  returns: PeriodReturn[];
  months: MonthStat[];
  /** annualized volatility of daily returns, % */
  volatility: number;
  /** average true range of the last 14 days (price units) */
  atr: number;
  /** average daily range, % */
  avgRange: number;
  /** price position inside the 52-week low–high, 0–100 */
  rangePos: number;
  high: number;
  low: number;
  /** % below the 52-week high (≤ 0) */
  fromHigh: number;
  /** % above the 52-week low (≥ 0) */
  fromLow: number;
  /** largest fall from a peak during the year, % (≤ 0) */
  maxDrawdown: number;
  upDays: number;
  downDays: number;
  bestDay: { pct: number; t: number };
  worstDay: { pct: number; t: number };
  /** % distance of the price from SMA 20 / 50 / 200 (null: not enough days) */
  sma: { n: number; value: number; pct: number }[];
}

const pctChange = (from: number, to: number) =>
  from ? ((to - from) / from) * 100 : 0;

function periodReturns(pts: HistoryPoint[], price: number): PeriodReturn[] {
  const back = (n: number) => pts[Math.max(0, pts.length - 1 - n)]?.c ?? 0;
  const year = new Date().getFullYear();
  const ytdStart = pts.find((p) => new Date(p.t).getFullYear() === year);
  const out: PeriodReturn[] = [
    { label: "1 semana", pct: pctChange(back(5), price) },
    { label: "1 mês", pct: pctChange(back(21), price) },
    { label: "3 meses", pct: pctChange(back(63), price) },
    { label: "6 meses", pct: pctChange(back(126), price) },
  ];
  if (ytdStart) {
    out.push({ label: "No ano", pct: pctChange(ytdStart.c, price) });
  }
  out.push({ label: "1 ano", pct: pctChange(pts[0]?.c ?? 0, price) });
  return out;
}

function monthStats(pts: HistoryPoint[], locale: string): MonthStat[] {
  const groups = new Map<string, HistoryPoint[]>();
  for (const p of pts) {
    const d = new Date(p.t);
    const key = `${d.getFullYear()}-${String(d.getMonth()).padStart(2, "0")}`;
    const g = groups.get(key);
    if (g) {
      g.push(p);
    } else {
      groups.set(key, [p]);
    }
  }
  const keys = [...groups.keys()].sort();
  const out: MonthStat[] = [];
  let prevClose: number | null = null;
  for (const k of keys) {
    const g = groups.get(k) ?? [];
    const first = g[0];
    const last = g.at(-1);
    if (!(first && last)) {
      continue;
    }
    const open = prevClose ?? first.o ?? first.c;
    const range =
      g.reduce((s, p) => s + (p.c ? (p.h - p.l) / p.c : 0), 0) / g.length;
    out.push({
      label: new Date(first.t)
        .toLocaleDateString(locale, { month: "short" })
        .replace(".", ""),
      pct: pctChange(open, last.c),
      range: range * 100,
    });
    prevClose = last.c;
  }
  return out.slice(-12);
}

function sma(pts: HistoryPoint[], n: number) {
  if (pts.length < n) {
    return null;
  }
  let s = 0;
  for (let i = pts.length - n; i < pts.length; i++) {
    s += pts[i]?.c ?? 0;
  }
  return s / n;
}

export function priceStats(
  pts: HistoryPoint[],
  price: number | null,
  locale: string
): PriceStats | null {
  const clean = pts.filter((p) => p.c > 0 && p.h > 0 && p.l > 0);
  if (clean.length < 30) {
    return null;
  }
  const now = price ?? clean.at(-1)?.c ?? 0;
  const daily: { pct: number; t: number }[] = [];
  let logSum = 0;
  let logSq = 0;
  for (let i = 1; i < clean.length; i++) {
    const a = clean[i - 1] as HistoryPoint;
    const b = clean[i] as HistoryPoint;
    daily.push({ pct: pctChange(a.c, b.c), t: b.t });
    const lr = Math.log(b.c / a.c);
    logSum += lr;
    logSq += lr * lr;
  }
  const n = daily.length;
  const mean = logSum / n;
  const volatility =
    Math.sqrt(Math.max(0, logSq / n - mean * mean)) * Math.sqrt(252) * 100;
  // ATR(14)
  let trSum = 0;
  const last14 = clean.slice(-15);
  for (let i = 1; i < last14.length; i++) {
    const p = last14[i] as HistoryPoint;
    const prev = (last14[i - 1] as HistoryPoint).c;
    trSum += Math.max(p.h - p.l, Math.abs(p.h - prev), Math.abs(p.l - prev));
  }
  const atr = trSum / Math.max(1, last14.length - 1);
  const avgRange =
    (clean.reduce((s, p) => s + (p.h - p.l) / p.c, 0) / clean.length) * 100;
  const high = Math.max(...clean.map((p) => p.h), now);
  const low = Math.min(...clean.map((p) => p.l), now);
  let peak = clean[0]?.c ?? 0;
  let maxDrawdown = 0;
  for (const p of clean) {
    peak = Math.max(peak, p.c);
    maxDrawdown = Math.min(maxDrawdown, pctChange(peak, p.c));
  }
  const sorted = [...daily].sort((a, b) => a.pct - b.pct);
  return {
    returns: periodReturns(clean, now),
    months: monthStats(clean, locale),
    volatility,
    atr,
    avgRange,
    rangePos: high > low ? ((now - low) / (high - low)) * 100 : 50,
    high,
    low,
    fromHigh: pctChange(high, now),
    fromLow: pctChange(low, now),
    maxDrawdown,
    upDays: daily.filter((d) => d.pct > 0).length,
    downDays: daily.filter((d) => d.pct < 0).length,
    bestDay: sorted.at(-1) ?? { pct: 0, t: 0 },
    worstDay: sorted[0] ?? { pct: 0, t: 0 },
    sma: [20, 50, 200]
      .map((k) => {
        const v = sma(clean, k);
        return v ? { n: k, value: v, pct: pctChange(v, now) } : null;
      })
      .filter((x): x is { n: number; value: number; pct: number } => !!x),
  };
}
