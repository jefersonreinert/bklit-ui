"use client";

import { useQuery } from "convex/react";
import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Spinner } from "@/components/ui/spinner";
import { api } from "@/convex/_generated/api";
import { Icon } from "@/lib/icons";
import {
  type BrokerCatalog,
  type BrokerItem,
  brokerGroups,
  searchBroker,
  useBrokerCatalog,
} from "@/lib/markets/broker-catalog";
import {
  addToWatchlist,
  labelOf,
  useSymbolSearch,
  type WatchItem,
} from "@/lib/markets/trading";
import { cn } from "@/lib/utils";
import { TelegramProvider } from "../telegram/telegram-shared";
import { SymbolIcon } from "./symbol-icon";

/**
 * Find any asset: every symbol of the MetaTrader broker (7,000+, with
 * logos) first, then Yahoo Finance. Full-height panel that slides up from
 * the bottom with the search field at the top (stays clear of the phone
 * keyboard). Shows how many symbols the EA sends (its Market Watch).
 */

const PAGE = 60;
const fmt = (n: number) => n.toLocaleString("pt-PT");

const toWatch = (i: BrokerItem): WatchItem => ({
  symbol: `mt5:${i.s}`,
  label: i.ticker,
  name: i.name || i.s,
  section: i.group,
});

function AddButton({ on, onAdd }: { on: boolean; onAdd: () => void }) {
  return (
    <button
      aria-label={on ? "Já está na lista" : "Adicionar à lista"}
      className="flex size-8 shrink-0 items-center justify-center rounded-full bg-muted disabled:opacity-40"
      disabled={on}
      onClick={onAdd}
      type="button"
    >
      <Icon
        className="size-4"
        name={on ? "IconCheckmark1" : "IconPlusMedium"}
      />
    </button>
  );
}

function BrokerRow({
  item,
  inList,
  onPick,
}: {
  item: BrokerItem;
  inList: boolean;
  onPick: (symbol: string) => void;
}) {
  const w = toWatch(item);
  return (
    <div className="flex items-center gap-3 border-border/50 border-b px-4">
      <SymbolIcon className="size-9" label={item.ticker} symbol={w.symbol} />
      <button
        className="min-w-0 flex-1 py-2.5 text-left"
        onClick={() => onPick(w.symbol)}
        type="button"
      >
        <span className="flex items-baseline gap-2">
          <span className="font-semibold text-[15px]">{item.ticker}</span>
          {item.s === item.ticker ? null : (
            <span className="font-mono text-[11px] text-muted-foreground">
              {item.s}
            </span>
          )}
        </span>
        <span className="block truncate text-muted-foreground text-xs">
          {[item.name, item.group].filter(Boolean).join(" · ")}
        </span>
      </button>
      <AddButton on={inList} onAdd={() => addToWatchlist(w)} />
    </div>
  );
}

/** The EA's Market Watch: the symbols it sends to the app right now. */
function RobotSymbols({
  catalog,
  inList,
  onPick,
  showList,
}: {
  catalog: BrokerCatalog | null | undefined;
  inList: Set<string>;
  onPick: (symbol: string) => void;
  showList: boolean;
}) {
  const session = useQuery(api.eatrade.session, {});
  const symbols = session?.symbols ?? [];
  const items = useMemo(
    () =>
      symbols.map(
        (s) =>
          catalog?.bySymbol.get(s) ??
          ({
            s,
            ticker: s,
            name: "",
            group: "",
            kind: "other",
            appSymbol: null,
          } as unknown as BrokerItem)
      ),
    [symbols, catalog]
  );
  if (!session) {
    return null;
  }
  return (
    <>
      {showList ? null : (
        <p className="px-4 pb-2 text-muted-foreground text-xs">
          Robô (conta {session.account}): envia{" "}
          <b className="text-foreground">{fmt(symbols.length)}</b> ativos do
          Market Watch ao app
        </p>
      )}
      {showList && items.length > 0 ? (
        <section>
          <h3 className="sticky top-0 z-10 bg-background px-4 py-2 font-semibold text-muted-foreground text-xs uppercase tracking-wide">
            Enviados pelo robô · {items.length}
          </h3>
          {items.map((i) => (
            <BrokerRow
              inList={inList.has(`mt5:${i.s}`)}
              item={i}
              key={i.s}
              onPick={onPick}
            />
          ))}
        </section>
      ) : null}
    </>
  );
}

function YahooResults({
  q,
  inList,
  onPick,
}: {
  q: string;
  inList: Set<string>;
  onPick: (symbol: string) => void;
}) {
  const { results, loading } = useSymbolSearch(q);
  if (!q) {
    return null;
  }
  return (
    <section>
      <h3 className="sticky top-0 z-10 flex items-center gap-2 bg-background px-4 py-2 font-semibold text-muted-foreground text-xs uppercase tracking-wide">
        Yahoo Finance
        {loading ? <Spinner className="size-3" /> : null}
      </h3>
      {results.map((r) => (
        <div
          className="flex items-center gap-3 border-border/50 border-b px-4"
          key={r.symbol}
        >
          <SymbolIcon
            className="size-9"
            label={labelOf(r.symbol)}
            symbol={r.symbol}
          />
          <button
            className="min-w-0 flex-1 py-2.5 text-left"
            onClick={() => onPick(r.symbol)}
            type="button"
          >
            <span className="flex items-baseline gap-2">
              <span className="font-semibold text-[15px]">
                {labelOf(r.symbol)}
              </span>
              <span className="text-[11px] text-muted-foreground">
                {r.symbol}
              </span>
            </span>
            <span className="block truncate text-muted-foreground text-xs">
              {r.name} · {r.type} · {r.exchange}
            </span>
          </button>
          <AddButton
            on={inList.has(r.symbol)}
            onAdd={() =>
              addToWatchlist(
                { symbol: r.symbol, label: labelOf(r.symbol), name: r.name },
                r.type
              )
            }
          />
        </div>
      ))}
      {!loading && results.length === 0 ? (
        <p className="px-4 py-4 text-muted-foreground text-sm">
          Nada no Yahoo Finance.
        </p>
      ) : null}
    </section>
  );
}

/** Broker results: the search, or a whole group when one is picked. */
function brokerMatches(
  catalog: BrokerCatalog | null | undefined,
  q: string,
  group: string | null
) {
  if (!catalog) {
    return [];
  }
  const pool = group
    ? { ...catalog, items: catalog.items.filter((i) => i.group === group) }
    : catalog;
  if (!q.trim()) {
    return group ? pool.items : [];
  }
  return searchBroker(pool as BrokerCatalog, q, 400);
}

function useSlide(open: boolean) {
  // mounted → shown next frame (slide-up), closing → unmount after it
  const [mounted, setMounted] = useState(open);
  const [shown, setShown] = useState(false);
  useEffect(() => {
    if (open) {
      setMounted(true);
      const id = requestAnimationFrame(() =>
        requestAnimationFrame(() => setShown(true))
      );
      return () => cancelAnimationFrame(id);
    }
    setShown(false);
    const t = setTimeout(() => setMounted(false), 280);
    return () => clearTimeout(t);
  }, [open]);
  return { mounted, shown };
}

function CatalogLine({
  catalog,
}: {
  catalog: BrokerCatalog | null | undefined;
}) {
  return (
    <p className="shrink-0 px-4 pb-1 text-muted-foreground text-xs">
      {catalog === undefined ? "A carregar ativos do MetaTrader…" : null}
      {catalog === null ? "Catálogo do MetaTrader indisponível." : null}
      {catalog ? (
        <>
          MetaTrader · {catalog.company} ·{" "}
          <b className="text-foreground">{fmt(catalog.items.length)}</b> ativos
        </>
      ) : null}
    </p>
  );
}

function GroupChips({
  groups,
  group,
  onGroup,
}: {
  groups: { name: string; items: BrokerItem[] }[];
  group: string | null;
  onGroup: (g: string | null) => void;
}) {
  if (groups.length === 0) {
    return null;
  }
  const setGroup = onGroup;
  return (
    <div className="no-scrollbar flex shrink-0 gap-1.5 overflow-x-auto px-4 pb-2">
      <button
        className={cn(
          "shrink-0 rounded-full px-3 py-1.5 text-xs",
          group === null ? "bg-foreground text-background" : "bg-muted"
        )}
        onClick={() => setGroup(null)}
        type="button"
      >
        Todos
      </button>
      {groups.map((g) => (
        <button
          className={cn(
            "shrink-0 rounded-full px-3 py-1.5 text-xs",
            group === g.name ? "bg-foreground text-background" : "bg-muted"
          )}
          key={g.name}
          onClick={() => setGroup(group === g.name ? null : g.name)}
          type="button"
        >
          {g.name} · {fmt(g.items.length)}
        </button>
      ))}
    </div>
  );
}

export function SymbolSearch({
  open,
  onClose,
  onPick,
  watchlist,
}: {
  open: boolean;
  onClose: () => void;
  onPick: (symbol: string) => void;
  watchlist: WatchItem[];
}) {
  const [q, setQ] = useState("");
  const [group, setGroup] = useState<string | null>(null);
  const [shownCount, setShownCount] = useState(PAGE);
  const input = useRef<HTMLInputElement>(null);
  const catalog = useBrokerCatalog();
  const { mounted, shown } = useSlide(open);
  const inList = useMemo(
    () => new Set(watchlist.map((w) => w.symbol)),
    [watchlist]
  );
  const groups = useMemo(
    () => (catalog ? brokerGroups(catalog) : []),
    [catalog]
  );
  const matches = useMemo(
    () => brokerMatches(catalog, q, group),
    [catalog, q, group]
  );

  useEffect(() => {
    if (open) {
      input.current?.focus({ preventScroll: true });
    }
  }, [open]);
  useEffect(() => {
    if (!open) {
      return;
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        onClose();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);
  // A new search or group starts at the top of the list
  // biome-ignore lint/correctness/useExhaustiveDependencies: reset on change
  useEffect(() => setShownCount(PAGE), [q, group]);

  if (!mounted || typeof document === "undefined") {
    return null;
  }
  const pick = (symbol: string) => {
    onPick(symbol);
    setQ("");
    setGroup(null);
    onClose();
  };
  const idle = !(q.trim() || group);

  return createPortal(
    <div className="fixed inset-0 z-[80]">
      <button
        aria-label="Fechar busca"
        className={cn(
          "absolute inset-0 bg-black/40 transition-opacity duration-300",
          shown ? "opacity-100" : "opacity-0"
        )}
        onClick={onClose}
        type="button"
      />
      <div
        aria-label="Buscar ativo"
        aria-modal="true"
        className={cn(
          "absolute inset-x-0 bottom-0 flex flex-col overflow-hidden rounded-t-[28px] border-t bg-background text-foreground shadow-2xl transition-transform duration-300 ease-out md:mx-auto md:max-w-xl",
          "top-[calc(env(safe-area-inset-top)+0.5rem)]",
          shown ? "translate-y-0" : "translate-y-full"
        )}
        role="dialog"
      >
        <div className="mx-auto mt-2 h-1.5 w-10 shrink-0 rounded-full bg-muted-foreground/30" />
        <div className="flex shrink-0 items-center gap-2 px-4 pt-3 pb-2">
          <label className="flex h-11 min-w-0 flex-1 items-center gap-2 rounded-xl bg-muted px-3">
            <Icon
              className="size-5 shrink-0 text-muted-foreground"
              name="IconMagnifyingGlass"
            />
            <input
              aria-label="Buscar ativo"
              autoCapitalize="characters"
              autoComplete="off"
              autoCorrect="off"
              className="min-w-0 flex-1 bg-transparent text-[16px] outline-none placeholder:text-muted-foreground [&::-webkit-search-cancel-button]:appearance-none"
              enterKeyHint="search"
              onChange={(e) => setQ(e.target.value)}
              placeholder="Ticker ou nome: EURUSD, Apple, ouro…"
              ref={input}
              spellCheck={false}
              type="search"
              value={q}
            />
            {q ? (
              <button
                aria-label="Limpar"
                className="text-muted-foreground"
                onClick={() => {
                  setQ("");
                  input.current?.focus();
                }}
                type="button"
              >
                <Icon className="size-4" name="IconCrossMedium" />
              </button>
            ) : null}
          </label>
          <button
            className="shrink-0 px-1 font-medium text-[15px]"
            onClick={onClose}
            type="button"
          >
            Cancelar
          </button>
        </div>
        <CatalogLine catalog={catalog} />
        <TelegramProvider fallback={null}>
          <RobotSymbols
            catalog={catalog}
            inList={inList}
            onPick={pick}
            showList={false}
          />
        </TelegramProvider>
        <GroupChips group={group} groups={groups} onGroup={setGroup} />
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain border-t pb-[calc(env(safe-area-inset-bottom)+1rem)]">
          {idle ? (
            <TelegramProvider fallback={null}>
              <RobotSymbols
                catalog={catalog}
                inList={inList}
                onPick={pick}
                showList
              />
            </TelegramProvider>
          ) : (
            <section>
              <h3 className="sticky top-0 z-10 bg-background px-4 py-2 font-semibold text-muted-foreground text-xs uppercase tracking-wide">
                MetaTrader · {fmt(matches.length)}
                {matches.length >= 400 ? "+" : ""}
              </h3>
              {matches.slice(0, shownCount).map((i) => (
                <BrokerRow
                  inList={inList.has(`mt5:${i.s}`)}
                  item={i}
                  key={i.s}
                  onPick={pick}
                />
              ))}
              {matches.length > shownCount ? (
                <button
                  className="w-full py-3 text-center font-medium text-sm"
                  onClick={() => setShownCount((n) => n + PAGE)}
                  type="button"
                >
                  Mostrar mais ({fmt(matches.length - shownCount)})
                </button>
              ) : null}
              {catalog && matches.length === 0 ? (
                <p className="px-4 py-4 text-muted-foreground text-sm">
                  Nenhum ativo do MetaTrader com “{q}”.
                </p>
              ) : null}
            </section>
          )}
          {group ? null : (
            <YahooResults inList={inList} onPick={pick} q={q.trim()} />
          )}
        </div>
      </div>
    </div>,
    document.body
  );
}
