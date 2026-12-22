"use client";

import type { ReactNode } from "react";
import { Icon, type IconName } from "@/lib/icons";
import { useAlerts } from "@/lib/markets/chart-extras";
import { formatPx, type Quote } from "@/lib/markets/trading";
import { cn } from "@/lib/utils";
import { ChartClock } from "./chart-clock";
import { LayoutPicker } from "./chart-grid";
import { IntervalMenu, useBarIntervals } from "./interval-menu";
import { LayoutMenuButton } from "./layout-manager";
import { SymbolIcon } from "./symbol-icon";
import { changeClass, pct } from "./trading-watchlist";

/**
 * Desktop top bar like TradingView's: the symbol (opens the asset search),
 * every timeframe in a row, the analysis tools, undo / redo, the price,
 * then the screen's other tools. Phones keep their own bar.
 */

function Sep() {
  return <span className="mx-1 h-5 w-px shrink-0 bg-border" />;
}

function TextButton({
  icon,
  label,
  onClick,
  active,
  title,
}: {
  icon: IconName;
  label: string;
  onClick: () => void;
  active?: boolean;
  title?: string;
}) {
  return (
    <button
      aria-pressed={active}
      className={cn(
        "flex h-8 shrink-0 items-center gap-1.5 rounded-md px-2 text-[13px] text-foreground/85 transition-colors hover:bg-foreground/10 hover:text-foreground",
        active && "bg-foreground text-background hover:bg-foreground/90 hover:text-background"
      )}
      onClick={onClick}
      title={title ?? label}
      type="button"
    >
      <Icon className="size-[18px]" name={icon} />
      <span className="hidden xl:inline">{label}</span>
    </button>
  );
}

function IconButton({
  icon,
  label,
  onClick,
  disabled,
  flip,
}: {
  icon: IconName;
  label: string;
  onClick: () => void;
  disabled?: boolean;
  flip?: boolean;
}) {
  return (
    <button
      aria-label={label}
      className="flex size-8 shrink-0 items-center justify-center rounded-md text-foreground/85 transition-colors hover:bg-foreground/10 hover:text-foreground disabled:opacity-30 disabled:hover:bg-transparent"
      disabled={disabled}
      onClick={onClick}
      title={label}
      type="button"
    >
      <Icon className={cn("size-[18px]", flip && "-scale-x-100")} name={icon} />
    </button>
  );
}

export interface DesktopTopBarProps {
  symbol: string;
  label: string;
  name: string;
  price: number | undefined;
  change: Quote | undefined;
  digits: number;
  tf: string;
  onTf: (tf: string) => void;
  onSearch: () => void;
  onIndicators: () => void;
  onPine: () => void;
  replayActive: boolean;
  onReplay: () => void;
  canUndo: boolean;
  canRedo: boolean;
  onUndo: () => void;
  onRedo: () => void;
  onOverview: () => void;
  onExplore: () => void;
  onTrade: () => void;
  onJournal: () => void;
  onGuard: () => void;
  onConnector: () => void;
  onGoTo: () => void;
  onSettings: () => void;
  /** Keyboard shortcuts of the charts. */
  onHotkeys: () => void;
  onWatchlist: () => void;
  onAlerts: () => void;
  onLayouts: () => void;
  onSnapshot: () => void;
  /** Chart timezone (clock) */
  timezone: string;
  /** Symbols offered to new multi-chart panes */
  suggestions: string[];
  /** Extra content at the far right (optional). */
  children?: ReactNode;
}

export function DesktopTopBar(p: DesktopTopBarProps) {
  const options = useBarIntervals(p.tf);
  const alerts = useAlerts();
  const activeAlerts = alerts.filter((a) => !a.firedAt).length;
  const diff =
    p.price !== undefined && p.change ? p.price - p.change.prevClose : 0;
  const diffPct = p.change?.prevClose ? (diff / p.change.prevClose) * 100 : 0;
  return (
    <div className="trading-chrome no-scrollbar hidden h-11 shrink-0 items-center gap-0.5 overflow-x-auto border-b px-2 md:flex">
      {/* Symbol: opens the same asset search as Explorar */}
      <button
        className="flex h-8 max-w-52 shrink-0 items-center gap-2 rounded-full bg-foreground/[0.08] pr-2.5 pl-1.5 text-left transition-colors hover:bg-foreground/[0.14]"
        onClick={p.onSearch}
        title={`${p.name} · procurar ativo`}
        type="button"
      >
        <SymbolIcon className="size-5" label={p.label} symbol={p.symbol} />
        <span className="min-w-0 truncate font-semibold text-[13px]">
          {p.label}
        </span>
        <Icon
          className="size-3.5 shrink-0 text-muted-foreground"
          name="IconMagnifyingGlass"
        />
      </button>
      <Sep />
      {/* Every timeframe, like TradingView's favourites row */}
      <div className="flex shrink-0 items-center">
        {options.map((t) => (
          <button
            aria-pressed={t.id === p.tf}
            className={cn(
              "h-8 shrink-0 rounded-md px-1.5 text-[13px] transition-colors",
              t.id === p.tf
                ? "bg-foreground/[0.14] font-semibold text-foreground"
                : "text-foreground/70 hover:bg-foreground/10 hover:text-foreground"
            )}
            key={t.id}
            onClick={() => p.onTf(t.id)}
            title={t.name}
            type="button"
          >
            {t.label}
          </button>
        ))}
        <IntervalMenu onTf={p.onTf} tf={p.tf} />
      </div>
      <Sep />
      <LayoutPicker suggestions={p.suggestions} symbol={p.symbol} tf={p.tf} />
      <TextButton
        icon="IconLineChart2"
        label="Indicadores"
        onClick={p.onIndicators}
      />
      <TextButton icon="IconCode" label="Pine" onClick={p.onPine} title="Pine Editor" />
      <TextButton
        active={p.replayActive}
        icon="IconReplay"
        label="Replay"
        onClick={p.onReplay}
      />
      <button
        aria-label="Alertas de preço"
        className="relative flex h-8 shrink-0 items-center gap-1.5 rounded-md px-2 text-[13px] text-foreground/85 transition-colors hover:bg-foreground/10 hover:text-foreground"
        onClick={p.onAlerts}
        title="Alertas de preço · Alt+A cria no preço atual"
        type="button"
      >
        <Icon className="size-[18px]" name="IconBell" />
        <span className="hidden xl:inline">Alertas</span>
        {activeAlerts > 0 ? (
          <span className="absolute top-0.5 left-5 min-w-3.5 rounded-full bg-amber-500 px-1 font-semibold text-[9px] text-black leading-3.5">
            {activeAlerts}
          </span>
        ) : null}
      </button>
      <Sep />
      <IconButton
        disabled={!p.canUndo}
        icon="IconArrowUndoUp"
        label="Desfazer desenho"
        onClick={p.onUndo}
      />
      <IconButton
        disabled={!p.canRedo}
        flip
        icon="IconArrowUndoUp"
        label="Refazer desenho"
        onClick={p.onRedo}
      />
      <Sep />
      <span className="flex shrink-0 items-baseline gap-2 px-1 tabular-nums">
        <span className="font-semibold text-[13px]">
          {p.price === undefined ? "—" : formatPx(p.price, p.digits)}
        </span>
        <span className={cn("text-[12px]", changeClass(diff))}>
          {p.change
            ? `${diff > 0 ? "+" : ""}${formatPx(diff, p.digits)} (${pct(diffPct)})`
            : ""}
        </span>
      </span>
      <span className="min-w-2 flex-1" />
      <LayoutMenuButton onManage={p.onLayouts} />
      <IconButton
        icon="IconCamera1"
        label="Imagem do gráfico (Alt+S baixa · Ctrl+Shift+S copia)"
        onClick={p.onSnapshot}
      />
      <ChartClock timezone={p.timezone} />
      <Sep />
      <IconButton
        icon="IconChart1"
        label="Visão geral do ativo"
        onClick={p.onOverview}
      />
      <IconButton
        icon="IconCompassRound"
        label="Explorar mercados"
        onClick={p.onExplore}
      />
      <IconButton
        icon="IconNotebook"
        label="Diário de trading"
        onClick={p.onJournal}
      />
      <IconButton
        icon="IconShieldCheck"
        label="Proteção FTMO: robô de gerenciamento de risco"
        onClick={p.onGuard}
      />
      <IconButton
        icon="IconArrowsRepeat"
        label="Conector TradingView → MetaTrader"
        onClick={p.onConnector}
      />
      <IconButton
        icon="IconCalendarClock"
        label="Ir para data"
        onClick={p.onGoTo}
      />
      <IconButton
        icon="IconSettingsGear1"
        label="Configurações do gráfico"
        onClick={p.onSettings}
      />
      <IconButton
        icon="IconKeyboard"
        label="Atalhos de teclado (Shift + /)"
        onClick={p.onHotkeys}
      />
      <span className="lg:hidden">
        <IconButton
          icon="IconListBullets"
          label="Lista de ativos"
          onClick={p.onWatchlist}
        />
      </span>
      <Sep />
      <button
        className="h-8 shrink-0 rounded-full bg-foreground px-3.5 font-semibold text-[13px] text-background transition-colors hover:bg-foreground/90"
        onClick={p.onTrade}
        title="Operar: calculadora de lote e ordens no MT5"
        type="button"
      >
        Operar
      </button>
      {p.children}
    </div>
  );
}
