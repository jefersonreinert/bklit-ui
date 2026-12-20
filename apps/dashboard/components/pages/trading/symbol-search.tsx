"use client";

import { useQuery } from "convex/react";
import {
  type KeyboardEvent as ReactKeyboardEvent,
  type MouseEvent as ReactMouseEvent,
  type ReactNode,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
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
 * logos) first, then Yahoo Finance. Same look as the desktop app's quick
 * search: a square, borderless dialog centred on the screen (a full-height
 * sheet on phones, clear of the keyboard), the brand mark and magnifier in
 * the field, ↑ ↓ ↵ to move and open, and each row with its ticker's logo.
 */

const PAGE = 60;
const fmt = (n: number) => n.toLocaleString("pt-PT");

const toWatch = (i: BrokerItem): WatchItem => ({
  symbol: `mt5:${i.s}`,
  label: i.ticker,
  name: i.name || i.s,
  section: i.group,
});

const fold = (s: string) =>
  s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase();

/** The first match of the query in text, in the brand colour. */
function Hl({ text, q }: { text: string; q: string }) {
  const t = fold(q.trim());
  const chars = [...text];
  const flat = chars.map(fold);
  if (!t || flat.some((c) => c.length !== 1)) {
    return <>{text}</>;
  }
  const i = flat.join("").indexOf(t);
  if (i < 0) {
    return <>{text}</>;
  }
  return (
    <>
      {chars.slice(0, i).join("")}
      <mark className="bg-transparent font-bold text-foreground underline decoration-foreground/35 underline-offset-[3px]">
        {chars.slice(i, i + t.length).join("")}
      </mark>
      {chars.slice(i + t.length).join("")}
    </>
  );
}

function Kbd({ children }: { children: ReactNode }) {
  return (
    <kbd className="min-w-[18px] border border-foreground/15 bg-foreground/5 px-1.5 text-center font-sans text-[11px] text-muted-foreground">
      {children}
    </kbd>
  );
}

function BrandMark({ className }: { className?: string }) {
  return (
    <svg
      aria-hidden="true"
      className={className}
      fill="currentColor"
      viewBox="0 0 24 24"
    >
      <path d="M11.503.131 1.891 5.678a.84.84 0 0 0-.42.726v11.188c0 .3.162.575.42.724l9.609 5.55a1 1 0 0 0 .998 0l9.61-5.55a.84.84 0 0 0 .42-.724V6.404a.84.84 0 0 0-.42-.726L12.497.131a1.01 1.01 0 0 0-.996 0M2.657 6.338h18.55c.263 0 .43.287.297.515L12.23 22.918c-.062.107-.229.064-.229-.06V12.335a.59.59 0 0 0-.295-.51l-9.11-5.257c-.109-.063-.064-.23.061-.23" />
    </svg>
  );
}

function SectionTitle({ children }: { children: ReactNode }) {
  return (
    <h3 className="sticky top-0 z-10 flex items-center gap-2 bg-background px-4 pt-3 pb-1.5 font-semibold text-[11px] text-muted-foreground uppercase tracking-[.06em]">
      {children}
    </h3>
  );
}

function AddButton({ on, onAdd }: { on: boolean; onAdd: () => void }) {
  return (
    <button
      aria-label={on ? "Já está na lista" : "Adicionar à lista"}
      className="flex size-8 shrink-0 items-center justify-center text-muted-foreground transition-colors hover:bg-foreground/10 hover:text-foreground disabled:opacity-40 disabled:hover:bg-transparent"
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

/** One result: ticker logo, name, "Abrir ↵" when active, add to list. */
function Row({
  symbol,
  label,
  title,
  code,
  desc,
  q,
  inList,
  onPick,
  onAdd,
}: {
  symbol: string;
  label: string;
  title: string;
  code?: string;
  desc: string;
  q: string;
  inList: boolean;
  onPick: () => void;
  onAdd: () => void;
}) {
  return (
    <div
      className="group/row relative flex items-center gap-3 px-4 data-[active=true]:bg-foreground/[0.06] data-[active=true]:before:absolute data-[active=true]:before:inset-y-0 data-[active=true]:before:left-0 data-[active=true]:before:w-0.5 data-[active=true]:before:bg-foreground"
      data-row
    >
      <SymbolIcon className="size-9" label={label} symbol={symbol} />
      <button
        className="min-w-0 flex-1 py-2.5 text-left"
        data-pick
        onClick={onPick}
        type="button"
      >
        <span className="flex items-baseline gap-2">
          <span className="font-semibold text-[15px]">
            <Hl q={q} text={title} />
          </span>
          {code ? (
            <span className="font-mono text-[11px] text-muted-foreground">
              {code}
            </span>
          ) : null}
        </span>
        <span className="block truncate text-muted-foreground text-xs">
          <Hl q={q} text={desc} />
        </span>
      </button>
      <span className="hidden items-center gap-1.5 text-muted-foreground text-xs md:group-data-[active=true]/row:flex">
        Abrir <Kbd>↵</Kbd>
      </span>
      <AddButton on={inList} onAdd={onAdd} />
    </div>
  );
}

function BrokerRow({
  item,
  inList,
  onPick,
  q = "",
}: {
  item: BrokerItem;
  inList: boolean;
  onPick: (symbol: string) => void;
  q?: string;
}) {
  const w = toWatch(item);
  return (
    <Row
      code={item.s === item.ticker ? undefined : item.s}
      desc={[item.name, item.group].filter(Boolean).join(" · ")}
      inList={inList}
      label={item.ticker}
      onAdd={() => addToWatchlist(w)}
      onPick={() => onPick(w.symbol)}
      q={q}
      symbol={w.symbol}
      title={item.ticker}
    />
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
          <SectionTitle>Enviados pelo robô · {items.length}</SectionTitle>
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
      <SectionTitle>
        Yahoo Finance
        {loading ? <Spinner className="size-3" /> : null}
      </SectionTitle>
      {results.map((r) => (
        <Row
          code={r.symbol}
          desc={`${r.name} · ${r.type} · ${r.exchange}`}
          inList={inList.has(r.symbol)}
          key={r.symbol}
          label={labelOf(r.symbol)}
          onAdd={() =>
            addToWatchlist(
              { symbol: r.symbol, label: labelOf(r.symbol), name: r.name },
              r.type
            )
          }
          onPick={() => onPick(r.symbol)}
          q={q}
          symbol={r.symbol}
          title={labelOf(r.symbol)}
        />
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
    <p className="shrink-0 px-4 pt-2.5 pb-1 text-muted-foreground text-xs">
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
  const chip = (on: boolean) =>
    cn(
      "shrink-0 px-3 py-1.5 text-xs transition-colors",
      on
        ? "bg-foreground text-background"
        : "bg-foreground/[0.06] text-muted-foreground hover:text-foreground"
    );
  return (
    <div className="no-scrollbar flex shrink-0 gap-1 overflow-x-auto px-4 pb-2.5">
      <button
        className={chip(group === null)}
        onClick={() => onGroup(null)}
        type="button"
      >
        Todos
      </button>
      {groups.map((g) => (
        <button
          className={chip(group === g.name)}
          key={g.name}
          onClick={() => onGroup(group === g.name ? null : g.name)}
          type="button"
        >
          {g.name} · {fmt(g.items.length)}
        </button>
      ))}
    </div>
  );
}

/** ↑ ↓ moves a highlight over the rows on screen, ↵ opens it. */
function useRowNav() {
  const list = useRef<HTMLDivElement>(null);
  const active = useRef(0);
  const rows = useCallback(
    () =>
      Array.from(
        list.current?.querySelectorAll<HTMLElement>("[data-row]") ?? []
      ),
    []
  );
  const setActive = useCallback(
    (i: number, scroll = true) => {
      const all = rows();
      if (all.length === 0) {
        return;
      }
      const n = (i + all.length) % all.length;
      active.current = n;
      all.forEach((el, k) => {
        el.dataset.active = String(k === n);
      });
      if (scroll) {
        all[n]?.scrollIntoView({ block: "nearest" });
      }
    },
    [rows]
  );
  const onKeyDown = (e: ReactKeyboardEvent) => {
    const all = rows();
    const has = all.some((el) => el.dataset.active === "true");
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      if (has) {
        setActive(active.current + (e.key === "ArrowDown" ? 1 : -1));
      } else {
        setActive(0);
      }
    } else if (e.key === "Enter" && has) {
      e.preventDefault();
      all[active.current]
        ?.querySelector<HTMLButtonElement>("[data-pick]")
        ?.click();
    }
  };
  const onMouseMove = (e: ReactMouseEvent) => {
    const row = (e.target as HTMLElement).closest<HTMLElement>("[data-row]");
    if (row) {
      const i = rows().indexOf(row);
      if (i !== -1 && i !== active.current) {
        setActive(i, false);
      }
    }
  };
  return { list, setActive, onKeyDown, onMouseMove };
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
  const nav = useRowNav();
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

  // The input only exists once mounted: focus it when the dialog shows
  useEffect(() => {
    if (open && shown) {
      input.current?.focus({ preventScroll: true });
    }
  }, [open, shown]);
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
  // …with its first row highlighted
  // biome-ignore lint/correctness/useExhaustiveDependencies: reset on change
  useEffect(() => nav.setActive(0, false), [matches, mounted, nav.setActive]);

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
  const term = q.trim();

  return createPortal(
    <div className="fixed inset-0 z-[80]">
      <button
        aria-label="Fechar busca"
        className={cn(
          "absolute inset-0 bg-black/40 transition-opacity duration-300 md:bg-[radial-gradient(120%_90%_at_50%_45%,rgba(0,0,0,.22),rgba(0,0,0,.5))]",
          shown ? "opacity-100" : "opacity-0"
        )}
        onClick={onClose}
        type="button"
      />
      <div
        aria-label="Buscar ativo"
        aria-modal="true"
        className={cn(
          // phone: full-height sheet from the bottom
          "absolute inset-x-0 bottom-0 top-[calc(env(safe-area-inset-top)+0.5rem)] flex flex-col overflow-hidden bg-background text-foreground shadow-[0_32px_80px_rgba(0,0,0,.45),0_8px_24px_rgba(0,0,0,.25)] transition-all duration-300 ease-out",
          // desktop: square, borderless, centred; the top stays put
          "md:inset-x-auto md:bottom-auto md:left-1/2 md:top-[max(20px,calc(50%-290px))] md:h-[min(580px,calc(100%-40px))] md:w-[min(680px,calc(100%-40px))] md:-translate-x-1/2 md:duration-200",
          shown
            ? "translate-y-0 md:opacity-100"
            : "translate-y-full md:translate-y-2 md:opacity-0"
        )}
        role="dialog"
      >
        <div className="mx-auto mt-2 h-1 w-10 shrink-0 bg-muted-foreground/30 md:hidden" />
        <div className="flex h-14 shrink-0 items-center gap-3 border-foreground/[0.09] border-b px-4 md:h-[68px] md:px-[18px]">
          <BrandMark className="size-5 shrink-0 animate-pulse text-foreground motion-reduce:animate-none" />
          <span className="h-[18px] w-px shrink-0 bg-foreground/15" />
          <Icon
            className="size-[18px] shrink-0 text-muted-foreground"
            name="IconMagnifyingGlass"
          />
          <input
            aria-label="Buscar ativo"
            autoCapitalize="characters"
            autoComplete="off"
            autoCorrect="off"
            className="min-w-0 flex-1 bg-transparent text-[16px] caret-foreground outline-none placeholder:text-muted-foreground md:text-[17px] [&::-webkit-search-cancel-button]:appearance-none"
            enterKeyHint="search"
            onChange={(e) => setQ(e.target.value)}
            onKeyDown={nav.onKeyDown}
            placeholder="Ticker ou nome: EURUSD, Apple, ouro…"
            ref={input}
            spellCheck={false}
            type="search"
            value={q}
          />
          {q ? (
            <button
              aria-label="Limpar"
              className="grid p-1 text-muted-foreground hover:bg-foreground/10 hover:text-foreground"
              onClick={() => {
                setQ("");
                input.current?.focus();
              }}
              type="button"
            >
              <Icon className="size-4" name="IconCrossMedium" />
            </button>
          ) : null}
          <button
            className="shrink-0 px-1 font-medium text-[15px] md:hidden"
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
        <div
          className="min-h-0 flex-1 overflow-y-auto overscroll-contain border-foreground/[0.09] border-t pb-[calc(env(safe-area-inset-bottom)+1rem)] md:pb-2"
          onMouseMove={nav.onMouseMove}
          ref={nav.list}
        >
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
              <SectionTitle>
                MetaTrader · {fmt(matches.length)}
                {matches.length >= 400 ? "+" : ""}
              </SectionTitle>
              {matches.slice(0, shownCount).map((i) => (
                <BrokerRow
                  inList={inList.has(`mt5:${i.s}`)}
                  item={i}
                  key={i.s}
                  onPick={pick}
                  q={term}
                />
              ))}
              {matches.length > shownCount ? (
                <button
                  className="w-full py-3 text-center font-medium text-sm hover:bg-foreground/[0.04]"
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
            <YahooResults inList={inList} onPick={pick} q={term} />
          )}
        </div>
        <div className="hidden h-[42px] shrink-0 items-center gap-4 border-foreground/[0.09] border-t bg-foreground/[0.03] px-[18px] text-muted-foreground text-xs md:flex">
          <span className="flex items-center gap-1">
            <Kbd>↑</Kbd>
            <Kbd>↓</Kbd> navegar
          </span>
          <span className="flex items-center gap-1">
            <Kbd>↵</Kbd> abrir
          </span>
          <span className="flex items-center gap-1">
            <Kbd>Esc</Kbd> fechar
          </span>
          <span className="ml-auto">
            {idle
              ? catalog
                ? `${fmt(catalog.items.length)} ativos`
                : ""
              : `${fmt(matches.length)}${matches.length >= 400 ? "+" : ""} no MetaTrader`}
          </span>
        </div>
      </div>
    </div>,
    document.body
  );
}
