/**
 * Asset comparison maths for the symbol overview: aligns several price
 * histories by day, rebases them to % change and measures each one
 * (return, volatility, drawdown, momentum, correlation and beta against
 * the main asset).
 */

import type { HistoryPoint } from "./history";

export interface Series {
  symbol: string;
  label: string;
  points: HistoryPoint[];
}

export interface CompareRow {
  date: Date;
  [symbol: string]: number | Date;
}

export interface SeriesStats {
  symbol: string;
  label: string;
  /** % over the whole range */
  change: number;
  /** annualised volatility of daily returns, % */
  volatility: number;
  /** worst fall from a previous high, % (negative) */
  maxDrawdown: number;
  /** % over the last quarter of the range */
  momentum: number;
  /** share of days that closed up, 0–1 */
  upDays: number;
  /** correlation of daily returns with the main asset (−1…1) */
  correlation: number | null;
  /** beta against the main asset */
  beta: number | null;
}

const DAY_MS = 86_400_000;
const dayOf = (t: number) => Math.floor(t / DAY_MS);

/** Last close of each day. */
function byDay(points: HistoryPoint[]) {
  const m = new Map<number, number>();
  for (const p of points) {
    m.set(dayOf(p.t), p.c);
  }
  return m;
}

/**
 * One row per day of the main asset, every series as % change from its
 * first close in the range (missing days carry the previous close).
 */
export function alignSeries(series: Series[]): {
  rows: CompareRow[];
  closes: Record<string, number[]>;
} {
  const main = series[0];
  if (!main || main.points.length < 2) {
    return { rows: [], closes: {} };
  }
  const days = [...byDay(main.points).keys()].sort((a, b) => a - b);
  const maps = series.map((s) => byDay(s.points));
  const closes: Record<string, number[]> = {};
  series.forEach((s, i) => {
    const m = maps[i] ?? new Map<number, number>();
    // Start from the last close at or before the first day
    const before = [...m.keys()].filter((d) => d <= (days[0] ?? 0));
    let last: number | undefined = before.length
      ? m.get(Math.max(...before))
      : undefined;
    closes[s.symbol] = days.map((d) => {
      last = m.get(d) ?? last;
      return last ?? Number.NaN;
    });
  });
  const base: Record<string, number> = {};
  for (const s of series) {
    base[s.symbol] =
      closes[s.symbol]?.find((v) => Number.isFinite(v)) ?? Number.NaN;
  }
  const rows = days.map((d, i) => {
    const row: CompareRow = { date: new Date(d * DAY_MS) };
    for (const s of series) {
      const c = closes[s.symbol]?.[i] ?? Number.NaN;
      const b = base[s.symbol] ?? Number.NaN;
      row[s.symbol] =
        Number.isFinite(c) && Number.isFinite(b) && b
          ? Math.round((c / b - 1) * 10_000) / 100
          : 0;
    }
    return row;
  });
  return { rows, closes };
}

function returns(closes: number[]) {
  const out: number[] = [];
  for (let i = 1; i < closes.length; i++) {
    const a = closes[i - 1] ?? Number.NaN;
    const b = closes[i] ?? Number.NaN;
    out.push(Number.isFinite(a) && Number.isFinite(b) && a ? b / a - 1 : 0);
  }
  return out;
}

const mean = (xs: number[]) =>
  xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0;

function covariance(a: number[], b: number[]) {
  const n = Math.min(a.length, b.length);
  if (n < 3) {
    return 0;
  }
  const ma = mean(a.slice(0, n));
  const mb = mean(b.slice(0, n));
  let s = 0;
  for (let i = 0; i < n; i++) {
    s += ((a[i] ?? 0) - ma) * ((b[i] ?? 0) - mb);
  }
  return s / (n - 1);
}

/** Pearson correlation of two return series (null when too short / flat). */
export function correlation(a: number[], b: number[]) {
  const va = covariance(a, a);
  const vb = covariance(b, b);
  if (!(va && vb)) {
    return null;
  }
  return covariance(a, b) / Math.sqrt(va * vb);
}

function maxDrawdown(closes: number[]) {
  let peak = Number.NEGATIVE_INFINITY;
  let worst = 0;
  for (const c of closes) {
    if (!Number.isFinite(c)) {
      continue;
    }
    peak = Math.max(peak, c);
    worst = Math.min(worst, c / peak - 1);
  }
  return worst * 100;
}

const pct = (closes: number[], from: number) => {
  const valid = closes.filter((c) => Number.isFinite(c));
  const a = valid[from] ?? valid[0];
  const b = valid.at(-1);
  return a && b ? (b / a - 1) * 100 : 0;
};

function betaOf(i: number, mainVar: number, main: number[], r: number[]) {
  if (i === 0) {
    return 1;
  }
  return mainVar ? covariance(main, r) / mainVar : null;
}

/** Stats of every series; correlation / beta against the first one. */
export function compareStats(
  series: Series[],
  closes: Record<string, number[]>
): SeriesStats[] {
  const mainReturns = returns(closes[series[0]?.symbol ?? ""] ?? []);
  const mainVar = covariance(mainReturns, mainReturns);
  return series.map((s, i) => {
    const c = closes[s.symbol] ?? [];
    const r = returns(c);
    const valid = c.filter((x) => Number.isFinite(x)).length;
    return {
      symbol: s.symbol,
      label: s.label,
      change: pct(c, 0),
      volatility: Math.sqrt(covariance(r, r)) * Math.sqrt(252) * 100,
      maxDrawdown: maxDrawdown(c),
      momentum: pct(c, Math.floor(valid * 0.75)),
      upDays: r.length ? r.filter((x) => x > 0).length / r.length : 0,
      correlation: i === 0 ? 1 : correlation(mainReturns, r),
      beta: betaOf(i, mainVar, mainReturns, r),
    };
  });
}

/** Correlation of every pair (same order as `series`). */
export function correlationMatrix(
  series: Series[],
  closes: Record<string, number[]>
): (number | null)[][] {
  const rs = series.map((s) => returns(closes[s.symbol] ?? []));
  return rs.map((a, i) => rs.map((b, j) => (i === j ? 1 : correlation(a, b))));
}

/**
 * 0–100 scores per metric, relative to the assets being compared (best =
 * 100), for the radar chart. Lower volatility / drawdown score higher.
 */
export function radarScores(stats: SeriesStats[]) {
  const scale = (vals: number[], higherIsBetter: boolean) => {
    const lo = Math.min(...vals);
    const hi = Math.max(...vals);
    return vals.map((v) => {
      if (hi === lo) {
        return 70;
      }
      const t = (v - lo) / (hi - lo);
      return Math.round(20 + 80 * (higherIsBetter ? t : 1 - t));
    });
  };
  const ret = scale(
    stats.map((s) => s.change),
    true
  );
  const calm = scale(
    stats.map((s) => s.volatility),
    false
  );
  const hold = scale(
    stats.map((s) => s.maxDrawdown),
    true
  );
  const mom = scale(
    stats.map((s) => s.momentum),
    true
  );
  const up = scale(
    stats.map((s) => s.upDays),
    true
  );
  return stats.map((_, i) => ({
    retorno: ret[i] ?? 0,
    estabilidade: calm[i] ?? 0,
    resistencia: hold[i] ?? 0,
    momento: mom[i] ?? 0,
    altas: up[i] ?? 0,
  }));
}
