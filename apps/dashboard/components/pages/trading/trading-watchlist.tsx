"use client";


import {
  type DragEvent,
  memo,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { Input } from "@/components/ui/input";
import { SelectField } from "@/components/ui/select-field";
import { Icon } from "@/lib/icons";
import { groupBySection, splitPips } from "@/lib/markets/sections";
import {
  addSection,
  autoDigits,
  formatPx,
  moveInWatchlist,
  moveSection,
  moveWatchItem,
  type Quote,
  removeFromWatchlist,
  removeSection,
  renameSection,
  resetWatchlist,
  setItemSection,
  toggleFlag,
  type WatchItem,
} from "@/lib/markets/trading";
import { useSparks } from "@/lib/markets/use-overview";
import { cn } from "@/lib/utils";
import { BrokerSections } from "./broker-sections";
import { ExchangeSections } from "./exchange-sections";
import { SymbolIcon } from "./symbol-icon";
import { WatchSpark } from "./watch-spark";

export function changeClass(v: number | undefined) {
  if (!v) {
    return "text-muted-foreground";
  }
  return v > 0 ? "text-[var(--up)]" : "text-[var(--down)]";
}

function sign(v: number) {
  if (v > 0) {
    return "+";
  }
  return v < 0 ? "−" : "";
}

export const pct = (v: number) => `${sign(v)}${Math.abs(v).toFixed(2)}%`;

/** "+0.118", "−25" (with a real minus sign). */
export const signed = (v: number, digits: number) =>
  `${sign(v)}${formatPx(Math.abs(v), digits)}`;

/** Price with the fractional pip drawn small, like TradingView. */
export function PriceText({
  value,
  digits,
  symbol,
  className,
}: {
  value: number;
  digits: number;
  /** Fractional pips only for forex pairs. */
  symbol: string;
  className?: string;
}) {
  const text = formatPx(value, digits);
  const { main, pip } = symbol.endsWith("=X")
    ? splitPips(text, digits)
    : { main: text, pip: "" };
  return (
    <span className={cn("tabular-nums", className)}>
      {main}
      {pip ? <sup className="ml-px text-[0.6em]">{pip}</sup> : null}
    </span>
  );
}

const MAX_CHANGE_DIGITS = 5;

/** Is the pointer on the top half of the row it is dragged over? */
function isBefore(e: DragEvent<HTMLElement>) {
  const r = e.currentTarget.getBoundingClientRect();
  return e.clientY < r.top + r.height / 2;
}

/** Column widths shared by the rows and the column titles. */
const COL = {
  spark: "w-[88px] px-2",
  last: "w-[76px]",
  chg: "w-[64px]",
  pct: "w-[60px]",
};

/** TradingView's flag on the row's left edge: click to mark or unmark. */
function FlagMark({ item }: { item: WatchItem }) {
  return (
    <button
      aria-label={item.flag ? `Desmarcar ${item.label}` : `Marcar ${item.label}`}
      aria-pressed={Boolean(item.flag)}
      // Starts past the watchlist's resize bar (its left 4px)
      className="absolute inset-y-0 left-1 z-10 flex w-3 items-center"
      onClick={(e) => {
        e.stopPropagation();
        toggleFlag(item.symbol);
      }}
      title={item.flag ? "Desmarcar" : "Marcar"}
      type="button"
    >
      <span
        className={cn(
          "h-4 w-1.5 transition-colors [clip-path:polygon(0_0,100%_0,60%_50%,100%_100%,0_100%)]",
          item.flag
            ? "bg-[#e0484f]"
            : "bg-transparent group-hover/row:bg-foreground/25 hover:bg-foreground/50!"
        )}
      />
    </button>
  );
}

/** Desktop row like TradingView's watchlist: one line, numbers in columns. */
function SlimRow({
  item,
  quote,
  active,
  wide,
  flaggable,
  yahoo,
  onPick,
}: {
  item: WatchItem;
  quote: Quote | undefined;
  active: boolean;
  wide: boolean;
  flaggable: boolean;
  yahoo: number[] | undefined;
  onPick: (symbol: string) => void;
}) {
  const digits = quote ? autoDigits(item.symbol, quote.price, quote.digits) : 2;
  const tone = changeClass(quote?.changePct);
  return (
    <div
      className={cn(
        "group/row relative flex items-center text-[13px] transition-colors",
        wide ? "h-10" : "h-9",
        active
          ? "bg-foreground/[0.07] ring-1 ring-foreground/50 ring-inset"
          : "hover:bg-foreground/[0.05]"
      )}
    >
      {flaggable ? (
        <FlagMark item={item} />
      ) : item.flag ? (
        <span className="absolute top-1/2 left-0 h-4 w-1.5 -translate-y-1/2 bg-[#e0484f] [clip-path:polygon(0_0,100%_0,60%_50%,100%_100%,0_100%)]" />
      ) : null}
      <button
        className="flex h-full min-w-0 flex-1 items-center pr-3 pl-4 text-left"
        onClick={() => onPick(item.symbol)}
        title={item.name}
        type="button"
      >
        <SymbolIcon
          className="mr-2 size-[18px] shrink-0"
          label={item.label}
          symbol={item.symbol}
        />
        <span className="min-w-0 flex-1 truncate font-medium">
          {item.label}
        </span>
        {wide ? (
          <span className={cn("shrink-0", COL.spark)}>
            <WatchSpark item={item} price={quote?.price} yahoo={yahoo} />
          </span>
        ) : null}
        <span className={cn("shrink-0 text-right", COL.last)}>
          {quote ? (
            <PriceText
              digits={digits}
              symbol={item.symbol}
              value={quote.price}
            />
          ) : (
            <span className="text-muted-foreground">—</span>
          )}
        </span>
        {wide ? (
          <span
            className={cn("shrink-0 text-right tabular-nums", COL.chg, tone)}
          >
            {quote
              ? signed(quote.change, Math.min(digits, MAX_CHANGE_DIGITS))
              : ""}
          </span>
        ) : null}
        <span className={cn("shrink-0 text-right tabular-nums", COL.pct, tone)}>
          {quote ? pct(quote.changePct) : ""}
        </span>
      </button>
    </div>
  );
}

/** Column titles above the slim rows. */
function ColumnTitles({ wide }: { wide: boolean }) {
  return (
    <div className="flex h-7 shrink-0 items-center border-b pr-3 pl-4 text-[11px] text-muted-foreground">
      <span className="flex-1 pl-[26px]">Símbolo</span>
      {wide ? <span className={cn("shrink-0", COL.spark)}>Hoje</span> : null}
      <span className={cn("shrink-0 text-right", COL.last)}>Último</span>
      {wide ? (
        <span className={cn("shrink-0 text-right", COL.chg)}>Var</span>
      ) : null}
      <span className={cn("shrink-0 text-right", COL.pct)}>Var%</span>
    </div>
  );
}

function RowView({
  item,
  quote,
  active,
  compact,
  wide = false,
  flaggable = false,
  yahoo,
  onPick,
}: {
  item: WatchItem;
  quote: Quote | undefined;
  active: boolean;
  compact: boolean;
  /** Slim rows only: the day's line and the change column */
  wide?: boolean;
  /** Slim rows only: the flag can be clicked (watchlist rows) */
  flaggable?: boolean;
  yahoo?: number[];
  onPick: (symbol: string) => void;
}) {
  if (compact) {
    return (
      <SlimRow
        active={active}
        flaggable={flaggable}
        item={item}
        onPick={onPick}
        quote={quote}
        wide={wide}
        yahoo={yahoo}
      />
    );
  }
  const digits = quote ? autoDigits(item.symbol, quote.price, quote.digits) : 2;
  return (
    <button
      className={cn(
        "relative flex w-full items-center gap-3 border-border/60 border-b text-left transition-colors hover:bg-muted/50",
        compact ? "px-3 py-2" : "px-4 py-3",
        active && "bg-draw-accent/12"
      )}
      onClick={() => onPick(item.symbol)}
      type="button"
    >
      {item.flag ? (
        <span className="absolute top-1/2 left-0 h-5 w-1.5 -translate-y-1/2 bg-[#e0484f] [clip-path:polygon(0_0,100%_0,60%_50%,100%_100%,0_100%)]">
          <span className="sr-only">Marcado</span>
        </span>
      ) : null}
      <SymbolIcon
        className={compact ? "size-7" : "size-11"}
        label={item.label}
        symbol={item.symbol}
      />
      <span className="min-w-0 flex-1">
        <span
          className={cn(
            "block truncate font-semibold",
            compact ? "text-[13px]" : "text-[17px]"
          )}
        >
          {item.label}
        </span>
        <span
          className={cn(
            "block truncate text-muted-foreground",
            compact ? "text-[11px]" : "text-[14px]"
          )}
        >
          {item.name}
        </span>
      </span>
      <span className="shrink-0 text-right">
        <span
          className={cn(
            "block font-medium",
            compact ? "text-[13px]" : "text-[17px]"
          )}
        >
          {quote ? (
            <PriceText
              digits={digits}
              symbol={item.symbol}
              value={quote.price}
            />
          ) : (
            "—"
          )}
        </span>
        <span
          className={cn(
            "block tabular-nums",
            compact ? "text-[11px]" : "text-[14px]",
            changeClass(quote?.changePct)
          )}
        >
          {quote
            ? `${compact ? "" : `${signed(quote.change, Math.min(digits, MAX_CHANGE_DIGITS))} `}${pct(quote.changePct)}`
            : ""}
        </span>
      </span>
    </button>
  );
}

/** A watchlist row; redraws only when its own quote or item changes. */
export const Row = memo(RowView);

function EditRow({
  item,
  sections,
  first,
  last,
}: {
  item: WatchItem;
  sections: string[];
  first: boolean;
  last: boolean;
}) {
  return (
    <div className="flex items-center gap-2 border-border/60 border-b px-3 py-2">
      <SymbolIcon className="size-7" label={item.label} symbol={item.symbol} />
      <span className="min-w-0 flex-1 truncate font-medium text-sm">
        {item.label}
      </span>
      <SelectField
        aria-label={`Secção de ${item.label}`}
        className="h-8 max-w-28 rounded-md border bg-background px-1 text-xs"
        onChange={(e) => setItemSection(item.symbol, e.target.value)}
        value={item.section}
      >
        {sections.map((s) => (
          <option key={s} value={s}>
            {s}
          </option>
        ))}
      </SelectField>
      <button
        aria-label={item.flag ? "Desmarcar" : "Marcar"}
        aria-pressed={Boolean(item.flag)}
        className={cn(
          "flex size-8 items-center justify-center rounded-md",
          item.flag ? "text-[#e0484f]" : "text-muted-foreground"
        )}
        onClick={() => toggleFlag(item.symbol)}
        type="button"
      >
        <Icon className="size-4" name="IconFlag1" />
      </button>
      <button
        aria-label="Subir"
        className="flex size-8 items-center justify-center rounded-md text-muted-foreground disabled:opacity-30"
        disabled={first}
        onClick={() => moveInWatchlist(item.symbol, -1)}
        type="button"
      >
        <Icon className="size-3.5 rotate-90" name="IconChevronLeft" />
      </button>
      <button
        aria-label="Descer"
        className="flex size-8 items-center justify-center rounded-md text-muted-foreground disabled:opacity-30"
        disabled={last}
        onClick={() => moveInWatchlist(item.symbol, 1)}
        type="button"
      >
        <Icon className="size-3.5 -rotate-90" name="IconChevronLeft" />
      </button>
      <button
        aria-label={`Remover ${item.label}`}
        className="flex size-8 items-center justify-center rounded-md text-destructive"
        onClick={() => removeFromWatchlist(item.symbol)}
        type="button"
      >
        <Icon className="size-4" name="IconTrashCan" />
      </button>
    </div>
  );
}

export function SectionHeader({
  name,
  count,
  collapsed,
  editing,
  first,
  last,
  compact,
  onToggle,
}: {
  name: string;
  count: number;
  collapsed: boolean;
  editing: boolean;
  first: boolean;
  last: boolean;
  compact: boolean;
  onToggle: () => void;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  if (editing) {
    return (
      <div className="flex items-center gap-1 bg-muted/40 px-3 py-1.5">
        {draft === null ? (
          <button
            className="min-w-0 flex-1 truncate text-left font-semibold text-muted-foreground text-xs uppercase tracking-wide"
            onClick={() => setDraft(name)}
            title="Renomear"
            type="button"
          >
            {name} · {count}
          </button>
        ) : (
          <form
            className="flex flex-1 gap-1"
            onSubmit={(e) => {
              e.preventDefault();
              renameSection(name, draft);
              setDraft(null);
            }}
          >
            <Input
              aria-label="Nome da secção"
              autoFocus
              className="h-7 text-xs"
              onBlur={() => setDraft(null)}
              onChange={(e) => setDraft(e.target.value)}
              value={draft}
            />
          </form>
        )}
        <button
          aria-label="Subir secção"
          className="flex size-7 items-center justify-center rounded text-muted-foreground disabled:opacity-30"
          disabled={first}
          onClick={() => moveSection(name, -1)}
          type="button"
        >
          <Icon className="size-3.5 rotate-90" name="IconChevronLeft" />
        </button>
        <button
          aria-label="Descer secção"
          className="flex size-7 items-center justify-center rounded text-muted-foreground disabled:opacity-30"
          disabled={last}
          onClick={() => moveSection(name, 1)}
          type="button"
        >
          <Icon className="size-3.5 -rotate-90" name="IconChevronLeft" />
        </button>
        <button
          aria-label={`Apagar secção ${name}`}
          className="flex size-7 items-center justify-center rounded text-destructive"
          onClick={() => removeSection(name)}
          type="button"
        >
          <Icon className="size-3.5" name="IconTrashCan" />
        </button>
      </div>
    );
  }
  return (
    <button
      aria-expanded={!collapsed}
      className={cn(
        "flex w-full items-center gap-1 text-left font-semibold text-muted-foreground uppercase tracking-wide",
        compact ? "px-3 pt-3 pb-1 text-[10px]" : "px-4 pt-5 pb-2 text-[13px]"
      )}
      onClick={onToggle}
      type="button"
    >
      <Icon
        className={cn(
          "size-3 transition-transform",
          collapsed ? "-rotate-90" : ""
        )}
        name="IconChevronDownSmall"
      />
      {name}
    </button>
  );
}

function NewSection() {
  const [name, setName] = useState("");
  return (
    <form
      className="flex gap-2 px-3 py-3"
      onSubmit={(e) => {
        e.preventDefault();
        addSection(name);
        setName("");
      }}
    >
      <Input
        aria-label="Nova secção"
        className="h-8 text-sm"
        onChange={(e) => setName(e.target.value)}
        placeholder="Nova secção (ex.: Swing, Favoritos)"
        value={name}
      />
      <button
        className="h-8 shrink-0 rounded-md bg-muted px-3 text-sm disabled:opacity-40"
        disabled={!name.trim()}
        type="submit"
      >
        Criar
      </button>
    </form>
  );
}

/** Symbols grouped in sections, with price and day change. */
export function Watchlist({
  items,
  sections,
  quotes,
  active,
  onPick,
  onSearch,
  inSheet,
  compact = false,
}: {
  inSheet?: boolean;
  compact?: boolean;
  items: WatchItem[];
  sections: string[];
  quotes: Record<string, Quote>;
  active: string;
  onPick: (symbol: string) => void;
  onSearch: () => void;
}) {
  const [editing, setEditing] = useState(false);
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  const [askReset, setAskReset] = useState(false);
  // Drag and drop: the symbol being dragged and where it would land
  const [drag, setDrag] = useState<string | null>(null);
  const [over, setOver] = useState<{ key: string; before: boolean } | null>(
    null
  );
  const endDrag = () => {
    setDrag(null);
    setOver(null);
  };
  // Wider than 20% of the window: each row shows its day's line
  const root = useRef<HTMLDivElement>(null);
  const [wide, setWide] = useState(false);
  useEffect(() => {
    const el = root.current;
    if (!(el && compact)) {
      return;
    }
    const check = () =>
      setWide(el.getBoundingClientRect().width > window.innerWidth * 0.2);
    check();
    const ro = new ResizeObserver(check);
    ro.observe(el);
    window.addEventListener("resize", check);
    return () => {
      ro.disconnect();
      window.removeEventListener("resize", check);
    };
  }, [compact]);
  // Yahoo lines for the rows the broker doesn't have (only while wide)
  const yahooSymbols = useMemo(
    () =>
      wide
        ? items.map((i) => i.symbol).filter((s) => !s.startsWith("mt5:"))
        : [],
    [wide, items]
  );
  const { sparks } = useSparks(yahooSymbols);
  const groups = groupBySection(items, sections).filter(
    (g) => editing || g.items.length > 0
  );
  const toggle = (name: string) => {
    const next = new Set(collapsed);
    if (next.has(name)) {
      next.delete(name);
    } else {
      next.add(name);
    }
    setCollapsed(next);
  };
  return (
    <div className="flex min-h-0 flex-1 flex-col" ref={root}>
      <div
        className={cn(
          "flex items-center gap-1 border-b px-3",
          compact ? "h-11" : "py-2",
          inSheet && "pr-12"
        )}
      >
        <p
          className={cn(
            "flex-1 font-semibold",
            compact ? "text-sm" : "text-lg"
          )}
        >
          Watchlist
        </p>
        <button
          aria-label="Adicionar ativo"
          className="flex size-9 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground"
          onClick={onSearch}
          type="button"
        >
          <Icon className="size-5" name="IconPlusMedium" />
        </button>
        <button
          className={cn(
            "h-8 rounded-md px-2 text-muted-foreground text-xs hover:bg-muted hover:text-foreground",
            editing && "bg-muted text-foreground"
          )}
          onClick={() => {
            setEditing((e) => !e);
            setAskReset(false);
          }}
          type="button"
        >
          {editing ? "OK" : "Editar"}
        </button>
      </div>
      {compact && !editing ? <ColumnTitles wide={wide} /> : null}
      <div className="min-h-0 flex-1 overflow-y-auto">
        {groups.map((g, gi) => (
          <section key={g.name}>
            {/* biome-ignore lint/a11y/noStaticElementInteractions: drop target for dragged rows */}
            <div
              className={cn(
                "transition-colors",
                over?.key === `§${g.name}` && "bg-foreground/[0.06]"
              )}
              onDragOver={(e) => {
                if (!drag || editing) {
                  return;
                }
                e.preventDefault();
                e.dataTransfer.dropEffect = "move";
                if (over?.key !== `§${g.name}`) {
                  setOver({ key: `§${g.name}`, before: false });
                }
              }}
              onDrop={(e) => {
                e.preventDefault();
                if (drag) {
                  // Dropped on a section title: goes to the end of it
                  moveWatchItem(drag, null, g.name, false);
                  if (collapsed.has(g.name)) {
                    toggle(g.name);
                  }
                }
                endDrag();
              }}
            >
              <SectionHeader
                collapsed={collapsed.has(g.name)}
                compact={compact}
                count={g.items.length}
                editing={editing}
                first={gi === 0}
                last={gi === groups.length - 1}
                name={g.name}
                onToggle={() => toggle(g.name)}
              />
            </div>
            {editing
              ? g.items.map((w, i) => (
                  <EditRow
                    first={i === 0}
                    item={w}
                    key={w.symbol}
                    last={i === g.items.length - 1}
                    sections={sections}
                  />
                ))
              : null}
            {editing || collapsed.has(g.name)
              ? null
              : g.items.map((w) => (
                  // biome-ignore lint/a11y/noStaticElementInteractions: drag handle around the row button; the Editar mode has buttons to reorder
                  <div
                    className={cn(
                      "relative cursor-grab active:cursor-grabbing",
                      drag === w.symbol && "opacity-40"
                    )}
                    draggable
                    key={w.symbol}
                    onDragEnd={endDrag}
                    onDragOver={(e) => {
                      if (!drag) {
                        return;
                      }
                      e.preventDefault();
                      e.dataTransfer.dropEffect = "move";
                      const before = isBefore(e);
                      if (over?.key !== w.symbol || over.before !== before) {
                        setOver({ key: w.symbol, before });
                      }
                    }}
                    onDragStart={(e) => {
                      e.dataTransfer.effectAllowed = "move";
                      e.dataTransfer.setData("text/plain", w.label);
                      setDrag(w.symbol);
                    }}
                    onDrop={(e) => {
                      e.preventDefault();
                      if (drag) {
                        moveWatchItem(drag, w.symbol, g.name, isBefore(e));
                      }
                      endDrag();
                    }}
                  >
                    {over?.key === w.symbol && drag !== w.symbol ? (
                      <span
                        className={cn(
                          "pointer-events-none absolute inset-x-0 z-10 h-0.5 bg-foreground",
                          over.before ? "-top-px" : "-bottom-px"
                        )}
                      />
                    ) : null}
                    <Row
                      active={w.symbol === active}
                      compact={compact}
                      flaggable
                      item={w}
                      onPick={onPick}
                      quote={quotes[w.symbol]}
                      wide={wide}
                      yahoo={sparks[w.symbol]?.closes}
                    />
                  </div>
                ))}
          </section>
        ))}
        {items.length === 0 && !editing ? (
          <p className="px-3 py-8 text-center text-muted-foreground text-sm">
            Lista vazia. Toque em + para adicionar ativos.
          </p>
        ) : null}
        {editing ? (
          <>
            <NewSection />
            <div className="px-3 pb-4">
              <button
                className={cn(
                  "w-full rounded-md border px-3 py-2 text-xs",
                  askReset
                    ? "border-destructive text-destructive"
                    : "text-muted-foreground"
                )}
                onClick={() => {
                  if (askReset) {
                    resetWatchlist();
                    setAskReset(false);
                  } else {
                    setAskReset(true);
                  }
                }}
                type="button"
              >
                {askReset
                  ? "Toque de novo: substituir pela lista padrão"
                  : "Restaurar lista padrão (Índices, Forex, Commodities, Juros, Ações)"}
              </button>
            </div>
          </>
        ) : (
          <button
            className="flex w-full items-center justify-center gap-2 py-5 font-medium text-[15px]"
            onClick={onSearch}
            type="button"
          >
            <Icon className="size-5" name="IconPlusMedium" />
            Adicionar ativo
          </button>
        )}
        {editing ? null : (
          <BrokerSections active={active} compact={compact} onPick={onPick} />
        )}
        {editing ? null : (
          <ExchangeSections active={active} compact={compact} onPick={onPick} />
        )}
      </div>
    </div>
  );
}
