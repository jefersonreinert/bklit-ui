"use client";

import { type ReactNode, useEffect, useRef, useState } from "react";
import { FloatingButton } from "@/components/dashboard/floating-button";
import { Icon, type IconName } from "@/lib/icons";
import { tfDisplay, tfOptions, useTrading } from "@/lib/markets/trading";
import { cn } from "@/lib/utils";
import { SymbolIcon } from "./symbol-icon";

/**
 * Phone chrome like TradingView's app: the tabs (Watchlist, Chart,
 * Explore…) in a floating button and the chart toolbar with symbol and timeframe wheels.
 */

export type MobileView =
  | "list"
  | "chart"
  | "explore"
  | "trade"
  | "journal"
  | "guard";

interface Tab {
  view: MobileView;
  label: string;
  icon: IconName;
}

const TABS: Tab[] = [
  { view: "list", label: "Watchlist", icon: "IconListBullets" },
  { view: "chart", label: "Gráfico", icon: "IconTradingViewCandles" },
  { view: "explore", label: "Explorar", icon: "IconCompassRound" },
  { view: "trade", label: "Operar", icon: "IconCalculator" },
  { view: "journal", label: "Diário", icon: "IconNotebook" },
  { view: "guard", label: "Proteção", icon: "IconShieldCheck" },
];

/**
 * Phone: the tabs live in one floating button (drag it anywhere) showing
 * the current tab's icon; tapping it opens the tabs around it. The
 * spacer keeps content clear of the iPhone home indicator.
 */
export function TabBar({
  view,
  onView,
}: {
  view: MobileView;
  onView: (v: MobileView) => void;
}) {
  const [open, setOpen] = useState(false);
  const current = TABS.find((t) => t.view === view) ?? (TABS[0] as Tab);
  return (
    <>
      <div className="h-[env(safe-area-inset-bottom)] shrink-0 md:hidden" />
      <div className="md:hidden">
        {open ? (
          <button
            aria-label="Fechar abas"
            className="fixed inset-0 z-40 cursor-default"
            onClick={() => setOpen(false)}
            type="button"
          />
        ) : null}
        <FloatingButton
          expanded={open}
          fallback={{ fx: 1, fy: 0.62 }}
          label={`Abas · ${current.label}`}
          onTap={() => setOpen((o) => !o)}
          panel={({ below, right }) =>
            open ? (
              <div
                className={cn(
                  "absolute flex w-44 flex-col rounded-2xl border bg-popover/95 p-1 shadow-black/30 shadow-xl backdrop-blur-xl",
                  below ? "top-full mt-2" : "bottom-full mb-2",
                  right ? "left-0" : "right-0"
                )}
              >
                {TABS.map((t) => (
                  <button
                    aria-current={t.view === view ? "page" : undefined}
                    className={cn(
                      "flex items-center gap-3 rounded-xl px-3 py-2.5 text-left text-sm active:bg-muted",
                      t.view === view
                        ? "bg-muted font-semibold text-foreground"
                        : "text-muted-foreground"
                    )}
                    key={t.view}
                    onClick={() => {
                      setOpen(false);
                      onView(t.view);
                    }}
                    type="button"
                  >
                    <Icon className="size-5" name={t.icon} />
                    {t.label}
                  </button>
                ))}
              </div>
            ) : null
          }
          size={48}
          storageKey="cb:fab:trading-tabs"
        >
          <Icon
            className="pointer-events-none size-6"
            name={open ? "IconCrossSmall" : current.icon}
          />
        </FloatingButton>
      </div>
    </>
  );
}

const SETTLE_MS = 140;

/**
 * Horizontal glass picker over the toolbar, like TradingView's on iPhone:
 * swipe and the item that stops in the middle becomes the value; tap one
 * to pick it and close.
 */
function GlassPicker<T extends string>({
  items,
  value,
  onChange,
  render,
  label,
  onClose,
}: {
  items: T[];
  value: T;
  onChange: (v: T) => void;
  render: (v: T) => ReactNode;
  label: string;
  onClose: () => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const valueRef = useRef(value);
  valueRef.current = value;

  // Open with the current value in the middle
  useEffect(() => {
    const el = ref.current;
    const sel = el?.querySelector<HTMLElement>("[aria-selected=true]");
    if (el && sel) {
      el.scrollLeft = sel.offsetLeft + sel.offsetWidth / 2 - el.clientWidth / 2;
    }
  }, []);

  const onScroll = () => {
    if (timer.current) {
      clearTimeout(timer.current);
    }
    timer.current = setTimeout(() => {
      const el = ref.current;
      if (!el) {
        return;
      }
      const mid = el.scrollLeft + el.clientWidth / 2;
      let best: T | null = null;
      let dist = Number.POSITIVE_INFINITY;
      for (const b of el.querySelectorAll<HTMLElement>("[data-v]")) {
        const d = Math.abs(b.offsetLeft + b.offsetWidth / 2 - mid);
        if (d < dist) {
          dist = d;
          best = b.dataset.v as T;
        }
      }
      if (best && best !== valueRef.current) {
        onChange(best);
      }
    }, SETTLE_MS);
  };

  return (
    <>
      <button
        aria-label="Fechar seletor"
        className="fixed inset-0 z-40 cursor-default"
        onClick={onClose}
        type="button"
      />
      <div className="absolute inset-x-2 bottom-full z-50 mb-2 overflow-hidden rounded-full border border-white/25 bg-background/75 shadow-black/25 shadow-xl ring-1 ring-black/5 backdrop-blur-2xl backdrop-saturate-150 dark:border-white/10">
        <div
          aria-label={label}
          className="no-scrollbar flex snap-x snap-mandatory items-center gap-1 overflow-x-auto overscroll-contain px-[42%] py-1.5"
          onScroll={onScroll}
          ref={ref}
          role="listbox"
        >
          {items.map((it) => (
            <button
              aria-selected={it === value}
              className={cn(
                "flex h-11 shrink-0 snap-center items-center gap-2 whitespace-nowrap rounded-full px-4 font-medium text-[17px] transition-colors",
                it === value
                  ? "bg-foreground/10 text-foreground"
                  : "text-muted-foreground"
              )}
              data-v={it}
              key={it}
              onClick={() => {
                onChange(it);
                onClose();
              }}
              role="option"
              type="button"
            >
              {render(it)}
            </button>
          ))}
        </div>
      </div>
    </>
  );
}

function ToolButton({
  icon,
  label,
  onClick,
  active,
  disabled,
}: {
  icon: IconName;
  label: string;
  onClick: () => void;
  active?: boolean;
  disabled?: boolean;
}) {
  return (
    <button
      aria-label={label}
      aria-pressed={active}
      className={cn(
        "flex size-10 shrink-0 items-center justify-center rounded-lg text-foreground disabled:opacity-30",
        active &&
          "bg-draw-accent/20 text-foreground ring-1 ring-draw-accent ring-inset"
      )}
      disabled={disabled}
      onClick={onClick}
      title={label}
      type="button"
    >
      <Icon className="size-6" name={icon} />
    </button>
  );
}

export interface MoreAction {
  label: string;
  icon: IconName;
  onClick: () => void;
}

function MoreMenu({
  actions,
  onClose,
}: {
  actions: MoreAction[];
  onClose: () => void;
}) {
  return (
    <>
      <button
        aria-label="Fechar menu"
        className="fixed inset-0 z-40 cursor-default"
        onClick={onClose}
        type="button"
      />
      <div className="absolute right-2 bottom-full z-50 mb-2 flex min-w-48 flex-col rounded-xl border bg-popover p-1 shadow-xl">
        {actions.map((a) => (
          <button
            className="flex items-center gap-3 rounded-lg px-3 py-2.5 text-left text-sm hover:bg-muted"
            key={a.label}
            onClick={() => {
              a.onClick();
              onClose();
            }}
            type="button"
          >
            <Icon className="size-4" name={a.icon} />
            {a.label}
          </button>
        ))}
      </div>
    </>
  );
}

export function ChartToolbar({
  symbols,
  symbol,
  labelOf,
  onSymbol,
  tf,
  onTf,
  drawing,
  onDraw,
  replay,
  onReplay,
  canUndo,
  onUndo,
  more,
}: {
  symbols: string[];
  symbol: string;
  labelOf: (s: string) => string;
  onSymbol: (s: string) => void;
  tf: string;
  onTf: (tf: string) => void;
  drawing: boolean;
  onDraw: () => void;
  replay: boolean;
  onReplay: () => void;
  canUndo: boolean;
  onUndo: () => void;
  more: MoreAction[];
}) {
  const [menu, setMenu] = useState(false);
  const [picker, setPicker] = useState<"symbol" | "tf" | null>(null);
  const list = symbols.includes(symbol) ? symbols : [...symbols, symbol];
  const { tfFavorites } = useTrading();
  const tfIds = tfOptions(tfFavorites).map((t) => t.id);
  const symbolView = (s: string) => (
    <>
      <SymbolIcon
        className="size-6 shrink-0 text-[9px]"
        label={labelOf(s)}
        symbol={s}
      />
      {labelOf(s)}
    </>
  );
  return (
    <div className="relative flex shrink-0 items-center gap-1 border-t px-2 py-1 md:hidden">
      <button
        aria-expanded={picker === "symbol"}
        aria-label="Trocar ativo"
        className="flex h-10 min-w-0 items-center gap-2 rounded-full px-2 font-semibold text-[17px] active:bg-muted"
        onClick={() => setPicker(picker === "symbol" ? null : "symbol")}
        type="button"
      >
        <span className="flex min-w-0 items-center gap-2 truncate">
          {symbolView(symbol)}
        </span>
      </button>
      <button
        aria-expanded={picker === "tf"}
        aria-label="Trocar tempo gráfico"
        className="flex h-10 shrink-0 items-center rounded-full px-3 font-semibold text-[17px] active:bg-muted"
        onClick={() => setPicker(picker === "tf" ? null : "tf")}
        type="button"
      >
        {tfDisplay(tf)}
      </button>
      {picker === "symbol" ? (
        <GlassPicker
          items={list}
          label="Ativo"
          onChange={onSymbol}
          onClose={() => setPicker(null)}
          render={symbolView}
          value={symbol}
        />
      ) : null}
      {picker === "tf" ? (
        <GlassPicker
          items={tfIds.includes(tf) ? tfIds : [...tfIds, tf]}
          label="Tempo gráfico"
          onChange={onTf}
          onClose={() => setPicker(null)}
          render={tfDisplay}
          value={tf}
        />
      ) : null}
      <div className="ml-auto flex items-center">
        <ToolButton
          active={drawing}
          icon="IconPencil"
          label="Desenhar"
          onClick={onDraw}
        />
        <ToolButton
          active={replay}
          icon="IconReplay"
          label="Replay"
          onClick={onReplay}
        />
        <ToolButton
          icon="IconDotGrid1x3Horizontal"
          label="Mais"
          onClick={() => setMenu(!menu)}
        />
        <ToolButton
          disabled={!canUndo}
          icon="IconArrowUndoUp"
          label="Desfazer último desenho"
          onClick={onUndo}
        />
      </div>
      {menu ? <MoreMenu actions={more} onClose={() => setMenu(false)} /> : null}
    </div>
  );
}
