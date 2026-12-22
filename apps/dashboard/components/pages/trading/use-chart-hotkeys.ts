"use client";

import { type CustomHotkey, useScopeHotkeys } from "@/lib/hotkeys";
import type { Side } from "@/lib/journal/lot";
import { closeOrder, openOrder, setDraft } from "@/lib/journal/quick-trade";
import { chartCommand } from "@/lib/markets/chart-commands";
import { parseTimeframe } from "@/lib/markets/timeframe";
import { setTimeframe, TIMEFRAMES } from "@/lib/markets/trading";
import { copyDrawing } from "./chart-context-menu";
import { toast } from "./chart-menus";
import type { Drawing, DrawToolType } from "./mt5/tv/drawing-engine";
import { createAlert } from "./price-alerts";
import { TOOLS, toolLabel } from "./trading-tools";

/**
 * Every keyboard command of the Gráficos tab (lib/hotkeys-core, scope
 * "charts"), on the keys set in Configurações → Atalhos de teclado, plus the
 * shortcuts the team created (open a symbol, an interval, a tool).
 */

const FAR = 30;
const DIGITS = /^\d+$/;
const DAY = /d$/;
const WEEK = /w$/;

export interface ChartHotkeyContext {
  symbol: string;
  label: string;
  digits: number;
  price: number | undefined;
  /** Recent candles (price step for moving a drawing up / down). */
  candles: { high: number; low: number }[];
  drawings: Drawing[];
  selected: Drawing | null;
  change: (next: Drawing[]) => void;
  remove: () => void;
  clone: () => void;
  reset: () => void;
  pickTool: (t: DrawToolType | null) => void;
  toggleHidden: () => void;
  askClear: () => void;
  undo: () => void;
  redo: () => void;
  replay: {
    active: boolean;
    toggle: () => void;
    togglePlay: () => void;
    forward: () => void;
    back: () => void;
  };
  orderOpen: boolean;
  ui: {
    search: () => void;
    indicators: () => void;
    layouts: () => void;
    newLayout: () => void;
    settings: () => void;
    goTo: () => void;
    resetView: () => void;
    snapshot: (mode: "download" | "copy") => void;
    paste: () => void;
    overview: () => void;
    pine: () => void;
    hotkeys: () => void;
    cycle: (dir: -1 | 1) => void;
    journal: () => void;
    alerts: () => void;
    watchlist: () => void;
    toolRail: () => void;
    drawSettings: () => void;
    pickSymbol: (s: string) => void;
  };
}

/** A small price step: 1% of the recent range. */
function priceStep(candles: { high: number; low: number }[]) {
  const recent = candles.slice(-100);
  let hi = Number.NEGATIVE_INFINITY;
  let lo = Number.POSITIVE_INFINITY;
  for (const c of recent) {
    hi = Math.max(hi, c.high);
    lo = Math.min(lo, c.low);
  }
  return hi > lo ? (hi - lo) / 100 : 0;
}

/** "15" → 15m, "4h", "D"…: the interval id, or null. */
export function intervalOf(raw: string): string | null {
  let text = raw.trim();
  if (TIMEFRAMES.some((t) => t.id === text)) {
    return text;
  }
  if (DIGITS.test(text)) {
    text = `${text}m`;
  }
  const tf = parseTimeframe(text.replace(DAY, "D").replace(WEEK, "W"));
  return tf ? tf.id : null;
}

function toggleFullscreen() {
  if (document.fullscreenElement) {
    document.exitFullscreen().catch(() => undefined);
  } else {
    document.documentElement.requestFullscreen().catch(() => undefined);
  }
}

function drawingKeys(c: ChartHotkeyContext) {
  const nudge = (bars: number, prices: number) => {
    const d = c.selected;
    if (!d || d.locked) {
      return false;
    }
    const step = priceStep(c.candles);
    const moved: Drawing = {
      ...d,
      points: d.points.map((p) => ({
        ...p,
        index: p.index + bars,
        price: p.price + prices * step,
      })),
    };
    c.change(c.drawings.map((x) => (x.id === d.id ? moved : x)));
    return true;
  };
  const allLocked = c.drawings.length > 0 && c.drawings.every((d) => d.locked);
  const tools: Record<string, () => void> = {};
  for (const t of TOOLS) {
    tools[`charts.tool.${t.type}`] = () => {
      c.pickTool(t.type);
      toast(`${t.label}: clique no gráfico`);
    };
  }
  return {
    ...tools,
    "charts.left": () =>
      nudge(-1, 0) || chartCommand({ type: "pan", bars: -1 }),
    "charts.right": () => nudge(1, 0) || chartCommand({ type: "pan", bars: 1 }),
    "charts.moveUp": () => nudge(0, 1),
    "charts.moveDown": () => nudge(0, -1),
    "charts.undo": c.undo,
    "charts.redo": c.redo,
    "charts.deleteDrawing": c.remove,
    "charts.cancelTool": c.reset,
    "charts.copyDrawing": () => {
      const text = window.getSelection()?.toString();
      if (text) {
        navigator.clipboard?.writeText(text).catch(() => undefined);
      } else if (c.selected) {
        copyDrawing(c.selected);
      }
    },
    "charts.pasteDrawing": c.ui.paste,
    "charts.cloneDrawing": () => c.selected && c.clone(),
    "charts.hideDrawings": c.toggleHidden,
    "charts.lockDrawings": () =>
      c.change(c.drawings.map((d) => ({ ...d, locked: !allLocked }))),
    "charts.clearDrawings": () => c.drawings.length > 0 && c.askClear(),
    "charts.drawSettings": () => c.selected && c.ui.drawSettings(),
    "charts.toolRail": c.ui.toolRail,
  };
}

function viewKeys(c: ChartHotkeyContext) {
  const order = (side: Side, type: "market" | "limit") => {
    openOrder(side);
    if (type === "limit") {
      setDraft({ type: "limit" });
    }
  };
  return {
    "charts.search": c.ui.search,
    "charts.indicators": c.ui.indicators,
    "charts.layouts": c.ui.layouts,
    "charts.newLayout": c.ui.newLayout,
    "charts.settings": c.ui.settings,
    "charts.goTo": c.ui.goTo,
    "charts.resetView": c.ui.resetView,
    "charts.snapshotDownload": () => c.ui.snapshot("download"),
    "charts.snapshotCopy": () => c.ui.snapshot("copy"),
    "charts.fullscreen": toggleFullscreen,
    "charts.overview": c.ui.overview,
    "charts.pine": c.ui.pine,
    "charts.hotkeys": c.ui.hotkeys,
    "charts.farLeft": () => chartCommand({ type: "pan", bars: -FAR }),
    "charts.farRight": () => chartCommand({ type: "pan", bars: FAR }),
    "charts.first": () => chartCommand({ type: "edge", to: "first" }),
    "charts.last": () => chartCommand({ type: "edge", to: "last" }),
    "charts.zoomIn": () => chartCommand({ type: "zoom", factor: 0.8 }),
    "charts.zoomOut": () => chartCommand({ type: "zoom", factor: 1.25 }),
    "charts.nextSymbol": () => c.ui.cycle(1),
    "charts.prevSymbol": () => c.ui.cycle(-1),
    "charts.replay": c.replay.toggle,
    "charts.replayPlay": () =>
      c.replay.active ? c.replay.togglePlay() : c.replay.toggle(),
    "charts.replayForward": () => c.replay.active && c.replay.forward(),
    "charts.replayBack": () => c.replay.active && c.replay.back(),
    "charts.trade": () => (c.orderOpen ? closeOrder() : openOrder("buy")),
    "charts.buy": () => order("buy", "market"),
    "charts.sell": () => order("sell", "market"),
    "charts.buyLimit": () => order("buy", "limit"),
    "charts.sellLimit": () => order("sell", "limit"),
    "charts.journal": c.ui.journal,
    "charts.createAlert": () =>
      c.price !== undefined &&
      createAlert(c.symbol, c.label, c.price, c.price, c.digits),
    "charts.alerts": c.ui.alerts,
    "charts.watchlist": c.ui.watchlist,
  };
}

function runCustom(c: ChartHotkeyContext, h: CustomHotkey) {
  if (h.kind === "symbol") {
    c.ui.pickSymbol(h.value);
    return;
  }
  if (h.kind === "interval") {
    const id = intervalOf(h.value);
    if (id) {
      setTimeframe(id);
    } else {
      toast(`Intervalo inválido: ${h.value}`, "warn");
    }
    return;
  }
  if (h.kind === "tool") {
    c.pickTool(h.value as DrawToolType);
    toast(`${toolLabel(h.value as DrawToolType)}: clique no gráfico`);
  }
}

export function useChartHotkeys(c: ChartHotkeyContext) {
  const handlers: Record<string, () => unknown> = {
    ...drawingKeys(c),
    ...viewKeys(c),
  };
  const run: Record<string, () => void> = {};
  for (const [id, fn] of Object.entries(handlers)) {
    run[id] = () => {
      fn();
    };
  }
  useScopeHotkeys("charts", run, {
    custom: (h) => runCustom(c, h),
    // Cancel works while a sheet is open too (closing it is the sheet's)
    everywhere: ["charts.cancelTool"],
  });
}
