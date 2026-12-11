"use client";

import { memo, useEffect, useMemo, useRef, useState } from "react";
import { Input } from "@/components/ui/input";
import { tx } from "@/lib/i18n";
import {
  type ExchangeList,
  useExchangeLists,
} from "@/lib/markets/exchange-lists";
import { useLiveQuotes } from "@/lib/markets/live-quotes";
import { useQuotes, type WatchItem } from "@/lib/markets/trading";
import { Row, SectionHeader } from "./trading-watchlist";

/**
 * Every stock with a logo, by exchange (NYSE, Nasdaq, OTC), under the
 * user's watchlist. Closed until opened (remembered on the device); an
 * open one shows 50 stocks at a time and asks prices only for those.
 */

const OPEN_KEY = "cb:watch-exchanges-open";
const PAGE = 50;

function readOpen(): string[] {
  try {
    const raw = localStorage.getItem(OPEN_KEY);
    const v = raw ? (JSON.parse(raw) as unknown) : [];
    return Array.isArray(v) ? v.filter((x) => typeof x === "string") : [];
  } catch {
    return [];
  }
}

function ExchangeSectionsView({
  active,
  compact,
  onPick,
}: {
  active: string;
  compact: boolean;
  onPick: (symbol: string) => void;
}) {
  const lists = useExchangeLists();
  const [open, setOpen] = useState<string[]>([]);
  useEffect(() => setOpen(readOpen()), []);
  if (!lists || lists.length === 0) {
    return null;
  }
  const toggle = (mic: string) => {
    const next = open.includes(mic)
      ? open.filter((m) => m !== mic)
      : [...open, mic];
    setOpen(next);
    try {
      localStorage.setItem(OPEN_KEY, JSON.stringify(next));
    } catch {
      // private mode: open only for this visit
    }
  };
  return (
    <>
      {lists.map((l) => (
        <Exchange
          active={active}
          compact={compact}
          key={l.mic}
          list={l}
          onPick={onPick}
          onToggle={() => toggle(l.mic)}
          open={open.includes(l.mic)}
        />
      ))}
    </>
  );
}

function Exchange({
  list,
  open,
  active,
  compact,
  onPick,
  onToggle,
}: {
  list: ExchangeList;
  open: boolean;
  active: string;
  compact: boolean;
  onPick: (symbol: string) => void;
  onToggle: () => void;
}) {
  const [filter, setFilter] = useState("");
  const [shown, setShown] = useState(PAGE);
  const matches = useMemo(() => {
    const q = filter.trim().toUpperCase();
    return q ? list.symbols.filter((s) => s.includes(q)) : list.symbols;
  }, [list.symbols, filter]);
  const visible = useMemo(
    () => (open ? matches.slice(0, shown) : []),
    [open, matches, shown]
  );
  // Prices only for the stocks on screen, every minute
  const { quotes: yahoo } = useQuotes(visible, 60_000);
  const items = useMemo(
    () =>
      visible.map(
        (symbol): WatchItem => ({
          symbol,
          label: symbol,
          name: "",
          section: list.name,
        })
      ),
    [visible, list.name]
  );
  // MT5 live price + change when the broker has the stock
  const quotes = useLiveQuotes(items, yahoo, { ask: false, throttleMs: 1000 });
  // Stable row objects: a row redraws only when its own price moves
  const rowItems = useRef(new Map<string, WatchItem>());
  return (
    <section>
      <SectionHeader
        collapsed={!open}
        compact={compact}
        count={list.symbols.length}
        editing={false}
        first={false}
        last={false}
        name={`${list.name} · ${list.symbols.length}`}
        onToggle={onToggle}
      />
      {open ? (
        <>
          <div className={compact ? "px-3 pb-2" : "px-4 pb-2"}>
            <Input
              aria-label={tx("Filtrar ações")}
              className="h-8 text-sm"
              onChange={(e) => {
                setFilter(e.target.value);
                setShown(PAGE);
              }}
              placeholder={tx("Filtrar ações")}
              value={filter}
            />
          </div>
          {visible.map((symbol, n) => {
            const quote = quotes[symbol];
            const base = items[n];
            const name = quote?.name ?? base?.name ?? "";
            let item = rowItems.current.get(symbol);
            if (!item || item.name !== name) {
              item = { symbol, label: symbol, name, section: list.name };
              rowItems.current.set(symbol, item);
            }
            return (
              <Row
                active={symbol === active}
                compact={compact}
                item={item}
                key={symbol}
                onPick={onPick}
                quote={quote}
              />
            );
          })}
          {matches.length > shown ? (
            <button
              className="w-full py-3 text-muted-foreground text-sm hover:bg-muted/50 hover:text-foreground"
              onClick={() => setShown((n) => n + PAGE)}
              type="button"
            >
              {tx("Mostrar mais ({n} restantes)", {
                n: matches.length - shown,
              })}
            </button>
          ) : null}
          {matches.length === 0 ? (
            <p className="px-4 py-4 text-center text-muted-foreground text-sm">
              {tx("Nenhuma ação encontrada")}
            </p>
          ) : null}
        </>
      ) : null}
    </section>
  );
}

/** Redraws only when its own props change (not on every chart tick). */
export const ExchangeSections = memo(ExchangeSectionsView);
