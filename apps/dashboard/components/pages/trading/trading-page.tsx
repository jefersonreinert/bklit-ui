"use client";

import { ConvexProvider } from "convex/react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { Spinner } from "@/components/ui/spinner";
import { Icon, type IconName } from "@/lib/icons";
import { useDraft } from "@/lib/journal/quick-trade";
import { useAlerts, useGrid } from "@/lib/markets/chart-extras";
import {
  type ChartFeed,
  useChartCandles,
  useWebChartCandles,
} from "@/lib/markets/chart-feed";
import { useLiveQuotes, useTickDelay } from "@/lib/markets/live-quotes";
import { MT5_PREFIX, MT5_SECTION } from "@/lib/markets/mt5-candles";
import {
  type EaQuote,
  mergeEaQuotes,
  useEaQuotes,
} from "@/lib/markets/mt5-quotes";
import { usePineOutputs } from "@/lib/markets/pine";
import {
  autoDigits,
  type FeedSource,
  formatPx,
  labelOf,
  type Quote,
  setDrawings,
  setSymbol,
  setTimeframe,
  updateSettings,
  useQuotes,
  useTrading,
  type WatchItem,
} from "@/lib/markets/trading";
import { convexClient, useSyncStatus } from "@/lib/sync/convex-client";
import { cn } from "@/lib/utils";
import { UnlockCard } from "../browser/unlock-card";
import { useChartKeys, useChartMenu } from "./chart-context-menu";
import { ChartGrid } from "./chart-grid";
import { ChartHotkeysSheet } from "./chart-hotkeys-sheet";
import { ChartsLogoutButton } from "./charts-login";
import { DesktopTopBar } from "./desktop-top-bar";
import { ExploreView } from "./explore-view";
import { FloatingTimeframes } from "./floating-timeframes";
import { GuardianPanel } from "./guardian/guardian-panel";
import { JournalPanel, type JournalTab } from "./journal/journal-panel";
import { LayoutsSheet, useLayoutActions } from "./layout-manager";
import {
  ChartToolbar,
  type MobileView,
  type MoreAction,
  type MoreSection,
  TabBar,
} from "./mobile-chrome";
import type { Candle } from "./mt5/engine/ChartEngine";
import { SVGChart } from "./mt5/SVGChart";
import { ChartSettingsDialog } from "./mt5/tv/chart-settings-dialog";
import type {
  Drawing,
  DrawingStyle,
  DrawToolType,
} from "./mt5/tv/drawing-engine";
import type { ChartPointer } from "./mt5/tv/drawing-layer";
import { DrawingPropertiesBar } from "./mt5/tv/drawing-properties-bar";
import { DrawingSettingsDialog } from "./mt5/tv/drawing-settings-dialog";
import { GoToDateDialog } from "./mt5/tv/go-to-date-dialog";
import { ReplayControls } from "./mt5/tv/replay-controls";
import { useReplay } from "./mt5/tv/use-replay";
import { ChartTrade } from "./order/chart-trade";
import { TradePanel } from "./order/trade-panel";
import type { OverviewFocus } from "./overview-focus";
import { IndicatorsSheet } from "./pine/indicator-gallery";
import { PineEditor } from "./pine/pine-editor";
import { PineSync } from "./pine/pine-sync";
import { AlertsSheet, useAlertWatcher } from "./price-alerts";
import { ResizableAside } from "./resizable-aside";
import { SymbolIcon } from "./symbol-icon";
import { SymbolOverview } from "./symbol-overview";
import { SymbolSearch } from "./symbol-search";
import { FavoritesBar, ToolRail, toolLabel } from "./trading-tools";
import { changeClass, pct, Watchlist } from "./trading-watchlist";
import { useChartHotkeys } from "./use-chart-hotkeys";

type Panel = "watchlist" | "search" | "settings" | "goto" | null;
type View = MobileView;

const VIEW_KEY = "cb:trading:view";
/** Full-width views that replace the chart. */
const SIDE_VIEWS = new Set<string>(["explore", "journal", "trade", "guard"]);

const VIEWS = new Set<string>([
  "list",
  "chart",
  "explore",
  "trade",
  "journal",
  "guard",
]);

function initialView(): View {
  try {
    const saved = localStorage.getItem(VIEW_KEY) ?? "";
    return VIEWS.has(saved) ? (saved as View) : "list";
  } catch {
    return "list";
  }
}

/** Phone: watchlist or chart (like TradingView's tabs); saved per device. */
function useMobileView() {
  const [view, setViewState] = useState<View>("list");
  useEffect(() => {
    setViewState(initialView());
  }, []);
  const setView = useCallback((v: View) => {
    setViewState(v);
    try {
      localStorage.setItem(VIEW_KEY, v);
    } catch {
      // private mode
    }
  }, []);
  return { view, setView };
}

const REPLAY_BARS = 150;

/** Drawing tools, selection and edits of the current symbol's drawings. */
function useDrawingState(symbol: string, drawings: Drawing[]) {
  const [tool, setTool] = useState<DrawToolType | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [hidden, setHidden] = useState(false);
  const [askClear, setAskClear] = useState(false);
  const selected = drawings.find((d) => d.id === selectedId) ?? null;

  const change = useCallback(
    (next: Drawing[]) => setDrawings(symbol, next),
    [symbol]
  );
  const update = (partial: Partial<Drawing>) => {
    if (selected) {
      change(
        drawings.map((d) => (d.id === selected.id ? { ...d, ...partial } : d))
      );
    }
  };
  const remove = useCallback(() => {
    if (selectedId) {
      change(drawings.filter((d) => d.id !== selectedId));
      setSelectedId(null);
    }
  }, [selectedId, drawings, change]);
  const clone = () => {
    if (!selected) {
      return;
    }
    const copy: Drawing = {
      ...selected,
      id: crypto.randomUUID(),
      points: selected.points.map((p) => ({ ...p, price: p.price * 1.001 })),
    };
    change([...drawings, copy]);
    setSelectedId(copy.id);
  };
  const reset = () => {
    setTool(null);
    setSelectedId(null);
  };

  const actions = {
    active: tool,
    onPick: (t: DrawToolType | null) => {
      setTool(t);
      setSelectedId(null);
      if (t) {
        setHidden(false);
      }
    },
    hidden,
    onToggleHidden: () => setHidden((h) => !h),
    onClear: () => setAskClear(true),
    count: drawings.length,
  };
  const clearAll = () => {
    change([]);
    setSelectedId(null);
    setAskClear(false);
  };

  return {
    tool,
    setTool,
    selectedId,
    setSelectedId,
    selected,
    hidden,
    setHidden,
    askClear,
    setAskClear,
    clearAll,
    change,
    update,
    remove,
    clone,
    reset,
    actions,
  };
}

/** Overview sheet target, chart opening and prev/next symbol. */
function useSymbolNav({
  watchlist,
  symbol,
  quotes,
  pickSymbol,
  overview,
  setOverview,
  setView,
}: {
  watchlist: WatchItem[];
  symbol: string;
  quotes: Record<string, Quote>;
  pickSymbol: (s: string) => void;
  overview: string | null;
  setOverview: (s: string | null) => void;
  setView: (v: View) => void;
}) {
  const openChart = (s: string) => {
    pickSymbol(s);
    setOverview(null);
    setView("chart");
  };
  const cycle = (dir: -1 | 1) => {
    const i = watchlist.findIndex((w) => w.symbol === symbol);
    const next = watchlist[(i + dir + watchlist.length) % watchlist.length];
    if (next) {
      pickSymbol(next.symbol);
    }
  };
  let overviewItem: WatchItem | null = null;
  if (overview !== null) {
    overviewItem = watchlist.find((w) => w.symbol === overview) ?? {
      symbol: overview,
      label: labelOf(overview),
      name: quotes[overview]?.name ?? overview,
    };
  }
  return { openChart, cycle, overviewItem };
}

/** Fixed precision from the settings, or automatic for the instrument. */
function chartDigits(
  precision: number,
  symbol: string,
  price: number | undefined,
  hint: number | undefined
) {
  return precision >= 0 ? precision : autoDigits(symbol, price ?? 1, hint);
}

/** Tablet: the watchlist in a bottom sheet. */
function WatchlistSheet({
  open,
  onClose,
  ...props
}: React.ComponentProps<typeof Watchlist> & {
  open: boolean;
  onClose: () => void;
}) {
  return (
    <Sheet onOpenChange={(o) => (o ? null : onClose())} open={open}>
      <SheetContent
        className="h-[80dvh] gap-0 rounded-t-3xl p-0 pb-[env(safe-area-inset-bottom)] md:mx-auto md:max-w-lg"
        side="bottom"
      >
        <SheetHeader className="sr-only">
          <SheetTitle>Lista de ativos</SheetTitle>
        </SheetHeader>
        <div className="mt5 flex min-h-0 flex-1 flex-col pt-3">
          <Watchlist {...props} />
        </div>
      </SheetContent>
    </Sheet>
  );
}

/** Phone: the full-screen watchlist (TradingView's first tab). */
function MobileWatchlist({
  onView,
  ...props
}: React.ComponentProps<typeof Watchlist> & {
  onView: (v: View) => void;
}) {
  return (
    <div className="flex min-w-0 flex-1 flex-col md:hidden">
      <Watchlist {...props} />
      <TabBar onView={onView} view="list" />
    </div>
  );
}

/** Trading journal (all sizes): MT5 operations, metrics, TV alerts. */
function JournalView({
  onView,
  tab,
}: {
  onView: (v: View) => void;
  tab: JournalTab;
}) {
  return (
    <div className="flex min-w-0 flex-1 flex-col">
      <div className="hidden border-b px-3 py-2 md:block">
        <button
          className="flex items-center gap-1 rounded-md px-2 py-1 text-sm hover:bg-muted"
          onClick={() => onView("chart")}
          type="button"
        >
          <Icon className="size-4" name="IconChevronLeft" />
          Voltar ao gráfico
        </button>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto">
        <JournalPanel initialTab={tab} />
      </div>
      <TabBar onView={onView} view="journal" />
    </div>
  );
}

/** Trading (all sizes): lot calculator, orders and positions via the EA. */
function TradeView({
  onView,
  symbol,
}: {
  onView: (v: View) => void;
  symbol: string;
}) {
  return (
    <div className="flex min-w-0 flex-1 flex-col">
      <div className="hidden border-b px-3 py-2 md:block">
        <button
          className="flex items-center gap-1 rounded-md px-2 py-1 text-sm hover:bg-muted"
          onClick={() => onView("chart")}
          type="button"
        >
          <Icon className="size-4" name="IconChevronLeft" />
          Voltar ao gráfico
        </button>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto">
        <TradePanel chartSymbol={symbol} />
      </div>
      <TabBar onView={onView} view="trade" />
    </div>
  );
}

/** Protection (all sizes): the FTMO Risk Guardian of the EA v4.20. */
function GuardView({ onView }: { onView: (v: View) => void }) {
  return (
    <div className="flex min-w-0 flex-1 flex-col">
      <div className="hidden border-b px-3 py-2 md:block">
        <button
          className="flex items-center gap-1 rounded-md px-2 py-1 text-sm hover:bg-muted"
          onClick={() => onView("chart")}
          type="button"
        >
          <Icon className="size-4" name="IconChevronLeft" />
          Voltar ao gráfico
        </button>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto">
        <GuardianPanel />
      </div>
      <TabBar onView={onView} view="guard" />
    </div>
  );
}

/** The MT5 screens: "Operar" (orders) and "Proteção" (FTMO Risk Guardian). */
function MetaTraderView({
  view,
  onView,
  symbol,
}: {
  view: View;
  onView: (v: View) => void;
  symbol: string;
}) {
  if (view === "trade") {
    return <TradeView onView={onView} symbol={symbol} />;
  }
  if (view === "guard") {
    return <GuardView onView={onView} />;
  }
  return null;
}

/** Explore (all sizes): market cards, shortcuts and top stories. */
function ExplorePanel({
  onView,
  onPick,
  onSearch,
}: {
  onView: (v: View) => void;
  onPick: (s: string) => void;
  onSearch: () => void;
}) {
  return (
    <div className="flex min-w-0 flex-1 flex-col">
      <div className="hidden border-b px-3 py-2 md:block">
        <button
          className="flex items-center gap-1 rounded-md px-2 py-1 text-sm hover:bg-muted"
          onClick={() => onView("chart")}
          type="button"
        >
          <Icon className="size-4" name="IconChevronLeft" />
          Voltar ao gráfico
        </button>
      </div>
      <ExploreView onPick={onPick} onSearch={onSearch} />
      <TabBar onView={onView} view="explore" />
    </div>
  );
}

const NO_EA_QUOTES: EaQuote[] = [];

function useFeedArgs() {
  const { symbol, tf, watchlist, tfAlignUtc } = useTrading();
  const label =
    watchlist.find((w) => w.symbol === symbol)?.label ?? labelOf(symbol);
  return { symbol, tf, label, alignUtc: tfAlignUtc };
}

/** Candles from the MT5 EA when it sends the symbol (needs Convex). */
function TradingWithEa() {
  const a = useFeedArgs();
  const feed = useChartCandles(a.symbol, a.label, a.tf, a.alignUtc);
  const eaQuotes = useEaQuotes();
  return (
    <>
      <PineSync />
      <TradingScreen convex eaQuotes={eaQuotes} feed={feed} />
    </>
  );
}

function TradingWeb() {
  const a = useFeedArgs();
  const feed = useWebChartCandles(a.symbol, a.tf, a.label);
  return <TradingScreen feed={feed} />;
}

/**
 * Charting platform (MT5 / TradingView style), mobile first. The EA feed
 * reads Convex, so the screen runs under its provider when there is one.
 */
export function TradingPage() {
  const status = useSyncStatus();
  const client = convexClient();
  if (!client || status === "off") {
    return <TradingWeb />;
  }
  return (
    <ConvexProvider client={client}>
      <TradingWithEa />
    </ConvexProvider>
  );
}

/** The page behind the pinned chart must not scroll (iOS rubber band). */
function useLockPageScroll() {
  useEffect(() => {
    const html = document.documentElement;
    const { overflow, overscrollBehavior } = html.style;
    html.style.overflow = "hidden";
    html.style.overscrollBehavior = "none";
    window.scrollTo(0, 0);
    return () => {
      html.style.overflow = overflow;
      html.style.overscrollBehavior = overscrollBehavior;
    };
  }, []);
}

/** Name of the chart's asset: watchlist item, quote, else the symbol. */
const nameOf = (
  item: { name?: string } | null | undefined,
  quote: { name?: string } | null | undefined,
  symbol: string
) => item?.name ?? quote?.name ?? symbol;

function TradingScreen({
  feed,
  eaQuotes = NO_EA_QUOTES,
  convex = false,
}: {
  feed: ChartFeed;
  eaQuotes?: EaQuote[];
  /** Under the Convex provider (extra chart panes can read the EA) */
  convex?: boolean;
}) {
  const data = useTrading();
  useLockPageScroll();
  const { symbol, tf, settings } = data;
  const symbols = useMemo(() => {
    const list = data.watchlist
      .map((w) => w.symbol)
      .filter((s) => !s.startsWith(MT5_PREFIX));
    return list.includes(symbol) || symbol.startsWith(MT5_PREFIX)
      ? list
      : [...list, symbol];
  }, [data.watchlist, symbol]);
  const web = useQuotes(symbols);
  const { locked, reload: reloadQuotes } = web;
  // MT5 prices over Yahoo's, and the EA symbols missing from the watchlist
  const { quotes: baseQuotes, extra } = useMemo(
    () => mergeEaQuotes(data.watchlist, web.quotes, eaQuotes),
    [data.watchlist, web.quotes, eaQuotes]
  );
  const watchlist = useMemo(
    () => (extra.length > 0 ? [...data.watchlist, ...extra] : data.watchlist),
    [data.watchlist, extra]
  );
  // MT5 live prices (relay) for every row the broker has
  const quotes = useLiveQuotes(watchlist, baseQuotes);
  const sections = useMemo(
    () => (extra.length > 0 ? [...data.sections, MT5_SECTION] : data.sections),
    [data.sections, extra.length]
  );
  const label =
    watchlist.find((w) => w.symbol === symbol)?.label ?? labelOf(symbol);
  const [panel, setPanel] = useState<Panel>(null);
  const { view, setView } = useMobileView();
  const [journalTab, setJournalTab] = useState<JournalTab>("summary");
  const sidePanel = SIDE_VIEWS.has(view);
  const [overview, setOverview] = useState<string | null>(null);
  const [overviewFocus, setOverviewFocus] = useState<OverviewFocus>(null);
  /** Open the overview at one part (menu: Financeiro, Previsão, Técnica). */
  const openOverview = (s: string, focus: OverviewFocus = null) => {
    setOverviewFocus(focus);
    setOverview(s);
  };
  const [rail, setRail] = useState(false);
  const [drawSettings, setDrawSettings] = useState(false);
  const [indicators, setIndicators] = useState(false);
  const [pineEdit, setPineEdit] = useState<{ id: string | null } | null>(null);
  const openPine = (id: string | null) => {
    setIndicators(false);
    setPineEdit({ id });
  };
  const [goTo, setGoTo] = useState<Date | null>(null);
  const candles = feed.candles ?? [];
  const replay = useReplay({ fullData: candles, activeTF: tf });
  const drawings = data.drawings[symbol] ?? [];
  const draw = useDrawingState(symbol, drawings);
  const { tool, selected } = draw;
  // Drawings undone with the top bar's undo, for redo (per symbol)
  const [redo, setRedo] = useState<Drawing[]>([]);
  // biome-ignore lint/correctness/useExhaustiveDependencies: reset when the symbol changes
  useEffect(() => setRedo([]), [symbol]);

  const item = watchlist.find((w) => w.symbol === symbol);
  const quote = quotes[symbol];
  const chartName = nameOf(item, quote, symbol);
  const price = candles.at(-1)?.close ?? quote?.price;
  const digits = chartDigits(
    settings.precision,
    symbol,
    price,
    feed.digits ?? quote?.digits
  );

  const pickNow = (s: string) => {
    replay.stop();
    draw.reset();
    setSymbol(s);
    setPanel(null);
  };
  // Same function on every render, so memoized lists don't redraw per tick
  const pickRef = useRef(pickNow);
  pickRef.current = pickNow;
  const pickSymbol = useCallback((s: string) => pickRef.current(s), []);
  const nav = useSymbolNav({
    watchlist,
    symbol,
    quotes,
    pickSymbol,
    overview,
    setOverview,
    setView,
  });
  const toggleReplay = () =>
    replay.active
      ? replay.stop()
      : replay.start(Math.max(0, candles.length - REPLAY_BARS));

  // Chart extras: right-click menus, alerts, layouts, keyboard
  const [alertsOpen, setAlertsOpen] = useState(false);
  const [layoutsOpen, setLayoutsOpen] = useState(false);
  const [resetKey, setResetKey] = useState(0);
  const chartBox = useRef<HTMLDivElement>(null);
  const layouts = useLayoutActions();
  const allAlerts = useAlerts();
  const chartAlerts = useMemo(
    () =>
      allAlerts
        .filter((a) => a.symbol === symbol && !a.firedAt)
        .map((a) => ({ id: a.id, price: a.price, label: a.note })),
    [allAlerts, symbol]
  );
  const alertPrices = useMemo(() => {
    const out: Record<string, number | undefined> = {};
    for (const [s, q] of Object.entries(quotes)) {
      out[s] = q?.price;
    }
    if (price !== undefined) {
      out[symbol] = price;
    }
    return out;
  }, [quotes, price, symbol]);
  useAlertWatcher(alertPrices, pickSymbol);
  const menu = useChartMenu({
    symbol,
    label,
    digits,
    price,
    drawings,
    change: draw.change,
    select: draw.setSelectedId,
    hidden: draw.hidden,
    setHidden: draw.setHidden,
    onDrawSettings: () => setDrawSettings(true),
    onChartSettings: () => setPanel("settings"),
    onGoTo: () => setPanel("goto"),
    onResetView: () => {
      setGoTo(null);
      setResetKey((k) => k + 1);
    },
    onAlerts: () => setAlertsOpen(true),
    onPickTool: draw.actions.onPick,
    box: chartBox,
  });
  const typedTf = useChartKeys({
    menu: menu.ref,
    selected,
    onTf: setTimeframe,
  });
  const suggestions = useMemo(
    () => watchlist.map((w) => w.symbol).filter((s) => s !== symbol),
    [watchlist, symbol]
  );
  // Desktop undo / redo of drawings (top bar)
  const undoDrawing = () => {
    const last = drawings.at(-1);
    if (last) {
      setRedo((r) => [...r, last]);
      draw.change(drawings.slice(0, -1));
    }
  };
  const redoDrawing = () => {
    const back = redo.at(-1);
    if (back) {
      setRedo((r) => r.slice(0, -1));
      draw.change([...drawings, back]);
    }
  };
  const [hotkeysOpen, setHotkeysOpen] = useState(false);
  const orderOpen = useDraft().open;
  // Every keyboard command (Configurações → Atalhos de teclado)
  useChartHotkeys({
    symbol,
    label,
    digits,
    price,
    candles,
    drawings,
    selected,
    change: draw.change,
    remove: draw.remove,
    clone: draw.clone,
    reset: draw.reset,
    pickTool: draw.actions.onPick,
    toggleHidden: draw.actions.onToggleHidden,
    askClear: draw.actions.onClear,
    undo: undoDrawing,
    redo: redoDrawing,
    replay: {
      active: replay.active,
      toggle: toggleReplay,
      togglePlay: replay.togglePlay,
      forward: replay.stepForward,
      back: replay.stepBackward,
    },
    orderOpen,
    ui: {
      search: () => setPanel("search"),
      indicators: () => setIndicators(true),
      layouts: () => setLayoutsOpen(true),
      newLayout: layouts.fresh,
      settings: () => setPanel("settings"),
      goTo: () => setPanel("goto"),
      resetView: () => {
        setGoTo(null);
        setResetKey((k) => k + 1);
      },
      snapshot: (mode) => menu.ref.current.snapshot(mode),
      paste: () => menu.ref.current.paste(),
      overview: () => setOverview(symbol),
      pine: () => openPine(null),
      hotkeys: () => setHotkeysOpen(true),
      cycle: nav.cycle,
      journal: () => {
        setJournalTab("summary");
        setView("journal");
      },
      alerts: () => setAlertsOpen(true),
      watchlist: () => setPanel("watchlist"),
      toolRail: () => setRail((r) => !r),
      drawSettings: () => setDrawSettings(true),
      pickSymbol,
    },
  });

  if (feed.error === "locked" || locked) {
    return (
      <UnlockCard
        onDone={() => {
          feed.reload();
          reloadQuotes();
        }}
      />
    );
  }

  const toolActions = {
    ...draw.actions,
    locked: drawings.length > 0 && drawings.every((d) => d.locked),
    onToggleLock: () => {
      const lock = !drawings.every((d) => d.locked);
      draw.change(drawings.map((d) => ({ ...d, locked: lock })));
    },
  };
  const shown = visibleDrawings(drawings, draw.hidden);

  return (
    // Phone: pinned to the screen below the status bar, so the page never
    // slides under it (iOS blurs whatever sits there)
    <div className="mt5 mt5-phone flex max-md:fixed max-md:inset-0 max-md:bg-background max-md:pt-[calc(env(safe-area-inset-top)+1.25rem)] md:-m-6 md:mb-[calc(-1.5rem-env(safe-area-inset-bottom))] md:h-[calc(100dvh-var(--header-h))]">
      {view === "list" ? (
        <MobileWatchlist
          active={symbol}
          items={watchlist}
          onPick={setOverview}
          onSearch={() => setPanel("search")}
          onView={setView}
          quotes={quotes}
          sections={sections}
        />
      ) : null}
      {view === "journal" ? (
        <JournalView onView={setView} tab={journalTab} />
      ) : null}
      <MetaTraderView onView={setView} symbol={symbol} view={view} />
      {view === "explore" ? (
        <ExplorePanel
          onPick={setOverview}
          onSearch={() => setPanel("search")}
          onView={setView}
        />
      ) : null}
      <div
        className={cn(
          "relative flex min-w-0 flex-1",
          view === "list" && "max-md:hidden",
          sidePanel && "hidden"
        )}
      >
        <ToolRail {...toolActions} movable />
        <div className="flex min-w-0 flex-1 flex-col">
          <DesktopTopBar
            canRedo={redo.length > 0}
            canUndo={drawings.length > 0}
            change={quote}
            digits={digits}
            label={label}
            name={chartName}
            onAlerts={() => setAlertsOpen(true)}
            onConnector={() => {
              setJournalTab("connector");
              setView("journal");
            }}
            onExplore={() => setView("explore")}
            onGoTo={() => setPanel("goto")}
            onGuard={() => setView("guard")}
            onHotkeys={() => setHotkeysOpen(true)}
            onIndicators={() => setIndicators(true)}
            onJournal={() => {
              setJournalTab("summary");
              setView("journal");
            }}
            onLayouts={() => setLayoutsOpen(true)}
            onOverview={() => setOverview(symbol)}
            onPine={() => openPine(null)}
            onRedo={redoDrawing}
            onReplay={toggleReplay}
            onSearch={() => setPanel("search")}
            onSettings={() => setPanel("settings")}
            onSnapshot={() => menu.ref.current.snapshot("download")}
            onTf={setTimeframe}
            onTrade={() => setView("trade")}
            onUndo={undoDrawing}
            onWatchlist={() => setPanel("watchlist")}
            price={price}
            replayActive={replay.active}
            suggestions={suggestions}
            symbol={symbol}
            tf={tf}
            timezone={settings.timezone}
          >
            <ChartsLogoutButton className="ml-1" />
          </DesktopTopBar>
          <TopBar
            change={quote}
            digits={digits}
            label={label}
            name={chartName}
            onCycle={nav.cycle}
            onExplore={() => setView("explore")}
            onGuard={() => setView("guard")}
            onIndicators={() => setIndicators(true)}
            onJournal={(tab) => {
              setJournalTab(tab);
              setView("journal");
            }}
            onOverview={() => setOverview(symbol)}
            onPanel={setPanel}
            onPine={() => openPine(null)}
            onReplay={toggleReplay}
            onTrade={() => setView("trade")}
            price={price}
            replayActive={replay.active}
            symbol={symbol}
          />
          <ChartGrid
            ea={convex}
            main={
              <ChartViewport
                alerts={chartAlerts}
                boxRef={chartBox}
                candles={candles}
                digits={digits}
                draw={draw}
                drawings={shown}
                feed={feed}
                goTo={goTo}
                label={label}
                name={chartName}
                onContextMenu={menu.onContextMenu}
                onDrawSettings={() => setDrawSettings(true)}
                overlay={typedTf}
                rail={rail}
                replay={replay}
                resetKey={resetKey}
                settings={settings}
                settingsOpen={drawSettings || panel !== null}
                symbol={symbol}
                tf={tf}
              />
            }
            watchlist={watchlist}
          />
          {menu.node}
          <ChartToolbar
            canUndo={drawings.length > 0}
            drawing={rail || tool !== null}
            labelOf={(s) =>
              watchlist.find((w) => w.symbol === s)?.label ?? labelOf(s)
            }
            more={moreActions({
              setPanel,
              setOverview: openOverview,
              setView,
              symbol,
              onDraw: () => setRail(true),
              onReplay: toggleReplay,
              onIndicators: () => setIndicators(true),
              onPine: () => openPine(null),
              onAlerts: () => setAlertsOpen(true),
              onLayouts: () => setLayoutsOpen(true),
              onSave: layouts.save,
              onNewLayout: layouts.fresh,
              onSnapshot: () => menu.ref.current.snapshot("download"),
              onJournal: (tab) => {
                setJournalTab(tab);
                setView("journal");
              },
            })}
            onDraw={() => setRail((r) => !r)}
            onReplay={toggleReplay}
            onSymbol={pickSymbol}
            onTf={setTimeframe}
            onUndo={() => draw.change(drawings.slice(0, -1))}
            replay={replay.active}
            symbol={symbol}
            symbols={watchlist.map((w) => w.symbol)}
            tf={tf}
          />
          <TabBar onView={setView} view="chart" />
        </div>
      </div>
      <ResizableAside
        className={cn(
          "trading-chrome-list hidden shrink-0 flex-col border-l lg:flex",
          sidePanel && "lg:hidden"
        )}
      >
        <Watchlist
          active={symbol}
          compact
          items={watchlist}
          onPick={pickSymbol}
          onSearch={() => setPanel("search")}
          quotes={quotes}
          sections={sections}
        />
      </ResizableAside>

      <WatchlistSheet
        active={symbol}
        compact
        inSheet
        items={watchlist}
        onClose={() => setPanel(null)}
        onPick={pickSymbol}
        onSearch={() => setPanel("search")}
        open={panel === "watchlist"}
        quotes={quotes}
        sections={sections}
      />
      <SymbolSearch
        onClose={() => setPanel(null)}
        onPick={(s) => (view === "list" ? setOverview(s) : pickSymbol(s))}
        open={panel === "search"}
        watchlist={watchlist}
      />
      <SymbolOverview
        focus={overviewFocus}
        item={nav.overviewItem}
        onClose={() => {
          setOverview(null);
          setOverviewFocus(null);
        }}
        onOpenChart={nav.openChart}
        quote={overview ? quotes[overview] : undefined}
      />
      <ChartSettingsDialog
        onClose={() => setPanel(null)}
        onUpdate={updateSettings}
        open={panel === "settings"}
        settings={settings}
      />
      <IndicatorsSheet
        onClose={() => setIndicators(false)}
        onEdit={openPine}
        open={indicators}
      />
      <PineEditor
        candles={candles}
        onClose={() => setPineEdit(null)}
        open={pineEdit !== null}
        startWith={pineEdit?.id ?? null}
      />
      <GoToDateDialog
        onClose={() => setPanel(null)}
        onGoTo={(d) => {
          setGoTo(d);
          setPanel(null);
        }}
        open={panel === "goto"}
      />
      <AlertsSheet
        digits={digits}
        label={label}
        onClose={() => setAlertsOpen(false)}
        onOpenSymbol={pickSymbol}
        open={alertsOpen}
        price={price}
        symbol={symbol}
      />
      <LayoutsSheet onClose={() => setLayoutsOpen(false)} open={layoutsOpen} />
      <ChartHotkeysSheet
        onClose={() => setHotkeysOpen(false)}
        open={hotkeysOpen}
      />
      {drawSettings && selected ? (
        <DrawingSettingsDialog
          drawing={selected}
          onClose={() => setDrawSettings(false)}
          onUpdate={draw.update}
        />
      ) : null}
    </div>
  );
}

function TopBar({
  label,
  name,
  price,
  change,
  digits,
  symbol,
  replayActive,
  onPanel,
  onReplay,
  onCycle,
  onOverview,
  onExplore,
  onTrade,
  onGuard,
  onJournal,
  onIndicators,
  onPine,
}: {
  onIndicators: () => void;
  onPine: () => void;
  onJournal: (tab: JournalTab) => void;
  onExplore: () => void;
  onTrade: () => void;
  onGuard: () => void;
  onCycle: (dir: -1 | 1) => void;
  onOverview: () => void;
  label: string;
  name: string;
  price: number | undefined;
  change: Quote | undefined;
  digits: number;
  symbol: string;
  replayActive: boolean;
  onPanel: (p: Panel) => void;
  onReplay: () => void;
}) {
  // Day change against the previous close, with the live price
  const diff = price !== undefined && change ? price - change.prevClose : 0;
  const diffPct = change?.prevClose ? (diff / change.prevClose) * 100 : 0;
  return (
    // Phones only: desktop has DesktopTopBar
    <div className="flex shrink-0 flex-col bg-background md:hidden">
      <div className="flex min-w-0 items-center gap-0.5 px-1.5 pt-1 md:gap-2 md:px-3 md:py-1.5">
        <button
          aria-label="Ativo anterior"
          className="flex size-7 shrink-0 items-center justify-center text-muted-foreground md:hidden"
          onClick={() => onCycle(-1)}
          type="button"
        >
          <Icon className="size-4" name="IconChevronLeft" />
        </button>
        <button
          className="flex min-w-0 items-center gap-1.5 rounded-md py-0.5 pr-1.5 text-left hover:bg-muted"
          onClick={() => onPanel("search")}
          title={name}
          type="button"
        >
          <SymbolIcon
            className="size-5 md:size-7"
            label={label}
            symbol={symbol}
          />
          <span className="block min-w-0 truncate font-semibold text-[15px] leading-tight">
            {label}
          </span>
        </button>
        <button
          aria-label="Próximo ativo"
          className="flex size-7 shrink-0 items-center justify-center text-muted-foreground md:hidden"
          onClick={() => onCycle(1)}
          type="button"
        >
          <Icon className="size-4 rotate-180" name="IconChevronLeft" />
        </button>
        <span className="ml-auto flex items-baseline gap-1.5 text-right md:ml-2 md:block">
          <span className="block font-semibold text-[15px] tabular-nums leading-tight">
            {price === undefined ? "—" : formatPx(price, digits)}
          </span>
          <span
            className={cn(
              "block text-[11px] tabular-nums leading-tight",
              changeClass(diff)
            )}
          >
            {change
              ? `${diff > 0 ? "+" : ""}${formatPx(diff, digits)} (${pct(diffPct)})`
              : ""}
          </span>
        </span>
        <ChartsLogoutButton className="ml-1 size-7 md:hidden" />
      </div>
      <div className="hidden items-center px-2 md:flex md:flex-1">
        <div className="ml-auto hidden items-center gap-0.5 md:flex">
          <BarButton
            icon="IconLineChart2"
            label="Indicadores"
            onClick={onIndicators}
          />
          <BarButton icon="IconCode" label="Pine Editor" onClick={onPine} />
          <BarButton
            icon="IconChart1"
            label="Visão geral do ativo"
            onClick={onOverview}
          />
          <BarButton
            icon="IconCompassRound"
            label="Explorar mercados"
            onClick={onExplore}
          />
          <BarButton
            icon="IconCalculator"
            label="Operar: calculadora de lote e ordens no MT5"
            onClick={onTrade}
          />
          <BarButton
            icon="IconNotebook"
            label="Diário de trading"
            onClick={() => onJournal("summary")}
          />
          <BarButton
            icon="IconShieldCheck"
            label="Proteção FTMO: robô de gerenciamento de risco"
            onClick={onGuard}
          />
          <BarButton
            icon="IconArrowsRepeat"
            label="Conector TradingView → MetaTrader"
            onClick={() => onJournal("connector")}
          />
          <BarButton
            active={replayActive}
            icon="IconReplay"
            label="Replay"
            onClick={onReplay}
          />
          <BarButton
            icon="IconCalendarClock"
            label="Ir para data"
            onClick={() => onPanel("goto")}
          />
          <BarButton
            icon="IconSettingsGear1"
            label="Configurações do gráfico"
            onClick={() => onPanel("settings")}
          />
          <span className="lg:hidden">
            <BarButton
              icon="IconListBullets"
              label="Lista de ativos"
              onClick={() => onPanel("watchlist")}
            />
          </span>
        </div>
      </div>
    </div>
  );
}

function BarButton({
  icon,
  label,
  onClick,
  active,
}: {
  icon: IconName;
  label: string;
  onClick: () => void;
  active?: boolean;
}) {
  return (
    <button
      aria-label={label}
      className={cn(
        "flex size-8 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground",
        active &&
          "bg-draw-accent/20 text-foreground ring-1 ring-draw-accent ring-inset"
      )}
      onClick={onClick}
      title={label}
      type="button"
    >
      <Icon className="size-[18px]" name={icon} />
    </button>
  );
}

function moreActions({
  setPanel,
  setOverview,
  setView,
  symbol,
  onJournal,
  onDraw,
  onReplay,
  onIndicators,
  onPine,
  onAlerts,
  onLayouts,
  onSave,
  onNewLayout,
  onSnapshot,
}: {
  onAlerts: () => void;
  onLayouts: () => void;
  onSave: () => void;
  onNewLayout: () => void;
  onSnapshot: () => void;
  setPanel: (p: Panel) => void;
  setOverview: (s: string, focus?: OverviewFocus) => void;
  setView: (v: View) => void;
  symbol: string;
  onJournal: (tab: JournalTab) => void;
  onDraw: () => void;
  onReplay: () => void;
  onIndicators: () => void;
  onPine: () => void;
}): MoreSection[] {
  const soon = (label: string, icon: MoreAction["icon"]): MoreAction => ({
    label,
    icon,
    disabled: true,
  });
  return [
    {
      cols: 3,
      look: "outline",
      items: [
        { label: "Layout", icon: "layout", onClick: onLayouts },
        { label: "Gerenciar layout", icon: "manage", onClick: onLayouts },
        {
          label: "Configurações do gráfico",
          icon: "settings",
          onClick: () => setPanel("settings"),
        },
      ],
    },
    {
      cols: 3,
      look: "outline",
      divider: true,
      items: [
        { label: "Novo", icon: "new", onClick: onNewLayout },
        { label: "Salvar", icon: "save", onClick: onSave },
        { label: "Abrir", icon: "open", onClick: onLayouts },
      ],
    },
    {
      cols: 1,
      look: "hero",
      items: [
        {
          label: "Operar no MT5",
          icon: "trade",
          onClick: () => setView("trade"),
        },
      ],
    },
    {
      title: "Ferramentas",
      cols: 2,
      items: [
        { label: "Indicadores", icon: "indicators", onClick: onIndicators },
        soon("Comparar", "compare"),
        { label: "Alertas", icon: "alerts", onClick: onAlerts },
        { label: "Replay de barras", icon: "replay", onClick: onReplay },
      ],
    },
    {
      cols: 3,
      items: [
        {
          label: "Modelos de indicadores",
          icon: "templates",
          onClick: onIndicators,
        },
        soon("Tipo de gráfico", "chartType"),
        soon("Árvore de objetos", "objectTree"),
      ],
    },
    {
      cols: 3,
      items: [
        { label: "Desenhar", icon: "IconPencil", onClick: onDraw },
        {
          label: "Buscar ativo",
          icon: "IconMagnifyingGlass",
          onClick: () => setPanel("search"),
        },
        {
          label: "Ir para data",
          icon: "IconCalendarClock",
          onClick: () => setPanel("goto"),
        },
      ],
    },
    {
      cols: 2,
      items: [
        {
          label: "Conector TradingView → MT5",
          icon: "IconArrowsRepeat",
          onClick: () => onJournal("connector"),
        },
        {
          label: "Guardião de risco",
          icon: "IconShieldCheck",
          onClick: () => setView("guard"),
        },
      ],
    },
    {
      title: "Informações",
      cols: 2,
      items: [
        {
          label: "Detalhes do ativo",
          icon: "info",
          onClick: () => setOverview(symbol),
        },
        {
          label: "Financeiro",
          icon: "financials",
          onClick: () => setOverview(symbol, "financials"),
        },
        {
          label: "Previsão",
          icon: "forecast",
          onClick: () => setOverview(symbol, "forecast"),
        },
        {
          label: "Análise técnica",
          icon: "technicals",
          onClick: () => setOverview(symbol, "technicals"),
        },
        {
          label: "Diário de trades",
          icon: "IconNotebook",
          onClick: () => onJournal("summary"),
        },
        {
          label: "Explorar mercados",
          icon: "IconCompassRound",
          onClick: () => setView("explore"),
        },
      ],
    },
    {
      title: "Mais",
      cols: 2,
      items: [
        { label: "Pine Editor", icon: "pine", onClick: onPine },
        { label: "Imagem do gráfico", icon: "IconCamera1", onClick: onSnapshot },
        soon("Atalho de voz", "voice"),
      ],
    },
    {
      cols: 1,
      items: [soon("Publicar ideia", "idea")],
    },
  ];
}

function ChartViewport({
  symbol,
  tf,
  candles,
  feed,
  replay,
  draw,
  drawings,
  settings,
  digits,
  goTo,
  label,
  rail,
  settingsOpen,
  onDrawSettings,
  name,
  alerts,
  boxRef,
  onContextMenu,
  overlay,
  resetKey,
}: {
  alerts: { id: string; price: number; label?: string }[];
  boxRef: React.RefObject<HTMLDivElement | null>;
  onContextMenu: (at: ChartPointer) => void;
  overlay: React.ReactNode;
  resetKey: number;
  symbol: string;
  name: string;
  tf: string;
  candles: Candle[];
  feed: ChartFeed;
  replay: ReturnType<typeof useReplay>;
  draw: ReturnType<typeof useDrawingState>;
  drawings: Drawing[];
  settings: ReturnType<typeof useTrading>["settings"];
  digits: number;
  goTo: Date | null;
  label: string;
  rail: boolean;
  settingsOpen: boolean;
  onDrawSettings: () => void;
}) {
  const { tool, selectedId } = draw;
  const orderOpen = useDraft().open && !replay.active;
  const chartData = replay.active ? replay.replayData : candles;
  const pine = usePineOutputs(chartData);
  const grid = useGrid();
  const linked = grid.layout !== "1" && grid.syncCrosshair;
  return (
    <div
      className={cn(
        "relative min-h-0 flex-1 overflow-hidden",
        replay.active && "pt-9"
      )}
      ref={boxRef}
    >
      {candles.length > 0 ? (
        <div
          className={cn(
            "absolute inset-x-0 top-0 bottom-0",
            "[&_svg]:select-none",
            // Phones: the chart stays above the order sheet (lines visible)
            orderOpen && "max-md:bottom-[46%]"
          )}
        >
          <SVGChart
            commands
            data={chartData}
            drawingProps={{
              drawings,
              selectedId,
              activeTool: tool,
              onDrawingsChange: draw.change,
              onSelectedChange: draw.setSelectedId,
              onToolDone: () => draw.setTool(null),
              onContextMenu,
              alerts,
              shareCrosshair: linked,
              showSharedCrosshair: linked,
            }}
            followLast={replay.active && replay.playing}
            goToDate={replay.active ? undefined : goTo}
            key={`${symbol}-${tf}-${resetKey}`}
            onReachStart={replay.active ? undefined : feed.loadOlder}
            pine={pine}
            settings={{ ...settings, precision: digits }}
          />
        </div>
      ) : null}
      <FloatingTimeframes onTf={setTimeframe} tf={tf} />
      <FavoritesBar active={tool} onPick={draw.actions.onPick} />
      {overlay}
      <ChartStatus
        candles={candles}
        ea={feed.ea}
        error={feed.error}
        liveSymbol={feed.liveSymbol}
        loading={feed.candles === null}
        onRetry={feed.reload}
        source={feed.source}
      />
      <ReplayControls
        precision={digits}
        replay={replay}
        symbol={symbol}
        timezone={settings.timezone}
      />
      <DrawOverlays
        draw={draw}
        label={label}
        onSettings={onDrawSettings}
        rail={rail}
        settingsOpen={settingsOpen}
      />
      {replay.active ? null : (
        <ChartTrade chartSymbol={symbol} label={label} name={name} />
      )}
    </div>
  );
}

const visibleDrawings = (drawings: Drawing[], hidden: boolean) =>
  hidden ? drawings.map((d) => ({ ...d, visible: false })) : drawings;

function DrawOverlays({
  draw,
  rail,
  label,
  settingsOpen,
  onSettings,
}: {
  draw: ReturnType<typeof useDrawingState>;
  rail: boolean;
  label: string;
  settingsOpen: boolean;
  onSettings: () => void;
}) {
  const { tool, selected } = draw;
  return (
    <>
      {rail ? <ToolRail floating {...draw.actions} /> : null}
      {tool ? (
        <DrawHint onCancel={() => draw.setTool(null)} tool={tool} />
      ) : null}
      {draw.askClear ? (
        <ConfirmClear
          count={draw.actions.count}
          label={label}
          onCancel={() => draw.setAskClear(false)}
          onConfirm={draw.clearAll}
        />
      ) : null}
      {selected && !settingsOpen && !tool ? (
        <DrawingPropertiesBar
          className="no-scrollbar max-w-[calc(100%-16px)] overflow-x-auto"
          drawing={selected}
          onClone={draw.clone}
          onDelete={draw.remove}
          onDrawingUpdate={draw.update}
          onSettings={onSettings}
          onStyleUpdate={(s: Partial<DrawingStyle>) =>
            draw.update({ style: { ...selected.style, ...s } })
          }
          style={{
            bottom: 36,
            left: "50%",
            transform: "translateX(-50%)",
          }}
        />
      ) : null}
    </>
  );
}

function ConfirmClear({
  count,
  label,
  onConfirm,
  onCancel,
}: {
  count: number;
  label: string;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  return (
    <div className="absolute top-2 left-1/2 z-40 flex -translate-x-1/2 items-center gap-2 rounded-full border bg-card/95 py-1 pr-1 pl-3 text-xs shadow-lg backdrop-blur">
      <span className="whitespace-nowrap">
        Apagar {count} desenhos de {label}?
      </span>
      <button
        className="rounded-full bg-destructive px-2.5 py-1 font-medium text-white"
        onClick={onConfirm}
        type="button"
      >
        Apagar
      </button>
      <button
        className="rounded-full bg-muted px-2.5 py-1 font-medium"
        onClick={onCancel}
        type="button"
      >
        Cancelar
      </button>
    </div>
  );
}

function DrawHint({
  tool,
  onCancel,
}: {
  tool: DrawToolType;
  onCancel: () => void;
}) {
  return (
    <div className="absolute top-2 left-1/2 z-40 flex -translate-x-1/2 items-center gap-2 rounded-full border bg-card/95 py-1 pr-1 pl-3 text-xs shadow-lg backdrop-blur">
      <span className="whitespace-nowrap">
        {toolLabel(tool)}: toque no gráfico
      </span>
      <button
        className="rounded-full bg-muted px-2.5 py-1 font-medium"
        onClick={onCancel}
        type="button"
      >
        Cancelar
      </button>
    </div>
  );
}

const SOURCE_LABEL: Record<FeedSource, string> = {
  binance: "Binance · tempo real",
  yahoo: "Yahoo Finance",
  mt5: "MT5 · tempo real",
};

function historyNote(ea: NonNullable<ChartFeed["ea"]>) {
  if (ea.loadingHistory) {
    return "Carregando histórico…";
  }
  if (!ea.historyStart) {
    return null;
  }
  return ea.ticksEnd
    ? "Fim do histórico de ticks da corretora"
    : "Início do histórico da corretora";
}

/** Online/offline dot and history notes when the candles come from the EA. */
function EaStatus({ ea }: { ea: NonNullable<ChartFeed["ea"]> }) {
  const silent = Math.round(ea.silentSec ?? 0);
  const note = historyNote(ea);
  return (
    <>
      <span
        className="pointer-events-none absolute bottom-9 left-2 flex items-center gap-1 text-[10px] text-muted-foreground/80"
        title={
          ea.online
            ? "O EA enviou dados nos últimos 30 s"
            : `Sem dados do EA há ${silent} s`
        }
      >
        <span
          className={cn(
            "size-1.5 rounded-full",
            ea.online ? "bg-emerald-500" : "bg-muted-foreground/60"
          )}
        />
        MT5 (EA) · {ea.online ? "online · tempo real" : "offline"}
      </span>
      {note ? (
        <span className="pointer-events-none absolute top-2 left-1/2 -translate-x-1/2 rounded-full border bg-card/90 px-2.5 py-0.5 text-[11px] text-muted-foreground shadow-sm">
          {note}
        </span>
      ) : null}
    </>
  );
}

function ChartStatus({
  candles,
  ea,
  error,
  loading,
  source,
  liveSymbol,
  onRetry,
}: {
  candles: Candle[];
  ea: ChartFeed["ea"];
  error: string | null;
  loading: boolean;
  source: FeedSource;
  liveSymbol?: string | null;
  onRetry: () => void;
}) {
  const delay = useTickDelay(liveSymbol);
  if (error) {
    return (
      <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 p-6 text-center">
        <p className="text-muted-foreground text-sm">{error}</p>
        <Button onClick={onRetry} size="sm" variant="outline">
          Tentar de novo
        </Button>
      </div>
    );
  }
  if (loading) {
    return (
      <div className="absolute inset-0 flex items-center justify-center">
        <Spinner />
      </div>
    );
  }
  if (candles.length === 0) {
    return null;
  }
  if (ea) {
    return <EaStatus ea={ea} />;
  }
  return (
    <span className="pointer-events-none absolute bottom-9 left-2 text-[10px] text-muted-foreground/70">
      {SOURCE_LABEL[source]}
      {liveSymbol && delay !== null && delay > -500 && delay < 60_000 ? (
        <span
          className={cn(
            "ml-1.5 font-medium tabular-nums",
            delay < 250
              ? "text-emerald-600 dark:text-emerald-400"
              : delay < 1000
                ? "text-amber-600 dark:text-amber-400"
                : "text-red-600 dark:text-red-400"
          )}
          title="Atraso do último tick: do MT5 até este aparelho (mediana dos últimos 30)"
        >
          ⚡ {Math.max(0, delay)} ms
        </span>
      ) : null}
    </span>
  );
}
