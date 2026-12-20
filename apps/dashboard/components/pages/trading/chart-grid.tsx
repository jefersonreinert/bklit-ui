"use client";

import { type ReactNode, useMemo, useRef, useState } from "react";
import { Spinner } from "@/components/ui/spinner";
import { Icon } from "@/lib/icons";
import {
  GRID_LAYOUTS,
  type GridLayout,
  type GridPane,
  closePane,
  setGridLayout,
  setPane,
  updateGrid,
  useAlerts,
  useGrid,
} from "@/lib/markets/chart-extras";
import {
  type ChartFeed,
  useChartCandles,
  useWebChartCandles,
} from "@/lib/markets/chart-feed";
import {
  autoDigits,
  formatPx,
  labelOf,
  setDrawings,
  setSymbol,
  setTimeframe,
  tfDisplay,
  tfOptions,
  useTrading,
  type WatchItem,
} from "@/lib/markets/trading";
import { cn } from "@/lib/utils";
import { FloatingMenu, type MenuEntry } from "./chart-menus";
import { SVGChart } from "./mt5/SVGChart";
import { SymbolIcon } from "./symbol-icon";
import { SymbolSearch } from "./symbol-search";

/**
 * Several charts on one screen (TradingView's layouts): the main chart plus
 * up to three panes, each with its own symbol and interval, or synced to the
 * main one (same symbol in other intervals = multi-timeframe analysis). The
 * crosshair time is shared. Desktop only; phones keep one chart.
 */

const GRID_CLASS: Record<GridLayout, string> = {
  "1": "grid-cols-1 grid-rows-1",
  "2v": "md:grid-cols-2 md:grid-rows-1",
  "2h": "md:grid-cols-1 md:grid-rows-2",
  "3l": "md:grid-cols-2 md:grid-rows-2",
  "3v": "md:grid-cols-3 md:grid-rows-1",
  "3h": "md:grid-cols-1 md:grid-rows-3",
  "4": "md:grid-cols-2 md:grid-rows-2",
};

/** Schematic of a layout: rects in a 30×20 box. */
const SHAPES: Record<GridLayout, [number, number, number, number][]> = {
  "1": [[0, 0, 30, 20]],
  "2v": [[0, 0, 14.5, 20], [15.5, 0, 14.5, 20]],
  "2h": [[0, 0, 30, 9.5], [0, 10.5, 30, 9.5]],
  "3l": [[0, 0, 14.5, 20], [15.5, 0, 14.5, 9.5], [15.5, 10.5, 14.5, 9.5]],
  "3v": [[0, 0, 9.3, 20], [10.35, 0, 9.3, 20], [20.7, 0, 9.3, 20]],
  "3h": [[0, 0, 30, 6], [0, 7, 30, 6], [0, 14, 30, 6]],
  "4": [[0, 0, 14.5, 9.5], [15.5, 0, 14.5, 9.5], [0, 10.5, 14.5, 9.5], [15.5, 10.5, 14.5, 9.5]],
};

function Shape({ id, active }: { id: GridLayout; active?: boolean }) {
  return (
    <svg aria-hidden="true" className="h-5 w-[30px]" viewBox="0 0 30 20">
      {SHAPES[id].map(([x, y, w, h], i) => (
        <rect
          fill="currentColor"
          fillOpacity={active ? (i === 0 ? 0.9 : 0.55) : i === 0 ? 0.45 : 0.25}
          height={h}
          // biome-ignore lint/suspicious/noArrayIndexKey: fixed shape
          key={i}
          rx={1.5}
          width={w}
          x={x}
          y={y}
        />
      ))}
    </svg>
  );
}

/** Top bar button: pick the layout and the sync options. */
export function LayoutPicker({
  symbol,
  tf,
  suggestions,
}: {
  symbol: string;
  tf: string;
  suggestions: string[];
}) {
  const grid = useGrid();
  const btn = useRef<HTMLButtonElement>(null);
  const [rect, setRect] = useState<DOMRect | null>(null);
  const multi = grid.layout !== "1";
  const entries: MenuEntry[] = [
    {
      kind: "custom",
      node: (
        <div className="grid grid-cols-4 gap-1 p-1.5">
          {GRID_LAYOUTS.map((l) => (
            <button
              aria-pressed={grid.layout === l.id}
              className={cn(
                "flex flex-col items-center gap-1 rounded-lg px-1 py-2 text-[10px] text-muted-foreground transition-colors hover:bg-foreground/[0.07] hover:text-foreground",
                grid.layout === l.id && "bg-foreground/[0.09] text-foreground"
              )}
              key={l.id}
              onClick={() => setGridLayout(l.id, { symbol, tf }, suggestions)}
              title={l.name}
              type="button"
            >
              <Shape active={grid.layout === l.id} id={l.id} />
              <span className="leading-tight">{l.name}</span>
            </button>
          ))}
        </div>
      ),
    },
    { kind: "sep" },
    { kind: "label", label: "Sincronizar entre gráficos" },
    {
      label: "Mesmo ativo (vários intervalos)",
      icon: "IconChainLink1",
      checked: grid.syncSymbol,
      keepOpen: true,
      disabled: !multi,
      onClick: () => updateGrid({ syncSymbol: !grid.syncSymbol }),
    },
    {
      label: "Mesmo intervalo",
      icon: "IconClock",
      checked: grid.syncTf,
      keepOpen: true,
      disabled: !multi,
      onClick: () => updateGrid({ syncTf: !grid.syncTf }),
    },
    {
      label: "Mira (data e hora)",
      icon: "IconArrowsAllSides",
      checked: grid.syncCrosshair,
      keepOpen: true,
      disabled: !multi,
      onClick: () => updateGrid({ syncCrosshair: !grid.syncCrosshair }),
    },
    { kind: "sep" },
    {
      label: "Análise multi-tempo deste ativo",
      icon: "IconLayoutDashboard",
      hint: "4 gráficos",
      onClick: () => {
        setGridLayout("4", { symbol, tf }, suggestions);
        updateGrid({ syncSymbol: true, syncTf: false });
      },
    },
    {
      label: "Voltar para 1 gráfico",
      icon: "IconExpand",
      disabled: !multi,
      onClick: () => setGridLayout("1", { symbol, tf }, suggestions),
    },
  ];
  return (
    <>
      <button
        aria-label="Layout de gráficos"
        className={cn(
          "flex h-8 shrink-0 items-center gap-1 rounded-md px-1.5 text-foreground/85 transition-colors hover:bg-foreground/10 hover:text-foreground",
          multi && "bg-foreground/[0.08]"
        )}
        onClick={() => setRect(rect ? null : (btn.current?.getBoundingClientRect() ?? null))}
        ref={btn}
        title="Layout: vários gráficos na tela"
        type="button"
      >
        <Shape active id={grid.layout} />
      </button>
      {rect ? (
        <FloatingMenu entries={entries} onClose={() => setRect(null)} where={{ rect }} width={300} />
      ) : null}
    </>
  );
}

/** The main chart and the extra panes, in the chosen layout. */
export function ChartGrid({
  main,
  ea,
  watchlist,
}: {
  main: ReactNode;
  ea: boolean;
  watchlist: WatchItem[];
}) {
  const grid = useGrid();
  const { symbol, tf } = useTrading();
  const multi = grid.layout !== "1" && grid.panes.length > 0;
  if (!multi) {
    return <>{main}</>;
  }
  return (
    <div className={cn("grid min-h-0 flex-1 gap-px bg-border", GRID_CLASS[grid.layout])}>
      <div
        className={cn(
          "relative flex min-h-0 min-w-0 flex-col bg-background",
          grid.layout === "3l" && "md:row-span-2"
        )}
      >
        <span className="pointer-events-none absolute top-0 left-0 z-10 hidden h-0.5 w-full bg-foreground/50 md:block" />
        {main}
      </div>
      {grid.panes.map((p, i) => (
        <MiniPane
          ea={ea}
          index={i}
          // biome-ignore lint/suspicious/noArrayIndexKey: panes are positional
          key={i}
          mainSymbol={symbol}
          mainTf={tf}
          pane={p}
          syncCrosshair={grid.syncCrosshair}
          syncSymbol={grid.syncSymbol}
          syncTf={grid.syncTf}
          watchlist={watchlist}
        />
      ))}
    </div>
  );
}

interface PaneProps {
  index: number;
  pane: GridPane;
  ea: boolean;
  mainSymbol: string;
  mainTf: string;
  syncSymbol: boolean;
  syncTf: boolean;
  syncCrosshair: boolean;
  watchlist: WatchItem[];
}

function MiniPane(p: PaneProps) {
  const symbol = p.syncSymbol ? p.mainSymbol : p.pane.symbol;
  const tf = p.syncTf ? p.mainTf : p.pane.tf;
  const label = p.watchlist.find((w) => w.symbol === symbol)?.label ?? labelOf(symbol);
  return p.ea ? (
    <PaneEa {...p} label={label} symbol={symbol} tf={tf} />
  ) : (
    <PaneWeb {...p} label={label} symbol={symbol} tf={tf} />
  );
}

type Resolved = PaneProps & { symbol: string; tf: string; label: string };

function PaneEa(p: Resolved) {
  const { tfAlignUtc } = useTrading();
  const feed = useChartCandles(p.symbol, p.label, p.tf, tfAlignUtc);
  return <PaneView {...p} feed={feed} />;
}

function PaneWeb(p: Resolved) {
  const feed = useWebChartCandles(p.symbol, p.tf, p.label);
  return <PaneView {...p} feed={feed} />;
}

function PaneView({ feed, ...p }: Resolved & { feed: ChartFeed }) {
  const data = useTrading();
  const alerts = useAlerts();
  const [search, setSearch] = useState(false);
  const [tfRect, setTfRect] = useState<DOMRect | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const candles = feed.candles ?? [];
  const last = candles.at(-1);
  const prev = candles.at(-2);
  const digits = autoDigits(p.symbol, last?.close ?? 1, feed.digits);
  const settings = useMemo(
    () => ({ ...data.settings, precision: data.settings.precision >= 0 ? data.settings.precision : digits }),
    [data.settings, digits]
  );
  const change = last && prev ? ((last.close - prev.close) / prev.close) * 100 : 0;
  const drawings = data.drawings[p.symbol] ?? [];
  const paneAlerts = alerts
    .filter((a) => a.symbol === p.symbol && !a.firedAt)
    .map((a) => ({ id: a.id, price: a.price }));
  const tfEntries: MenuEntry[] = tfOptions(data.tfFavorites).map((o) => ({
    label: `${o.label} · ${o.name}`,
    checked: o.id === p.tf,
    onClick: () => setPane(p.index, { tf: o.id }),
  }));
  const makeMain = () => {
    const old = { symbol: p.mainSymbol, tf: p.mainTf };
    setSymbol(p.symbol);
    setTimeframe(p.tf);
    if (!(p.syncSymbol || p.syncTf)) {
      setPane(p.index, old);
    }
  };
  return (
    <div className="relative hidden min-h-0 min-w-0 flex-col bg-background md:flex">
      <div className="flex h-8 shrink-0 items-center gap-1 border-b px-1.5">
        <button
          className="flex min-w-0 items-center gap-1.5 rounded-md px-1.5 py-0.5 hover:bg-foreground/[0.08] disabled:hover:bg-transparent"
          disabled={p.syncSymbol}
          onClick={() => setSearch(true)}
          title={p.syncSymbol ? "Sincronizado com o gráfico principal" : "Trocar ativo"}
          type="button"
        >
          <SymbolIcon className="size-4" label={p.label} symbol={p.symbol} />
          <span className="truncate font-semibold text-[12px]">{p.label}</span>
          {p.syncSymbol ? <Icon className="size-3 text-muted-foreground" name="IconChainLink1" /> : null}
        </button>
        <button
          className="rounded-md px-1.5 py-0.5 font-medium text-[12px] text-foreground/80 hover:bg-foreground/[0.08] disabled:opacity-60 disabled:hover:bg-transparent"
          disabled={p.syncTf}
          onClick={(e) => setTfRect(tfRect ? null : e.currentTarget.getBoundingClientRect())}
          title={p.syncTf ? "Intervalo sincronizado" : "Trocar intervalo"}
          type="button"
        >
          {tfDisplay(p.tf)}
        </button>
        <span className="ml-1 truncate text-[12px] tabular-nums">
          {last ? formatPx(last.close, digits) : "—"}
          <span className={cn("ml-1.5", change > 0 ? "text-emerald-600 dark:text-emerald-400" : change < 0 ? "text-red-600 dark:text-red-400" : "text-muted-foreground")}>
            {last && prev ? `${change > 0 ? "+" : ""}${change.toFixed(2)}%` : ""}
          </span>
        </span>
        <span className="flex-1" />
        <button
          aria-label="Tornar gráfico principal"
          className="flex size-6 items-center justify-center rounded-md text-muted-foreground hover:bg-foreground/[0.08] hover:text-foreground"
          onClick={makeMain}
          title="Tornar principal (troca com o gráfico grande)"
          type="button"
        >
          <Icon className="size-3.5" name="IconExpand" />
        </button>
        <button
          aria-label="Fechar gráfico"
          className="flex size-6 items-center justify-center rounded-md text-muted-foreground hover:bg-foreground/[0.08] hover:text-destructive"
          onClick={() => closePane(p.index)}
          title="Fechar este gráfico"
          type="button"
        >
          ×
        </button>
      </div>
      <div className="relative min-h-0 flex-1">
        {candles.length > 0 ? (
          <div className="absolute inset-0">
            <SVGChart
              data={candles}
              drawingProps={{
                drawings,
                selectedId: selected,
                activeTool: null,
                onDrawingsChange: (next) => setDrawings(p.symbol, next),
                onSelectedChange: setSelected,
                onToolDone: () => undefined,
                alerts: paneAlerts,
                shareCrosshair: p.syncCrosshair,
                showSharedCrosshair: p.syncCrosshair,
                onDoubleClick: makeMain,
              }}
              key={`${p.symbol}-${p.tf}`}
              onReachStart={feed.loadOlder}
              settings={settings}
            />
          </div>
        ) : null}
        {feed.candles === null ? (
          <div className="absolute inset-0 flex items-center justify-center">
            <Spinner />
          </div>
        ) : null}
        {feed.error ? (
          <div className="absolute inset-0 flex items-center justify-center p-4 text-center text-muted-foreground text-xs">
            {feed.error}
          </div>
        ) : null}
      </div>
      <SymbolSearch
        onClose={() => setSearch(false)}
        onPick={(s) => {
          setPane(p.index, { symbol: s });
          setSearch(false);
        }}
        open={search}
        watchlist={p.watchlist}
      />
      {tfRect ? (
        <FloatingMenu entries={tfEntries} onClose={() => setTfRect(null)} where={{ rect: tfRect }} width={220} />
      ) : null}
    </div>
  );
}
