"use client";

import { useEffect, useMemo, useState } from "react";
import { Input } from "@/components/ui/input";
import {
  type BrokerGroup,
  type BrokerItem,
  brokerGroups,
  searchBroker,
  useBrokerCatalog,
} from "@/lib/markets/broker-catalog";
import { useRelayList } from "@/lib/markets/relay-feed";
import { type Quote, useQuotes, type WatchItem } from "@/lib/markets/trading";
import { Row, SectionHeader } from "./trading-watchlist";

/**
 * Every symbol of the broker the MT5 collector is logged into (7,000+),
 * grouped (Forex, Índices, Commodities, Cripto, Títulos, Ações by
 * exchange), each with its own logo/flag/badge found automatically.
 * Opening one makes the EA start sending it live.
 */

const OPEN_KEY = "cb:watch-broker-open";
const PAGE = 50;

function readOpen(): string[] {
  try {
    const v = JSON.parse(localStorage.getItem(OPEN_KEY) ?? "[]") as unknown;
    return Array.isArray(v) ? v.filter((x) => typeof x === "string") : [];
  } catch {
    return [];
  }
}

const toWatch = (i: BrokerItem): WatchItem => ({
  symbol: `mt5:${i.s}`,
  label: i.ticker,
  name: i.name || i.s,
  section: i.group,
});

/** Day change from Yahoo (app symbol), price from the MT5 when it is live. */
function useItemQuotes(items: BrokerItem[]) {
  const yahoo = useMemo(
    () => items.map((i) => i.appSymbol).filter((s): s is string => !!s),
    [items]
  );
  const { quotes } = useQuotes(yahoo, 60_000);
  const live = useRelayList();
  return useMemo(() => {
    const bySym = new Map(live?.symbols.map((s) => [s.s, s]) ?? []);
    const out: Record<string, Quote | undefined> = {};
    for (const i of items) {
      const y = i.appSymbol ? quotes[i.appSymbol] : undefined;
      const m = bySym.get(i.s);
      if (m && m.b > 0) {
        const prev = y?.prevClose ?? 0;
        out[i.s] = {
          symbol: i.s,
          price: m.b,
          prevClose: prev,
          change: prev ? m.b - prev : 0,
          changePct: prev ? ((m.b - prev) / prev) * 100 : 0,
          currency: y?.currency ?? "",
          name: i.name,
          digits: m.d,
          marketState: y?.marketState ?? "",
        };
      } else {
        out[i.s] = y;
      }
    }
    return out;
  }, [items, quotes, live]);
}

function Rows({
  items,
  active,
  compact,
  onPick,
}: {
  items: BrokerItem[];
  active: string;
  compact: boolean;
  onPick: (symbol: string) => void;
}) {
  const quotes = useItemQuotes(items);
  return (
    <>
      {items.map((i) => (
        <Row
          active={`mt5:${i.s}` === active}
          compact={compact}
          item={toWatch(i)}
          key={i.s}
          onPick={onPick}
          quote={quotes[i.s]}
        />
      ))}
    </>
  );
}

function Group({
  group,
  open,
  active,
  compact,
  onPick,
  onToggle,
}: {
  group: BrokerGroup;
  open: boolean;
  active: string;
  compact: boolean;
  onPick: (symbol: string) => void;
  onToggle: () => void;
}) {
  const [shown, setShown] = useState(PAGE);
  const visible = useMemo(
    () => (open ? group.items.slice(0, shown) : []),
    [open, group.items, shown]
  );
  return (
    <section>
      <SectionHeader
        collapsed={!open}
        compact={compact}
        count={group.items.length}
        editing={false}
        first={false}
        last={false}
        name={`${group.name} · ${group.items.length}`}
        onToggle={onToggle}
      />
      {open ? (
        <>
          <Rows
            active={active}
            compact={compact}
            items={visible}
            onPick={onPick}
          />
          {group.items.length > shown ? (
            <button
              className="w-full py-3 text-muted-foreground text-sm hover:bg-muted/50 hover:text-foreground"
              onClick={() => setShown((n) => n + PAGE)}
              type="button"
            >
              Mostrar mais ({group.items.length - shown} restantes)
            </button>
          ) : null}
        </>
      ) : null}
    </section>
  );
}

export function BrokerSections({
  active,
  compact,
  onPick,
}: {
  active: string;
  compact: boolean;
  onPick: (symbol: string) => void;
}) {
  const catalog = useBrokerCatalog();
  const [open, setOpen] = useState<string[]>([]);
  const [query, setQuery] = useState("");
  useEffect(() => setOpen(readOpen()), []);
  const groups = useMemo(
    () => (catalog ? brokerGroups(catalog) : []),
    [catalog]
  );
  const found = useMemo(
    () => (catalog && query.trim() ? searchBroker(catalog, query) : null),
    [catalog, query]
  );
  if (!catalog || catalog.items.length === 0) {
    return null;
  }
  const toggle = (name: string) => {
    const next = open.includes(name)
      ? open.filter((n) => n !== name)
      : [...open, name];
    setOpen(next);
    try {
      localStorage.setItem(OPEN_KEY, JSON.stringify(next));
    } catch {
      // private mode
    }
  };
  return (
    <div className="mt-2">
      <div className="px-3 pt-3 pb-1 font-semibold text-muted-foreground text-xs uppercase tracking-wide">
        {catalog.company || "Corretora"} ·{" "}
        {catalog.items.length.toLocaleString("pt-BR")} ativos
      </div>
      <div className={compact ? "px-3 pb-2" : "px-4 pb-2"}>
        <Input
          aria-label="Buscar na corretora"
          className="h-8 text-sm"
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Buscar ticker, nome ou ISIN"
          value={query}
        />
      </div>
      {found ? (
        found.length === 0 ? (
          <p className="px-4 py-4 text-center text-muted-foreground text-sm">
            Nenhum ativo encontrado
          </p>
        ) : (
          <Rows
            active={active}
            compact={compact}
            items={found}
            onPick={onPick}
          />
        )
      ) : (
        groups.map((g) => (
          <Group
            active={active}
            compact={compact}
            group={g}
            key={g.name}
            onPick={onPick}
            onToggle={() => toggle(g.name)}
            open={open.includes(g.name)}
          />
        ))
      )}
    </div>
  );
}
