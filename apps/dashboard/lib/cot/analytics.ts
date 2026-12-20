import type { CotInstrument } from "./instruments";
import type { CotWeek } from "./reports";

/**
 * COT processing: per trader group, the net position and what it means —
 * COT index (where the net sits in its range), z-score, changes, streaks,
 * flips, extremes and plain-language readings. Pure functions.
 */

export type Sentiment =
  | "Strong Bullish"
  | "Bullish"
  | "Neutral"
  | "Bearish"
  | "Strong Bearish";

export const SENTIMENT_LABEL: Record<Sentiment, string> = {
  "Strong Bullish": "Muito comprado",
  Bullish: "Comprado",
  Neutral: "Neutro",
  Bearish: "Vendido",
  "Strong Bearish": "Muito vendido",
};

/** The COT EA rule: net as a share of open interest. */
export function sentiment(net: number, oi: number): Sentiment {
  if (oi <= 0) {
    return "Neutral";
  }
  const pct = (net / oi) * 100;
  if (pct > 15) {
    return "Strong Bullish";
  }
  if (pct > 5) {
    return "Bullish";
  }
  if (pct < -15) {
    return "Strong Bearish";
  }
  if (pct < -5) {
    return "Bearish";
  }
  return "Neutral";
}

export const net = (w: CotWeek, g: number) => (w.l[g] ?? 0) - (w.s[g] ?? 0);

export const netSeries = (weeks: CotWeek[], g: number) =>
  weeks.map((w) => net(w, g));

/** 0 = lowest net of the last `n` weeks, 100 = highest. */
export function cotIndex(values: number[], n: number): number | null {
  const last = values.slice(-n);
  if (last.length < Math.min(10, n)) {
    return null;
  }
  const min = Math.min(...last);
  const max = Math.max(...last);
  const now = last.at(-1) ?? 0;
  return max === min ? 50 : ((now - min) / (max - min)) * 100;
}

/** COT index at every week (window of `n` weeks ending there). */
export function indexSeries(values: number[], n: number): (number | null)[] {
  return values.map((_, i) => cotIndex(values.slice(0, i + 1), n));
}

export function zScore(values: number[], n: number): number | null {
  const last = values.slice(-n);
  if (last.length < 10) {
    return null;
  }
  const mean = last.reduce((a, b) => a + b, 0) / last.length;
  const sd = Math.sqrt(
    last.reduce((a, b) => a + (b - mean) ** 2, 0) / last.length
  );
  return sd === 0 ? 0 : ((last.at(-1) ?? 0) - mean) / sd;
}

const changeOver = (values: number[], k: number) =>
  values.length > k
    ? (values.at(-1) ?? 0) - (values[values.length - 1 - k] ?? 0)
    : 0;

/** Weeks in a row the net moved the same way (+ up, − down). */
export function streak(values: number[]): number {
  let n = 0;
  for (let i = values.length - 1; i > 0; i--) {
    const d = (values[i] ?? 0) - (values[i - 1] ?? 0);
    if (d === 0) {
      break;
    }
    if (n === 0) {
      n = d > 0 ? 1 : -1;
    } else if (d > 0 === n > 0) {
      n += n > 0 ? 1 : -1;
    } else {
      break;
    }
  }
  return n;
}

/** Weeks since the net changed sign (null: not in the data). */
export function flipAgo(values: number[]): number | null {
  const now = Math.sign(values.at(-1) ?? 0);
  for (let i = values.length - 2; i >= 0; i--) {
    if (Math.sign(values[i] ?? 0) !== now) {
      return values.length - 1 - i - 1;
    }
  }
  return null;
}

export interface GroupStats {
  date: number;
  long: number;
  short: number;
  net: number;
  chg1: number;
  chg4: number;
  chg13: number;
  oi: number;
  oiChg4: number;
  /** net ÷ open interest, % */
  pctOi: number;
  /** long ÷ (long + short), % */
  longPct: number;
  idx26: number | null;
  idx52: number | null;
  idx156: number | null;
  z52: number | null;
  streak: number;
  flipAgo: number | null;
  /** weekly change ÷ its usual size (52 weeks) */
  shock: number | null;
  sentiment: Sentiment;
  extreme: "long" | "short" | null;
}

export function groupStats(weeks: CotWeek[], g: number): GroupStats | null {
  const w = weeks.at(-1);
  if (!w) {
    return null;
  }
  const v = netSeries(weeks, g);
  const n = v.at(-1) ?? 0;
  const long = w.l[g] ?? 0;
  const short = w.s[g] ?? 0;
  const diffs = v.slice(-53).map((x, i, a) => (i ? x - (a[i - 1] ?? 0) : 0));
  diffs.shift();
  const sd = Math.sqrt(
    diffs.reduce((a, b) => a + b * b, 0) / Math.max(1, diffs.length)
  );
  const idx156 = cotIndex(v, 156);
  const oiPrev = weeks[weeks.length - 5]?.oi;
  return {
    date: w.t,
    long,
    short,
    net: n,
    chg1: changeOver(v, 1),
    chg4: changeOver(v, 4),
    chg13: changeOver(v, 13),
    oi: w.oi,
    oiChg4: oiPrev ? ((w.oi - oiPrev) / oiPrev) * 100 : 0,
    pctOi: w.oi > 0 ? (n / w.oi) * 100 : 0,
    longPct: long + short > 0 ? (long / (long + short)) * 100 : 50,
    idx26: cotIndex(v, 26),
    idx52: cotIndex(v, 52),
    idx156,
    z52: zScore(v, 52),
    streak: streak(v),
    flipAgo: flipAgo(v),
    shock: sd > 0 && diffs.length > 10 ? changeOver(v, 1) / sd : null,
    sentiment: sentiment(n, w.oi),
    extreme:
      idx156 === null ? null : idx156 >= 90 ? "long" : idx156 <= 10 ? "short" : null,
  };
}

export type Tone = "up" | "down" | "neutral" | "warn";

export interface Insight {
  tone: Tone;
  title: string;
  text: string;
}

const fmt = (n: number) =>
  Math.abs(Math.round(n)).toLocaleString("pt-BR");

/**
 * Plain-language readings of a market: specs = the speculator group,
 * hedge = the hedger group, small = small traders (optional).
 */
export function insights(
  inst: CotInstrument,
  specs: GroupStats,
  specsName: string,
  hedge: GroupStats | null,
  small: GroupStats | null
): Insight[] {
  const out: Insight[] = [];
  const side = specs.net >= 0 ? "comprados" : "vendidos";
  out.push({
    tone: specs.net >= 0 ? "up" : "down",
    title: `${specsName}: ${side} em ${fmt(specs.net)} contratos`,
    text: `São ${Math.abs(specs.pctOi).toFixed(1)}% dos contratos em aberto. ${
      specs.chg1 === 0
        ? "Sem mudança na semana."
        : `Na semana ${specs.chg1 > 0 ? "aumentaram as compras" : "aumentaram as vendas"} em ${fmt(specs.chg1)} contratos.`
    }`,
  });
  if (specs.extreme) {
    out.push({
      tone: "warn",
      title:
        specs.extreme === "long"
          ? "Extremo comprado (3 anos)"
          : "Extremo vendido (3 anos)",
      text: `O líquido está ${
        specs.extreme === "long" ? "entre os 10% mais altos" : "entre os 10% mais baixos"
      } dos últimos 3 anos. Extremos costumam anteceder reversões quando o preço para de confirmar a direção.`,
    });
  }
  if (specs.flipAgo !== null && specs.flipAgo <= 4) {
    out.push({
      tone: specs.net >= 0 ? "up" : "down",
      title: "Virada de posição",
      text: `${specsName} passaram para ${side} ${
        specs.flipAgo === 0 ? "nesta semana" : `há ${specs.flipAgo + 1} semanas`
      }.`,
    });
  }
  if (Math.abs(specs.streak) >= 3) {
    out.push({
      tone: specs.streak > 0 ? "up" : "down",
      title: `${Math.abs(specs.streak)} semanas seguidas ${specs.streak > 0 ? "comprando" : "vendendo"}`,
      text: `Em 4 semanas o líquido mudou ${specs.chg4 > 0 ? "+" : "−"}${fmt(specs.chg4)} contratos.`,
    });
  }
  if (specs.shock !== null && Math.abs(specs.shock) >= 2) {
    out.push({
      tone: "warn",
      title: "Movimento forte na semana",
      text: `A variação semanal foi ${Math.abs(specs.shock).toFixed(1)}× maior que o normal do último ano.`,
    });
  }
  if (specs.oiChg4 > 5 && Math.sign(specs.chg4) === Math.sign(specs.net)) {
    out.push({
      tone: specs.net >= 0 ? "up" : "down",
      title: "Dinheiro novo entrando",
      text: `Contratos em aberto subiram ${specs.oiChg4.toFixed(1)}% em 4 semanas junto com a posição dos especuladores: a tendência ganha força.`,
    });
  } else if (specs.oiChg4 < -5) {
    out.push({
      tone: "neutral",
      title: "Mercado esvaziando",
      text: `Contratos em aberto caíram ${Math.abs(specs.oiChg4).toFixed(1)}% em 4 semanas: posições sendo encerradas.`,
    });
  }
  if (hedge?.extreme && hedge.extreme !== specs.extreme) {
    out.push({
      tone: hedge.extreme === "long" ? "up" : "down",
      title: `Hedgers no extremo ${hedge.extreme === "long" ? "comprado" : "vendido"}`,
      text: "Comerciais costumam acertar nos extremos: quando eles chegam ao limite do intervalo de 3 anos, o preço tende a virar a favor deles.",
    });
  }
  if (small?.extreme && specs.extreme && small.extreme === specs.extreme) {
    out.push({
      tone: "warn",
      title: "Varejo do mesmo lado",
      text: "Pequenos operadores estão no mesmo extremo dos especuladores: posição lotada.",
    });
  }
  if (inst.inverse) {
    out.push({
      tone: "neutral",
      title: `${inst.ticker} é cotado ao contrário`,
      text: `Especuladores comprados em ${inst.key} pesam para baixo em ${inst.ticker}.`,
    });
  }
  return out;
}
