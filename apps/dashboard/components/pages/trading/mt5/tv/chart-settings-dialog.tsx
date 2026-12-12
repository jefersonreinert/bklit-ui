"use client";

import { setTradeUi, useTradeUi } from "@/lib/journal/quick-trade";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Switch } from "@/components/ui/switch";
import { Icon } from "@/lib/icons";
import { cn } from "@/lib/utils";
import type { ChartSettings } from "../engine/ChartEngine";

/**
 * Chart settings. Same look as the analysis hub: on a phone it is a sheet
 * that slides up from the bottom (pull the header down to close); on wider
 * screens a rounded card with the tabs on the side.
 */

// ─── Types ───────────────────────────────────────────────────────────────────

type Tab =
  | "symbol"
  | "status-line"
  | "scales"
  | "canvas"
  | "trading"
  | "alerts"
  | "events";

const TABS: { id: Tab; label: string }[] = [
  { id: "symbol", label: "Symbol" },
  { id: "status-line", label: "Status line" },
  { id: "scales", label: "Scales and lines" },
  { id: "canvas", label: "Canvas" },
  { id: "trading", label: "Trading" },
  { id: "alerts", label: "Alerts" },
  { id: "events", label: "Events" },
];

type Update = (s: Partial<ChartSettings>) => void;

// ─── Small UI atoms ──────────────────────────────────────────────────────────

/** A titled group of rows on a rounded card (iOS settings style). */
function Group({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="mb-5">
      <h3 className="mb-2 px-1 font-semibold text-muted-foreground text-xs uppercase tracking-wide">
        {title}
      </h3>
      <div className="divide-y divide-border/60 overflow-hidden rounded-2xl border bg-card/60">
        {children}
      </div>
    </section>
  );
}

function Row({
  label,
  hint,
  children,
}: {
  label: string;
  hint?: string;
  children: ReactNode;
}) {
  return (
    <div className="flex min-h-[3.25rem] items-center justify-between gap-3 px-4 py-2.5">
      <div className="min-w-0">
        <p className="text-[15px] leading-snug">{label}</p>
        {hint ? (
          <p className="mt-0.5 text-muted-foreground text-xs leading-snug">
            {hint}
          </p>
        ) : null}
      </div>
      <div className="flex shrink-0 items-center gap-2">{children}</div>
    </div>
  );
}

function Toggle({
  checked,
  onChange,
  label,
}: {
  checked: boolean;
  onChange: (v: boolean) => void;
  label: string;
}) {
  return (
    <Switch
      aria-label={label}
      checked={checked}
      onCheckedChange={(v) => onChange(v)}
    />
  );
}

/** A row that is only an on/off switch. */
function SwitchRow({
  label,
  hint,
  checked,
  onChange,
}: {
  label: string;
  hint?: string;
  checked: boolean;
  onChange: (v: boolean) => void;
}) {
  return (
    <Row hint={hint} label={label}>
      <Toggle checked={checked} label={label} onChange={onChange} />
    </Row>
  );
}

function Select({
  value,
  options,
  onChange,
  label,
}: {
  value: string;
  options: string[];
  onChange?: (v: string) => void;
  label: string;
}) {
  return (
    <div className="relative flex items-center">
      <select
        aria-label={label}
        className="h-9 max-w-[11rem] cursor-pointer appearance-none truncate rounded-full border bg-background py-0 pr-8 pl-3.5 text-sm shadow-xs outline-none transition-colors hover:bg-muted/60 focus-visible:ring-2 focus-visible:ring-ring/50"
        onChange={(e) => onChange?.(e.target.value)}
        value={value}
      >
        {options.map((opt) => (
          <option key={opt} value={opt}>
            {opt}
          </option>
        ))}
      </select>
      <Icon
        className="pointer-events-none absolute right-2.5 size-4 text-muted-foreground"
        name="IconChevronDownSmall"
      />
    </div>
  );
}

/** A round colour swatch that opens the system colour picker. */
function ColorInput({
  value,
  onChange,
  label,
}: {
  value: string;
  onChange: (v: string) => void;
  label: string;
}) {
  return (
    <label
      className="relative block size-9 shrink-0 cursor-pointer rounded-full border bg-background p-1 shadow-xs transition-transform active:scale-95"
      title={label}
    >
      <span
        className="block size-full rounded-full ring-1 ring-black/10 ring-inset"
        style={{ background: value }}
      />
      <input
        aria-label={label}
        className="absolute inset-0 size-full cursor-pointer opacity-0"
        onChange={(e) => onChange(e.target.value)}
        type="color"
        value={value}
      />
    </label>
  );
}

function NumberInput({
  defaultValue,
  unit,
  label,
}: {
  defaultValue: string;
  unit: string;
  label: string;
}) {
  return (
    <div className="flex items-center gap-1.5">
      <input
        aria-label={label}
        className="h-9 w-16 rounded-full border bg-background px-3 text-right text-[16px] tabular-nums shadow-xs outline-none focus-visible:ring-2 focus-visible:ring-ring/50 sm:text-sm"
        defaultValue={defaultValue}
        inputMode="numeric"
      />
      <span className="w-8 text-muted-foreground text-sm">{unit}</span>
    </div>
  );
}

// ─── Tab content ─────────────────────────────────────────────────────────────

function CandleRow({
  label,
  checked,
  onCheck,
  up,
  down,
  onUp,
  onDown,
}: {
  label: string;
  checked: boolean;
  onCheck: (v: boolean) => void;
  up: string;
  down: string;
  onUp: (v: string) => void;
  onDown: (v: string) => void;
}) {
  return (
    <div className="flex min-h-[3.25rem] items-center gap-3 px-4 py-2">
      <Toggle checked={checked} label={label} onChange={onCheck} />
      <span className="flex-1 text-[15px]">{label}</span>
      <ColorInput label={`${label} — up`} onChange={onUp} value={up} />
      <ColorInput label={`${label} — down`} onChange={onDown} value={down} />
    </div>
  );
}

function SymbolTab({
  settings,
  onUpdate,
}: {
  settings: ChartSettings;
  onUpdate: Update;
}) {
  const [prevClose, setPrevClose] = useState(false);
  const [bodyUp, setBodyUp] = useState(true);
  const [bordersUp, setBordersUp] = useState(true);
  const [wickUp, setWickUp] = useState(true);
  return (
    <div>
      <Group title="Candles">
        <SwitchRow
          checked={prevClose}
          label="Color bars based on previous close"
          onChange={setPrevClose}
        />
        <CandleRow
          checked={bodyUp}
          down={settings.bodyDown}
          label="Body"
          onCheck={setBodyUp}
          onDown={(v) => onUpdate({ bodyDown: v })}
          onUp={(v) => onUpdate({ bodyUp: v })}
          up={settings.bodyUp}
        />
        <CandleRow
          checked={bordersUp}
          down={settings.borderDown || settings.bodyDown}
          label="Borders"
          onCheck={setBordersUp}
          onDown={(v) => onUpdate({ borderDown: v })}
          onUp={(v) => onUpdate({ borderUp: v })}
          up={settings.borderUp || settings.bodyUp}
        />
        <CandleRow
          checked={wickUp}
          down={settings.wickDown || settings.bodyDown}
          label="Wick"
          onCheck={setWickUp}
          onDown={(v) => onUpdate({ wickDown: v })}
          onUp={(v) => onUpdate({ wickUp: v })}
          up={settings.wickUp || settings.bodyUp}
        />
      </Group>
      <Group title="Data modification">
        <Row label="Precision">
          <Select
            label="Precision"
            onChange={(v) => {
              const n = Number.parseInt(v, 10);
              onUpdate({ precision: Number.isNaN(n) ? -1 : n });
            }}
            options={["Default", "0", "1", "2", "3", "4", "5", "6", "7", "8"]}
            value={
              settings.precision < 0 ? "Default" : settings.precision.toString()
            }
          />
        </Row>
        <Row label="Timezone">
          <Select
            label="Timezone"
            onChange={(v) => onUpdate({ timezone: v })}
            options={[
              "Local",
              "(UTC+0) Lisbon",
              "(UTC-5) New York",
              "(UTC-6) Chicago",
              "(UTC-3) Sao Paulo",
              "(UTC+0) London",
              "(UTC+9) Tokyo",
            ]}
            value={settings.timezone}
          />
        </Row>
      </Group>
    </div>
  );
}

function StatusLineTab({
  settings,
  onUpdate,
}: {
  settings: ChartSettings;
  onUpdate: Update;
}) {
  const [logo, setLogo] = useState(true);
  const [title, setTitle] = useState(true);
  const [openMarket, setOpenMarket] = useState(true);
  const [barChange, setBarChange] = useState(true);
  const [volume, setVolume] = useState(false);
  const [lastDay, setLastDay] = useState(false);
  const [titles, setTitles] = useState(true);
  const [inputs, setInputs] = useState(true);
  const [values, setValues] = useState(true);
  return (
    <div>
      <Group title="Symbol">
        {[
          { label: "Logo", c: logo, s: setLogo },
          { label: "Title", c: title, s: setTitle },
          { label: "Open market status", c: openMarket, s: setOpenMarket },
          {
            label: "OHLC values (Open, High, Low, Close)",
            c: settings.showOhlc !== false,
            s: (v: boolean) => onUpdate({ showOhlc: v }),
          },
          { label: "Bar change values", c: barChange, s: setBarChange },
          { label: "Volume", c: volume, s: setVolume },
          { label: "Last day change values", c: lastDay, s: setLastDay },
        ].map(({ label, c, s }) => (
          <SwitchRow checked={c} key={label} label={label} onChange={s} />
        ))}
      </Group>
      <Group title="Indicators">
        {[
          { label: "Titles", c: titles, s: setTitles },
          { label: "Inputs", c: inputs, s: setInputs },
          { label: "Values", c: values, s: setValues },
        ].map(({ label, c, s }) => (
          <SwitchRow checked={c} key={label} label={label} onChange={s} />
        ))}
      </Group>
    </div>
  );
}

function ScalesTab() {
  const [lockRatio, setLockRatio] = useState(false);
  const [noOverlap, setNoOverlap] = useState(true);
  const [plus, setPlus] = useState(true);
  const [countdown, setCountdown] = useState(true);
  const [weekday, setWeekday] = useState(true);
  const [currency, setCurrency] = useState("Always visible");
  const [modes, setModes] = useState("Visible on mouse over");
  const [placement, setPlacement] = useState("Auto");
  const [dateFormat, setDateFormat] = useState("Mon 29 Sep '97");
  const [hours, setHours] = useState("24-hours");
  return (
    <div>
      <Group title="Price scale">
        <Row label="Currency and Unit">
          <Select
            label="Currency and Unit"
            onChange={setCurrency}
            options={["Always visible", "Never", "On hover"]}
            value={currency}
          />
        </Row>
        <Row label="Scale modes (A and L)">
          <Select
            label="Scale modes (A and L)"
            onChange={setModes}
            options={["Visible on mouse over", "Always", "Never"]}
            value={modes}
          />
        </Row>
        <SwitchRow
          checked={lockRatio}
          label="Lock price to bar ratio"
          onChange={setLockRatio}
        />
        <Row label="Scales placement">
          <Select
            label="Scales placement"
            onChange={setPlacement}
            options={["Auto", "Left", "Right"]}
            value={placement}
          />
        </Row>
      </Group>
      <Group title="Price labels & lines">
        <SwitchRow
          checked={noOverlap}
          label="No overlapping labels"
          onChange={setNoOverlap}
        />
        <SwitchRow checked={plus} label="Plus button" onChange={setPlus} />
        <SwitchRow
          checked={countdown}
          label="Countdown to bar close"
          onChange={setCountdown}
        />
      </Group>
      <Group title="Time scale">
        <SwitchRow
          checked={weekday}
          label="Day of week on labels"
          onChange={setWeekday}
        />
        <Row label="Date format">
          <Select
            label="Date format"
            onChange={setDateFormat}
            options={["Mon 29 Sep '97", "29 Sep 97", "09/29/97"]}
            value={dateFormat}
          />
        </Row>
        <Row label="Time hours format">
          <Select
            label="Time hours format"
            onChange={setHours}
            options={["24-hours", "12-hours"]}
            value={hours}
          />
        </Row>
      </Group>
    </div>
  );
}

function CanvasTab({
  settings,
  onUpdate,
}: {
  settings: ChartSettings;
  onUpdate: Update;
}) {
  const [background, setBackground] = useState("Solid");
  const [textSize, setTextSize] = useState("12");
  return (
    <div>
      <Group title="Chart basic styles">
        <Row label="Background">
          <Select
            label="Background"
            onChange={setBackground}
            options={["Solid", "Gradient"]}
            value={background}
          />
          <ColorInput
            label="Background colour"
            onChange={(v) => onUpdate({ background: v })}
            value={settings.background}
          />
        </Row>
        <Row label="Grid lines">
          <Select
            label="Grid lines"
            onChange={(v) => onUpdate({ gridEnabled: v !== "None" })}
            options={["None", "Both", "Horizontal", "Vertical"]}
            value={settings.gridEnabled ? "Both" : "None"}
          />
          <ColorInput
            label="Grid colour"
            onChange={(v) => onUpdate({ gridColor: v })}
            value={settings.gridColor}
          />
        </Row>
        <Row label="Crosshair">
          <div className="flex h-9 items-center gap-2 rounded-full border bg-background px-3 shadow-xs">
            <span className="size-4 rounded-full bg-muted-foreground/40" />
            <span className="text-muted-foreground text-xs tracking-widest">
              ----
            </span>
          </div>
        </Row>
      </Group>
      <Group title="Scales">
        <Row label="Text">
          <span className="size-9 rounded-full border bg-muted shadow-xs" />
          <Select
            label="Text size"
            onChange={setTextSize}
            options={["10", "11", "12", "13", "14"]}
            value={textSize}
          />
        </Row>
      </Group>
      <Group title="Margins">
        <Row label="Top">
          <NumberInput defaultValue="10" label="Top margin" unit="%" />
        </Row>
        <Row label="Bottom">
          <NumberInput defaultValue="8" label="Bottom margin" unit="%" />
        </Row>
        <Row label="Right">
          <NumberInput defaultValue="10" label="Right margin" unit="bars" />
        </Row>
      </Group>
    </div>
  );
}

/** Trading on the chart (MT5 EA): stored in lib/journal/quick-trade. */
function TradingTab() {
  const ui = useTradeUi();
  const setBuySell = (buttons: boolean) => setTradeUi({ buttons });
  const setOneClick = (oneClick: boolean) => setTradeUi({ oneClick });
  const setSound = (sound: boolean) => setTradeUi({ sound });
  const setPositions = (positions: boolean) => setTradeUi({ positions });
  const setPnl = (pnl: boolean) => setTradeUi({ pnl });
  const buySell = ui.buttons;
  const { oneClick, sound, positions, pnl } = ui;
  const [execMarks, setExecMarks] = useState(true);
  return (
    <div>
      <Group title="General">
        <SwitchRow
          checked={buySell}
          hint="Botões de compra e venda direto no gráfico (MT5)"
          label="Botões de compra/venda"
          onChange={setBuySell}
        />
        <SwitchRow
          checked={oneClick}
          hint="Envia, altera ou cancela ordens sem a confirmação"
          label="Operar com um clique"
          onChange={setOneClick}
        />
        <SwitchRow
          checked={sound}
          label="Som de execução"
          onChange={setSound}
        />
      </Group>
      <Group title="Appearance">
        <SwitchRow
          checked={positions}
          label="Posições e ordens"
          onChange={setPositions}
        />
        <SwitchRow
          checked={pnl}
          label="Valor de lucro e prejuízo"
          onChange={setPnl}
        />
        <SwitchRow
          checked={execMarks}
          label="Execution marks"
          onChange={setExecMarks}
        />
      </Group>
    </div>
  );
}

function AlertsTab() {
  const [alertLines, setAlertLines] = useState(true);
  const [onlyActive, setOnlyActive] = useState(true);
  const [alertVol, setAlertVol] = useState(true);
  const [autoHide, setAutoHide] = useState(true);
  return (
    <div>
      <Group title="Chart line visibility">
        <SwitchRow
          checked={alertLines}
          label="Alert lines"
          onChange={setAlertLines}
        />
        <SwitchRow
          checked={onlyActive}
          label="Only active alerts"
          onChange={setOnlyActive}
        />
      </Group>
      <Group title="Notifications">
        <SwitchRow
          checked={alertVol}
          label="Alert volume"
          onChange={setAlertVol}
        />
        <SwitchRow
          checked={autoHide}
          label="Automatically hide toasts"
          onChange={setAutoHide}
        />
      </Group>
    </div>
  );
}

function EventsTab() {
  const [ideas, setIdeas] = useState(false);
  const [breaks, setBreaks] = useState(false);
  const [economic, setEconomic] = useState(true);
  const [futureOnly, setFutureOnly] = useState(true);
  const [eventBreaks, setEventBreaks] = useState(false);
  const [news, setNews] = useState(true);
  const [notif, setNotif] = useState(false);
  return (
    <div>
      <Group title="Events">
        <SwitchRow checked={ideas} label="Ideas" onChange={setIdeas} />
        <SwitchRow
          checked={breaks}
          label="Session breaks"
          onChange={setBreaks}
        />
        <SwitchRow
          checked={economic}
          label="Economic events"
          onChange={setEconomic}
        />
        {economic ? (
          <div className="divide-y divide-border/60 bg-muted/30 pl-4">
            <SwitchRow
              checked={futureOnly}
              label="Only future events"
              onChange={setFutureOnly}
            />
            <SwitchRow
              checked={eventBreaks}
              label="Events breaks"
              onChange={setEventBreaks}
            />
          </div>
        ) : null}
        <SwitchRow checked={news} label="Latest news" onChange={setNews} />
        <SwitchRow
          checked={notif}
          label="News notification"
          onChange={setNotif}
        />
      </Group>
    </div>
  );
}

// ─── Dialog ───────────────────────────────────────────────────────────────────

export interface ChartSettingsDialogProps {
  open?: boolean;
  onClose?: () => void;
  defaultTab?: Tab;
  className?: string;
  settings: ChartSettings;
  onUpdate: Update;
}

const ROUND =
  "flex size-10 shrink-0 items-center justify-center rounded-full border bg-background shadow-sm transition-colors hover:bg-muted active:bg-muted";
const PILL =
  "flex h-10 items-center gap-1.5 rounded-full px-4 font-medium text-sm transition-colors active:scale-[0.98]";
/** Below this width the dialog is a bottom sheet (Tailwind "sm"). */
const SHEET_MAX = 640;

function TabContent({
  tab,
  settings,
  onUpdate,
}: {
  tab: Tab;
  settings: ChartSettings;
  onUpdate: Update;
}) {
  switch (tab) {
    case "symbol":
      return <SymbolTab onUpdate={onUpdate} settings={settings} />;
    case "status-line":
      return <StatusLineTab onUpdate={onUpdate} settings={settings} />;
    case "scales":
      return <ScalesTab />;
    case "canvas":
      return <CanvasTab onUpdate={onUpdate} settings={settings} />;
    case "trading":
      return <TradingTab />;
    case "alerts":
      return <AlertsTab />;
    default:
      return <EventsTab />;
  }
}

export function ChartSettingsDialog({
  open = true,
  onClose,
  defaultTab = "symbol",
  className,
  settings,
  onUpdate,
}: ChartSettingsDialogProps) {
  const [tab, setTab] = useState<Tab>(defaultTab);
  const [drag, setDrag] = useState(0);
  const start = useRef<number | null>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const tabBar = useRef<HTMLDivElement>(null);
  const close = () => onClose?.();

  useEffect(() => {
    if (!open) {
      return;
    }
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose?.();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  // A new tab starts at the top, with its chip in view
  // biome-ignore lint/correctness/useExhaustiveDependencies: runs on tab change
  useEffect(() => {
    scroller.current?.scrollTo({ top: 0 });
    tabBar.current
      ?.querySelector<HTMLElement>("[aria-selected=true]")
      ?.scrollIntoView({ block: "nearest", inline: "center" });
  }, [tab]);

  if (!open) {
    return null;
  }

  // Pull the header down to close (phone sheet only)
  const grab = {
    onPointerDown: (e: React.PointerEvent) => {
      if (window.innerWidth >= SHEET_MAX) {
        return;
      }
      start.current = e.clientY;
      e.currentTarget.setPointerCapture(e.pointerId);
    },
    onPointerMove: (e: React.PointerEvent) => {
      if (start.current !== null) {
        setDrag(Math.max(0, e.clientY - start.current));
      }
    },
    onPointerUp: () => {
      start.current = null;
      if (drag > 80) {
        close();
      }
      setDrag(0);
    },
  };

  return createPortal(
    <>
      <button
        aria-label="Fechar configurações"
        className="fade-in fixed inset-0 z-[80] animate-in cursor-default bg-black/30 duration-200"
        onClick={close}
        type="button"
      />
      <div
        aria-label="Configurações do gráfico"
        aria-modal="true"
        className={cn(
          "fixed z-[81] flex animate-in flex-col overflow-hidden bg-background shadow-2xl duration-200",
          // Phone: sheet from the bottom
          "slide-in-from-bottom inset-x-0 bottom-0 h-[85dvh] rounded-t-[28px] border-t",
          // Wider: centred card
          "sm:fade-in sm:zoom-in-95 sm:slide-in-from-bottom-0 sm:inset-x-auto sm:top-1/2 sm:bottom-auto sm:left-1/2 sm:h-[min(640px,calc(100dvh-4rem))] sm:w-[min(760px,calc(100vw-3rem))] sm:-translate-x-1/2 sm:-translate-y-1/2 sm:rounded-[28px] sm:border",
          className
        )}
        role="dialog"
        style={drag ? { transform: `translateY(${drag}px)` } : undefined}
      >
        {/* Header */}
        <div className="shrink-0 touch-none border-b px-4 pb-3" {...grab}>
          <div className="mx-auto mt-2 mb-3 h-1.5 w-12 rounded-full bg-muted-foreground/30 sm:mb-1 sm:opacity-0" />
          <div className="flex items-center justify-between">
            <span aria-hidden className="size-10" />
            <h2 className="font-semibold text-lg">Configurações do gráfico</h2>
            <button
              aria-label="Fechar"
              className={ROUND}
              onClick={close}
              onPointerDown={(e) => e.stopPropagation()}
              type="button"
            >
              <Icon className="size-5" name="IconCrossMedium" />
            </button>
          </div>
        </div>

        <div className="flex min-h-0 flex-1 flex-col sm:flex-row">
          {/* Tabs: chips on a phone, a list on the side when wider */}
          <div
            className="no-scrollbar flex shrink-0 gap-2 overflow-x-auto px-4 py-3 sm:w-52 sm:flex-col sm:gap-1 sm:overflow-y-auto sm:border-r sm:px-3"
            ref={tabBar}
            role="tablist"
          >
            {TABS.map((t) => (
              <button
                aria-selected={tab === t.id}
                className={cn(
                  "h-9 shrink-0 whitespace-nowrap rounded-full px-4 text-left text-sm transition-colors sm:h-10 sm:rounded-xl sm:px-3",
                  tab === t.id
                    ? "bg-foreground font-medium text-background"
                    : "bg-muted/60 text-muted-foreground hover:text-foreground sm:bg-transparent sm:hover:bg-muted"
                )}
                key={t.id}
                onClick={() => setTab(t.id)}
                role="tab"
                type="button"
              >
                {t.label}
              </button>
            ))}
          </div>

          {/* Content */}
          <div
            className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 pt-1 pb-4 sm:pt-4"
            ref={scroller}
            role="tabpanel"
          >
            <TabContent onUpdate={onUpdate} settings={settings} tab={tab} />
          </div>
        </div>

        {/* Footer */}
        <div className="flex shrink-0 items-center justify-between gap-2 border-t px-4 pt-3 pb-[calc(env(safe-area-inset-bottom)+0.75rem)] sm:pb-3">
          <button
            className={cn(PILL, "border bg-background shadow-xs hover:bg-muted")}
            type="button"
          >
            Modelo
            <Icon className="size-4" name="IconChevronDownSmall" />
          </button>
          <div className="flex items-center gap-2">
            <button
              className={cn(PILL, "border bg-background shadow-xs hover:bg-muted")}
              onClick={close}
              type="button"
            >
              Cancelar
            </button>
            <button
              className={cn(PILL, "bg-foreground px-6 text-background")}
              onClick={close}
              type="button"
            >
              OK
            </button>
          </div>
        </div>
      </div>
    </>,
    document.body
  );
}
