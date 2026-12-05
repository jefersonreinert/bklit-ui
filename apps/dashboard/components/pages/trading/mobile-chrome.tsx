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

const ROW = 22;
const SETTLE_MS = 120;

/**
 * iOS-style vertical wheel: the centered row is the value; scroll or tap a
 * neighbor to change it.
 */
export function Wheel<T extends string>({
  items,
  value,
  onChange,
  render,
  label,
  className,
}: {
  items: T[];
  value: T;
  onChange: (v: T) => void;
  render: (v: T, selected: boolean) => ReactNode;
  label: string;
  className?: string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const index = Math.max(0, items.indexOf(value));

  // Re-center when the value changes and when the wheel becomes visible
  // (scrollTop can't be set while a parent is display: none).
  useEffect(() => {
    const el = ref.current;
    if (!el) {
      return;
    }
    const align = () => {
      if (el.clientHeight > 0 && Math.round(el.scrollTop / ROW) !== index) {
        el.scrollTo({ top: index * ROW });
      }
    };
    align();
    const ro = new ResizeObserver(align);
    ro.observe(el);
    return () => ro.disconnect();
  }, [index]);

  const onScroll = () => {
    if (timer.current) {
      clearTimeout(timer.current);
    }
    timer.current = setTimeout(() => {
      const el = ref.current;
      if (!el) {
        return;
      }
      const next = items[Math.round(el.scrollTop / ROW)];
      if (next && next !== value) {
        onChange(next);
      }
    }, SETTLE_MS);
  };

  return (
    <div
      aria-label={label}
      className={cn(
        "no-scrollbar relative h-[66px] snap-y snap-mandatory overflow-y-auto overscroll-contain py-[22px]",
        className
      )}
      onScroll={onScroll}
      ref={ref}
      role="listbox"
    >
      {items.map((it) => (
        <button
          aria-selected={it === value}
          className={cn(
            "block h-[22px] w-full snap-center truncate text-left leading-[22px] transition-all",
            it === value
              ? "font-semibold text-[19px] text-foreground"
              : "text-[13px] text-muted-foreground/50"
          )}
          key={it}
          onClick={() => onChange(it)}
          role="option"
          type="button"
        >
          {render(it, it === value)}
        </button>
      ))}
    </div>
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
  const list = symbols.includes(symbol) ? symbols : [...symbols, symbol];
  const { tfFavorites } = useTrading();
  const tfIds = tfOptions(tfFavorites).map((t) => t.id);
  return (
    <div className="relative flex shrink-0 items-center gap-1 border-t px-3 md:hidden">
      <Wheel
        className="w-[38%] shrink-0"
        items={list}
        label="Ativo"
        onChange={onSymbol}
        render={(s, selected) => (
          <span className="flex min-w-0 items-center gap-1.5">
            <SymbolIcon
              className={cn(
                "shrink-0",
                selected
                  ? "size-[18px] text-[8px]"
                  : "size-3.5 text-[6px] opacity-50"
              )}
              label={labelOf(s)}
              symbol={s}
            />
            <span className="truncate">{labelOf(s)}</span>
          </span>
        )}
        value={symbol}
      />
      <Wheel
        className="w-14 shrink-0"
        items={tfIds.includes(tf) ? tfIds : [...tfIds, tf]}
        label="Tempo gráfico"
        onChange={onTf}
        render={tfDisplay}
        value={tf}
      />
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
