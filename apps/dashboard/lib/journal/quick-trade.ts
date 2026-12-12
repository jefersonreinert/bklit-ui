"use client";

import { useSyncExternalStore } from "react";
import type { OrderType, Side } from "./lot";

/**
 * Trading from the chart and the overview: the chart settings "Trading" tab
 * (buy/sell buttons, one-click, sound, positions, P&L), the order being
 * prepared (side, type, prices dragged on the chart) and the lines the
 * chart draws (the order preview and the open positions / pending orders).
 * One small store so the chart, the order sheet and the buttons agree.
 */

export interface TradeUi {
  /** Buy/sell buttons on the chart */
  buttons: boolean;
  /** Send without the second confirmation tap */
  oneClick: boolean;
  sound: boolean;
  /** Lines of open positions and pending orders */
  positions: boolean;
  /** Profit / loss in money on those lines */
  pnl: boolean;
}

export interface Draft {
  /** Order sheet open on the chart */
  open: boolean;
  side: Side;
  type: OrderType;
  pendingPrice: number;
  slPrice: number;
  tpPrice: number;
  /** Bumped when the stop / target is dragged on the chart (→ price mode) */
  slDragged: number;
  tpDragged: number;
}

/** A horizontal line on the chart. */
export interface TradeLine {
  id: string;
  /** "entry" of the order preview, "sl" / "tp" (preview or a position) */
  role: "entry" | "sl" | "tp" | "position" | "order";
  price: number;
  label: string;
  /** Money at this price (P&L of a position, risk / reward of the preview) */
  money?: string;
  draggable: boolean;
  /** Position / pending order ticket (its SL/TP lines can be moved) */
  ticket?: string;
}

export interface ChartTrade {
  /** App symbol of the chart the lines belong to */
  chartSymbol: string;
  lines: TradeLine[];
  digits: number;
  /** Live bid/ask (a dragged entry becomes a limit or stop order) */
  market: { bid: number; ask: number } | null;
}

/** A position's SL/TP moved on the chart, waiting for confirmation. */
export interface PendingModify {
  ticket: string;
  symbol: string;
  sl: number;
  tp: number;
  what: "sl" | "tp";
}

interface State {
  ui: TradeUi;
  draft: Draft;
  chart: ChartTrade | null;
  modify: PendingModify | null;
}

const UI_KEY = "cb:trade:ui";
const DEFAULT_UI: TradeUi = {
  buttons: true,
  oneClick: false,
  sound: true,
  positions: true,
  pnl: true,
};
const DEFAULT_DRAFT: Draft = {
  open: false,
  side: "buy",
  type: "market",
  pendingPrice: 0,
  slPrice: 0,
  tpPrice: 0,
  slDragged: 0,
  tpDragged: 0,
};

function loadUi(): TradeUi {
  if (typeof window === "undefined") {
    return DEFAULT_UI;
  }
  try {
    const raw = localStorage.getItem(UI_KEY);
    return raw ? { ...DEFAULT_UI, ...JSON.parse(raw) } : DEFAULT_UI;
  } catch {
    return DEFAULT_UI;
  }
}

let state: State = {
  ui: DEFAULT_UI,
  draft: DEFAULT_DRAFT,
  chart: null,
  modify: null,
};
let uiLoaded = false;
const listeners = new Set<() => void>();

function emit(next: Partial<State>) {
  state = { ...state, ...next };
  for (const l of listeners) {
    l();
  }
}

function subscribe(l: () => void) {
  if (!uiLoaded) {
    uiLoaded = true;
    state = { ...state, ui: loadUi() };
  }
  listeners.add(l);
  return () => listeners.delete(l);
}

const server = () => state;

function useSlice<T>(pick: (s: State) => T): T {
  return useSyncExternalStore(
    subscribe,
    () => pick(state),
    () => pick(server())
  );
}

export const useTradeUi = () => useSlice((s) => s.ui);
export const useDraft = () => useSlice((s) => s.draft);
export const useChartTrade = () => useSlice((s) => s.chart);
export const usePendingModify = () => useSlice((s) => s.modify);

export function setTradeUi(patch: Partial<TradeUi>) {
  const ui = { ...state.ui, ...patch };
  try {
    localStorage.setItem(UI_KEY, JSON.stringify(ui));
  } catch {
    // private mode: keep it for this session only
  }
  emit({ ui });
}

export function setDraft(patch: Partial<Draft>) {
  emit({ draft: { ...state.draft, ...patch } });
}

/** Open the order sheet on the chart with a side (overview / chart buttons). */
export function openOrder(side: Side) {
  emit({
    draft: { ...DEFAULT_DRAFT, open: true, side },
  });
}

export function closeOrder() {
  emit({ draft: { ...state.draft, open: false } });
}

export function setChartTrade(chart: ChartTrade | null) {
  emit({ chart });
}

export function setPendingModify(modify: PendingModify | null) {
  emit({ modify });
}

/**
 * A line dragged to `price`: preview lines change the order being prepared
 * (the entry turns the order into a limit or stop one, by the side of the
 * market), position lines ask to move that position's SL/TP.
 */
export function dragLine(
  line: TradeLine,
  price: number,
  market: { bid: number; ask: number } | null
) {
  const d = state.draft;
  if (line.ticket && (line.role === "sl" || line.role === "tp")) {
    const pos = state.chart?.lines.filter((l) => l.ticket === line.ticket);
    const other = pos?.find(
      (l) => l.role === (line.role === "sl" ? "tp" : "sl")
    );
    emit({
      modify: {
        ticket: line.ticket,
        symbol: state.chart?.chartSymbol ?? "",
        sl: line.role === "sl" ? price : (other?.price ?? 0),
        tp: line.role === "tp" ? price : (other?.price ?? 0),
        what: line.role,
      },
    });
    return;
  }
  if (line.role === "sl") {
    setDraft({ slPrice: price, slDragged: d.slDragged + 1 });
  } else if (line.role === "tp") {
    setDraft({ tpPrice: price, tpDragged: d.tpDragged + 1 });
  } else if (line.role === "entry" && market) {
    const buy = d.side === "buy";
    const ref = buy ? market.ask : market.bid;
    const below = price < ref;
    // Buy below the market = limit, above = stop; the reverse for a sale
    const type: OrderType = buy === below ? "limit" : "stop";
    setDraft({ type, pendingPrice: price });
  }
}

/** Short "ding" for a filled order (Web Audio, no file). */
export function playFill() {
  if (!state.ui.sound || typeof window === "undefined") {
    return;
  }
  try {
    const ctx = new AudioContext();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = "sine";
    osc.frequency.setValueAtTime(880, ctx.currentTime);
    osc.frequency.setValueAtTime(1320, ctx.currentTime + 0.08);
    gain.gain.setValueAtTime(0.0001, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.25, ctx.currentTime + 0.01);
    gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + 0.35);
    osc.connect(gain).connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.4);
    osc.onended = () => ctx.close();
  } catch {
    // no audio
  }
}
