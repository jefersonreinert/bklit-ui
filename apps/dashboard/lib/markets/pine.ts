"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import type { Candle } from "@/components/pages/trading/mt5/engine/ChartEngine";
import { type PineResult, toPineResult } from "./pine-result";
import { type PineScript, updateTrading, useTrading } from "./trading";

/**
 * Pine Script® indicators on the chart, run by PineTS (LuxAlgo, AGPL-3.0)
 * in the browser. The runtime (~800 KB) loads only when a script runs.
 * Scripts are saved on the device with the rest of the chart (trading.ts).
 */

export type { PineScript } from "./trading";

/* --------------------------------- Store --------------------------------- */

export function usePineScripts(): PineScript[] {
  return useTrading().pine ?? [];
}

/* ---------------------------------- Sync ---------------------------------- */

/** What the server keeps of a script (convex/pinescripts.ts). */
export interface RemotePine {
  sid: string;
  name: string;
  source: string;
  onChart: boolean;
  inputs: string | null;
  deleted: boolean;
  updatedAt: number;
}

type Push = (row: Omit<RemotePine, "inputs"> & { inputs?: string }) => void;
/** Set by PineSync while the chart is open with the server */
let pusher: Push | null = null;

export function setPinePusher(p: Push | null) {
  pusher = p;
}

function toRemote(s: PineScript) {
  return {
    sid: s.id,
    name: s.name,
    source: s.source,
    onChart: s.onChart,
    inputs:
      s.inputs && Object.keys(s.inputs).length > 0
        ? JSON.stringify(s.inputs)
        : undefined,
    deleted: false,
    updatedAt: s.updatedAt,
  };
}

const tombstone = (id: string, at: number) => ({
  sid: id,
  name: "",
  source: "",
  onChart: false,
  deleted: true,
  updatedAt: at,
});

function parseInputs(json: string | null): Record<string, unknown> | undefined {
  if (!json) {
    return undefined;
  }
  try {
    const v = JSON.parse(json) as unknown;
    return v && typeof v === "object"
      ? (v as Record<string, unknown>)
      : undefined;
  } catch {
    return undefined;
  }
}

/**
 * Merges the server's scripts into this device's: the newest edit wins on
 * each side; what's newer here goes up. Returns what to send.
 */
export function mergePine(
  local: PineScript[],
  deleted: Record<string, number>,
  remote: RemotePine[]
): {
  pine: PineScript[];
  deleted: Record<string, number>;
  push: ReturnType<typeof toRemote | typeof tombstone>[];
} {
  const mine = new Map(local.map((s) => [s.id, s]));
  const tombs = { ...deleted };
  const push: ReturnType<typeof toRemote | typeof tombstone>[] = [];
  const seen = new Set<string>();
  for (const r of remote) {
    seen.add(r.sid);
    const l = mine.get(r.sid);
    const t = tombs[r.sid];
    if (r.deleted) {
      if (l && l.updatedAt <= r.updatedAt) {
        mine.delete(r.sid);
      } else if (l) {
        push.push(toRemote(l));
      }
      if (t !== undefined && t <= r.updatedAt) {
        delete tombs[r.sid];
      }
      continue;
    }
    if (t !== undefined) {
      if (t >= r.updatedAt) {
        push.push(tombstone(r.sid, t));
        continue;
      }
      delete tombs[r.sid];
    }
    if (!l || r.updatedAt > l.updatedAt) {
      mine.set(r.sid, {
        id: r.sid,
        name: r.name,
        source: r.source,
        onChart: r.onChart,
        inputs: parseInputs(r.inputs),
        updatedAt: r.updatedAt,
      });
    } else if (l.updatedAt > r.updatedAt) {
      push.push(toRemote(l));
    }
  }
  for (const l of local) {
    if (!seen.has(l.id)) {
      push.push(toRemote(l));
    }
  }
  for (const [id, at] of Object.entries(tombs)) {
    if (!seen.has(id)) {
      push.push(tombstone(id, at));
    }
  }
  // Keep this device's order; new ones from elsewhere at the end
  const order = local.map((s) => s.id).filter((id) => mine.has(id));
  for (const id of mine.keys()) {
    if (!order.includes(id)) {
      order.push(id);
    }
  }
  return {
    pine: order.map((id) => mine.get(id) as PineScript),
    deleted: tombs,
    push,
  };
}

export function applyRemotePine(remote: RemotePine[]) {
  let push: ReturnType<typeof mergePine>["push"] = [];
  updateTrading((d) => {
    const m = mergePine(d.pine ?? [], d.pineDeleted ?? {}, remote);
    push = m.push;
    return { ...d, pine: m.pine, pineDeleted: m.deleted };
  });
  for (const row of push) {
    pusher?.(row);
  }
}

/* ------------------------------ Local changes ----------------------------- */

function change(id: string, fn: (s: PineScript) => PineScript) {
  let changed: PineScript | null = null;
  updateTrading((d) => ({
    ...d,
    pine: (d.pine ?? []).map((s) => {
      if (s.id !== id) {
        return s;
      }
      changed = { ...fn(s), updatedAt: Date.now() };
      return changed;
    }),
  }));
  if (changed) {
    pusher?.(toRemote(changed));
  }
}

export function savePineScript(script: PineScript) {
  const next = { ...script, updatedAt: Date.now() };
  updateTrading((d) => {
    const list = d.pine ?? [];
    const at = list.findIndex((s) => s.id === script.id);
    return {
      ...d,
      pine:
        at < 0 ? [...list, next] : list.map((s, i) => (i === at ? next : s)),
    };
  });
  pusher?.(toRemote(next));
}

export function removePineScript(id: string) {
  const at = Date.now();
  updateTrading((d) => ({
    ...d,
    pine: (d.pine ?? []).filter((s) => s.id !== id),
    pineDeleted: { ...d.pineDeleted, [id]: at },
  }));
  pusher?.(tombstone(id, at));
}

export function setPineOnChart(id: string, onChart: boolean) {
  change(id, (s) => ({ ...s, onChart }));
}

/** Input values by title; empty = back to the script's defaults */
export function setPineInputs(id: string, inputs: Record<string, unknown>) {
  change(id, (s) => ({
    ...s,
    inputs: Object.keys(inputs).length > 0 ? inputs : undefined,
  }));
}

export function newPineScript(name: string, source: string): PineScript {
  return {
    id: crypto.randomUUID(),
    name,
    source,
    onChart: false,
    updatedAt: Date.now(),
  };
}

/** Title from `indicator("...")`, for naming a script after its code. */
const TITLE = /\b(?:indicator|strategy|library)\s*\(\s*(["'])(.*?)\1/;
const ERROR_AT = /\bat (\d+):(\d+)/;

export function pineTitle(source: string): string | null {
  const m = source.match(TITLE);
  return m ? (m[2] ?? null) : null;
}

/* -------------------------------- Templates ------------------------------- */

export const PINE_BLANK = `//@version=6
indicator("Meu indicador", overlay=true)

len = input.int(20, "Período")
plot(ta.sma(close, len), "Média", color.blue, 2)
`;

export const PINE_TEMPLATES: { name: string; source: string }[] = [
  {
    name: "Média móvel simples (SMA)",
    source: `//@version=6
indicator("SMA", overlay=true)
len = input.int(20, "Período")
plot(ta.sma(close, len), "SMA", color.blue, 2)
`,
  },
  {
    name: "Média móvel exponencial (EMA)",
    source: `//@version=6
indicator("EMA", overlay=true)
len = input.int(21, "Período")
plot(ta.ema(close, len), "EMA", color.orange, 2)
`,
  },
  {
    name: "Cruzamento de médias",
    source: `//@version=6
indicator("Cruzamento de médias", overlay=true)
fastLen = input.int(9, "Rápida", minval=1)
slowLen = input.int(21, "Lenta", minval=1)
fast = ta.ema(close, fastLen)
slow = ta.ema(close, slowLen)
plot(fast, "Rápida", color.teal, 2)
plot(slow, "Lenta", color.red, 2)
plotshape(ta.crossover(fast, slow), "Compra", shape.triangleup, location.belowbar, color.teal)
plotshape(ta.crossunder(fast, slow), "Venda", shape.triangledown, location.abovebar, color.red)
`,
  },
  {
    name: "Bandas de Bollinger",
    source: `//@version=6
indicator("Bollinger", overlay=true)
len = input.int(20, "Período")
mult = input.float(2.0, "Desvio")
basis = ta.sma(close, len)
dev = mult * ta.stdev(close, len)
plot(basis, "Base", color.orange)
plot(basis + dev, "Superior", color.blue)
plot(basis - dev, "Inferior", color.blue)
`,
  },
  {
    name: "Canal de Donchian",
    source: `//@version=6
indicator("Donchian", overlay=true)
len = input.int(20, "Período")
upper = ta.highest(high, len)
lower = ta.lowest(low, len)
plot(upper, "Superior", color.teal)
plot(math.avg(upper, lower), "Meio", color.orange)
plot(lower, "Inferior", color.teal)
`,
  },
  {
    name: "RSI",
    source: `//@version=6
indicator("RSI", overlay=false)
len = input.int(14, "Período")
plot(ta.rsi(close, len), "RSI", color.purple, 2)
hline(70, "Sobrecompra", color.red)
hline(30, "Sobrevenda", color.green)
`,
  },
  {
    name: "MACD",
    source: `//@version=6
indicator("MACD", overlay=false)
fastLen = input.int(12, "Rápida", minval=1)
slowLen = input.int(26, "Lenta", minval=1)
signalLen = input.int(9, "Sinal", minval=1)
[macdLine, signalLine, hist] = ta.macd(close, fastLen, slowLen, signalLen)
plot(hist, "Histograma", hist >= 0 ? color.teal : color.red, style=plot.style_histogram)
plot(macdLine, "MACD", color.blue, 2)
plot(signalLine, "Sinal", color.orange, 2)
hline(0, "Zero", color.gray)
`,
  },
  {
    name: "Estocástico",
    source: `//@version=6
indicator("Estocástico", overlay=false)
kLen = input.int(14, "%K período", minval=1)
kSmooth = input.int(3, "%K suavização", minval=1)
dLen = input.int(3, "%D período", minval=1)
k = ta.sma(ta.stoch(close, high, low, kLen), kSmooth)
d = ta.sma(k, dLen)
plot(k, "%K", color.blue, 2)
plot(d, "%D", color.orange, 2)
hline(80, "Alto", color.red)
hline(20, "Baixo", color.green)
`,
  },
  {
    name: "ATR",
    source: `//@version=6
indicator("ATR", overlay=false)
len = input.int(14, "Período", minval=1)
plot(ta.atr(len), "ATR", color.red, 2)
`,
  },
];

/* --------------------------------- Runtime -------------------------------- */

export type {
  PineBox,
  PineCandles,
  PineDrawings,
  PineFill,
  PineLabel,
  PineLine,
  PineLinefill,
  PinePlot,
  PinePlotStyle,
  PinePolyline,
  PineResult,
  PineTable,
  PineTableCell,
} from "./pine-result";

export interface PineError {
  message: string;
  line?: number;
  col?: number;
}

/** Bars given to a script: plenty for any lookback, quick to run. */
const MAX_BARS = 2000;

type PineModule = typeof import("pinets");
let runtime: Promise<PineModule> | null = null;
const loadRuntime = () => {
  runtime ??= import("pinets");
  return runtime;
};

const IMPORTS = /^\s*import\s+([\w-]+\/[\w-]+\/\d+)/gm;

export function pineErrorOf(e: unknown): PineError {
  const raw = e instanceof Error ? e.message : String(e);
  if (raw.includes("no import resolver")) {
    const libs = [...raw.matchAll(/"([^"]+\/[^"]+\/\d+)"/g)].map((m) => m[1]);
    return {
      message: `Este script usa bibliotecas publicadas no TradingView (${libs.join(", ") || "import"}). O código delas fica nos servidores do TradingView e ainda não pode ser carregado aqui.`,
    };
  }
  const message = raw;
  const at = message.match(ERROR_AT);
  return at
    ? { message, line: Number(at[1]), col: Number(at[2]) }
    : { message };
}

/** request.* that read data only TradingView has */
const TV_ONLY: [RegExp, string][] = [
  [
    /\brequest\.seed\s*\(/,
    "request.seed: dados (Pine Seeds) que só existem no TradingView; aqui chegam vazios.",
  ],
  [
    /\brequest\.financial\s*\(/,
    "request.financial: dados financeiros do TradingView; aqui chegam vazios.",
  ],
  [
    /\brequest\.economic\s*\(/,
    "request.economic: dados econômicos do TradingView; aqui chegam vazios.",
  ],
  [
    /\brequest\.quandl\s*\(/,
    "request.quandl: fonte do TradingView; aqui chega vazia.",
  ],
  [
    /\brequest\.(dividends|earnings|splits)\s*\(/,
    "request.dividends/earnings/splits: eventos corporativos do TradingView; aqui chegam vazios.",
  ],
  [
    /\brequest\.security(_lower_tf)?\s*\(/,
    "request.security: outro ativo ou tempo gráfico ainda não é carregado aqui (próxima fase).",
  ],
  [/\bvolume\b/, "volume: as velas deste gráfico não trazem volume (fica 0)."],
];

/**
 * Parts of the script that won't behave as on TradingView here, in plain
 * words for the editor's console.
 */
export function pineWarnings(source: string): string[] {
  const code = source.replace(/\/\/[^\n]*/g, "");
  const out = TV_ONLY.filter(([re]) => re.test(code)).map(([, msg]) => msg);
  const libs = [...code.matchAll(IMPORTS)].map((m) => m[1]);
  if (libs.length > 0) {
    out.unshift(
      `import ${libs.join(", ")}: bibliotecas do TradingView ainda não podem ser carregadas aqui.`
    );
  }
  return out;
}

/**
 * Compiles and runs a script on the candles. Values come back aligned to
 * the candles passed in (older ones beyond MAX_BARS get null).
 */
export async function runPine(
  source: string,
  candles: Candle[],
  inputs?: Record<string, unknown>
): Promise<PineResult> {
  const { PineTS, Indicator } = await loadRuntime();
  const from = Math.max(0, candles.length - MAX_BARS);
  const bars = candles.slice(from).map((c, i, all) => ({
    open: c.open,
    high: c.high,
    low: c.low,
    close: c.close,
    volume: (c as Candle & { volume?: number }).volume ?? 0,
    openTime: c.time,
    closeTime: (all[i + 1]?.time ?? c.time + 60_000) - 1,
  }));
  // biome-ignore lint/suspicious/noExplicitAny: PineTS result is untyped
  const ctx: any = await new PineTS(bars).run(
    new Indicator(source, inputs ? { ...inputs } : undefined)
  );
  return toPineResult(
    ctx.plots ?? {},
    ctx.indicator ?? {},
    candles.map((c) => c.time),
    from
  );
}

export type PineInput = import("pinets").IPineInput;

/** The script's `input.*` declarations (empty if it doesn't compile). */
export async function pineInputs(source: string): Promise<PineInput[]> {
  const { Indicator } = await loadRuntime();
  try {
    return new Indicator(source).getInputsMeta();
  } catch {
    return [];
  }
}

export interface PineOutput {
  script: PineScript;
  result: PineResult | null;
  error: PineError | null;
}

/**
 * Runs the scripts on the chart again when the candles change (at most
 * once a second while a live feed ticks).
 */
export function usePineOutputs(candles: Candle[]): PineOutput[] {
  const scripts = usePineScripts();
  const active = useMemo(() => scripts.filter((s) => s.onChart), [scripts]);
  const [outputs, setOutputs] = useState<PineOutput[]>([]);
  const last = candles.at(-1);
  const key = `${candles.length}:${candles[0]?.time}:${last?.time}:${last?.close}`;
  const latest = useRef({ candles, active });
  latest.current = { candles, active };
  const state = useRef({ running: false, pending: false, mounted: true });

  useEffect(() => {
    state.current.mounted = true;
    return () => {
      state.current.mounted = false;
    };
  }, []);

  // biome-ignore lint/correctness/useExhaustiveDependencies: key stands for the candles
  useEffect(() => {
    const st = state.current;
    st.pending = true;
    if (st.running) {
      return;
    }
    st.running = true;
    (async () => {
      while (st.pending && st.mounted) {
        st.pending = false;
        const { candles: data, active: list } = latest.current;
        if (list.length === 0 || data.length === 0) {
          // Same array when already empty: a new [] re-rendered the chart,
          // which ran this effect again ("Maximum update depth exceeded")
          setOutputs((prev) => (prev.length === 0 ? prev : []));
          continue;
        }
        const next: PineOutput[] = [];
        for (const script of list) {
          try {
            next.push({
              script,
              result: await runPine(script.source, data, script.inputs),
              error: null,
            });
          } catch (e) {
            next.push({ script, result: null, error: pineErrorOf(e) });
          }
        }
        if (st.mounted) {
          setOutputs(next);
        }
        // Live feeds tick often: at most one run a second
        await new Promise((r) => setTimeout(r, 1000));
      }
      st.running = false;
    })();
  }, [active, key]);

  return outputs;
}
