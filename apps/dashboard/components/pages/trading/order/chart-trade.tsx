"use client";

import { useMutation, useQuery } from "convex/react";
import {
  Component,
  type ReactNode,
  useCallback,
  useEffect,
  useMemo,
  useState,
} from "react";
import { api } from "@/convex/_generated/api";
import { mt5Symbol, type Side, type SymbolSpec } from "@/lib/journal/lot";
import {
  closeOrder,
  openOrder,
  setChartTrade,
  setPendingModify,
  type TradeLine,
  useDraft,
  usePendingModify,
  useTradeUi,
} from "@/lib/journal/quick-trade";
import {
  computeTicket,
  type Ticket,
  type TicketPrefs,
} from "@/lib/journal/ticket";
import {
  type BrokerCatalog,
  useBrokerCatalog,
} from "@/lib/markets/broker-catalog";
import { cn } from "@/lib/utils";
import { TelegramProvider } from "../../telegram/telegram-shared";
import { money } from "../journal/journal-summary";
import { SymbolIcon } from "../symbol-icon";
import { LastCommand, OrderTicket, type Session } from "./order-ticket";
import { errorText, LinkProvider, lotText, priceText } from "./trade-kit";

/**
 * Trading on the chart through the MT5 EA (TradingJournal FTMO Risk
 * Guardian): buy/sell buttons with the live bid/ask and the asset's logo,
 * the order sheet (lot from the risk, stop, target, partials) over the
 * chart, the order's entry / stop / target as lines that can be dragged,
 * and the open positions and pending orders with their P&L. Every order
 * still passes the EA's limits and the FTMO guard.
 */

const HEARTBEAT_MS = 30_000;
/** The EA is on its 1 s sync while the chart asks for quotes. */
const LINKED_MS = 4000;
const ONLINE_MS = 20_000;
const MT5_PREFIX = /^mt5:/i;

/** Defaults of the ticket (the same key as the "Operar" screen). */
const PREFS_KEY = "cb:trade:ticket";
const DEFAULT_PREFS: TicketPrefs = {
  riskPct: 1,
  slMode: "pips",
  slPips: 20,
  tpMode: "rr",
  rr: 2,
  commission: 0,
  partialsOn: false,
  levels: [{ r: 1, pct: 50 }],
  breakeven: true,
};

function readPrefs(): TicketPrefs {
  try {
    const raw = localStorage.getItem(PREFS_KEY);
    return raw ? { ...DEFAULT_PREFS, ...JSON.parse(raw) } : DEFAULT_PREFS;
  } catch {
    return DEFAULT_PREFS;
  }
}

/** The MT5 name of the chart's asset on the EA's account. */
export function orderSymbol(
  chart: string,
  symbols: string[],
  catalog: BrokerCatalog | null | undefined
) {
  const raw = chart.replace(MT5_PREFIX, "");
  if (symbols.includes(raw) || catalog?.bySymbol.has(raw)) {
    return raw;
  }
  const watched = mt5Symbol(chart, symbols);
  if (watched) {
    return watched;
  }
  // Stocks, ETFs…: the broker symbol whose app symbol is this chart's
  const hit = catalog?.items.find((i) => i.appSymbol === chart);
  return hit?.s ?? null;
}

function useNow(every: number) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), every);
    return () => clearInterval(id);
  }, [every]);
  return now;
}

const HEX = /^#([0-9a-f]{6}|[0-9a-f]{3})$/i;

/** Black or white text, whichever reads on `bg` (hex; else white). */
function textOn(bg: string) {
  const m = HEX.exec(bg.trim());
  if (!m?.[1]) {
    return "#fff";
  }
  const h =
    m[1].length === 3
      ? m[1]
          .split("")
          .map((c) => c + c)
          .join("")
      : m[1];
  const [r, g, b] = [0, 2, 4].map((i) =>
    Number.parseInt(h.slice(i, i + 2), 16)
  );
  const lum = (0.299 * (r ?? 0) + 0.587 * (g ?? 0) + 0.114 * (b ?? 0)) / 255;
  return lum > 0.6 ? "#111" : "#fff";
}

const sideWord = (side: Side) => (side === "buy" ? "Compra" : "Venda");

/** Preview of the order being prepared + positions / orders of the asset. */
function chartLines({
  session,
  symbol,
  ticket,
  open,
  side,
  showPositions,
  showPnl,
  modify,
}: {
  session: Session;
  symbol: string;
  ticket: Ticket | null;
  open: boolean;
  side: Side;
  showPositions: boolean;
  showPnl: boolean;
  modify: { ticket: string; sl: number; tp: number; what: "sl" | "tp" } | null;
}): TradeLine[] {
  const lines: TradeLine[] = [];
  const cur = session.info.currency;
  if (open && ticket) {
    lines.push({
      id: "entry",
      role: "entry",
      price: ticket.entry,
      label: `${sideWord(side)} ${lotText(ticket.lot.lot)}`,
      draggable: true,
    });
    if (ticket.sl > 0) {
      lines.push({
        id: "sl",
        role: "sl",
        price: ticket.sl,
        label: "Stop",
        money: `−${money(ticket.lot.risk)} ${cur} (${ticket.lot.riskPct.toFixed(2)}%)`,
        draggable: true,
      });
    }
    if (ticket.tp > 0) {
      lines.push({
        id: "tp",
        role: "tp",
        price: ticket.tp,
        label: "Alvo",
        money: `+${money(ticket.reward)} ${cur}`,
        draggable: true,
      });
    }
  }
  if (!showPositions) {
    return lines;
  }
  const levels = (t: string, sl: number, tp: number) => {
    const moved = modify?.ticket === t ? modify : null;
    const s = moved?.what === "sl" ? moved.sl : sl;
    const p = moved?.what === "tp" ? moved.tp : tp;
    if (s > 0) {
      lines.push({
        id: `sl-${t}`,
        role: "sl",
        price: s,
        label: moved?.what === "sl" ? `Novo stop #${t}` : `SL #${t}`,
        draggable: true,
        ticket: t,
      });
    }
    if (p > 0) {
      lines.push({
        id: `tp-${t}`,
        role: "tp",
        price: p,
        label: moved?.what === "tp" ? `Novo alvo #${t}` : `TP #${t}`,
        draggable: true,
        ticket: t,
      });
    }
  };
  for (const p of session.positions.filter((x) => x.symbol === symbol)) {
    lines.push({
      id: `pos-${p.ticket}`,
      role: "position",
      price: p.priceOpen,
      label: `${sideWord(p.side)} ${lotText(p.volume)}`,
      money: showPnl ? `${money(p.profit + p.swap, true)} ${cur}` : undefined,
      draggable: false,
      ticket: p.ticket,
    });
    levels(p.ticket, p.sl, p.tp);
  }
  for (const o of session.orders.filter((x) => x.symbol === symbol)) {
    lines.push({
      id: `ord-${o.ticket}`,
      role: "order",
      price: o.price,
      label: `${sideWord(o.side)} ${o.type} ${lotText(o.volume)}`,
      draggable: false,
      ticket: o.ticket,
    });
    levels(o.ticket, o.sl, o.tp);
  }
  return lines;
}

/** SELL bid | spread | BUY ask, with the asset's logo (top left). */
function BuySellBar({
  chartSymbol,
  label,
  quote,
  digits,
  spreadPips,
  up,
  down,
  onSide,
}: {
  chartSymbol: string;
  label: string;
  quote: { bid: number; ask: number } | undefined;
  digits: number;
  spreadPips: number | null;
  up: string;
  down: string;
  onSide: (s: Side) => void;
}) {
  const box =
    "flex min-w-[84px] flex-col items-start rounded-md px-2.5 py-1 text-left leading-tight shadow-sm active:scale-[0.97]";
  return (
    <div className="pointer-events-auto flex items-center gap-1.5">
      <SymbolIcon className="size-7" label={label} symbol={chartSymbol} />
      <button
        className={box}
        onClick={() => onSide("sell")}
        style={{ background: down, color: textOn(down) }}
        type="button"
      >
        <span className="font-semibold text-[10px] uppercase tracking-wide opacity-90">
          Vender
        </span>
        <span className="font-mono font-semibold text-[13px] tabular-nums">
          {quote ? priceText(quote.bid, digits) : "—"}
        </span>
      </button>
      <span className="min-w-7 text-center font-mono text-[10px] text-muted-foreground tabular-nums">
        {spreadPips == null ? "" : spreadPips.toFixed(1)}
      </span>
      <button
        className={box}
        onClick={() => onSide("buy")}
        style={{ background: up, color: textOn(up) }}
        type="button"
      >
        <span className="font-semibold text-[10px] uppercase tracking-wide opacity-90">
          Comprar
        </span>
        <span className="font-mono font-semibold text-[13px] tabular-nums">
          {quote ? priceText(quote.ask, digits) : "—"}
        </span>
      </button>
    </div>
  );
}

function SheetHeader({
  chartSymbol,
  label,
  name,
  symbol,
  quote,
  digits,
  onClose,
}: {
  chartSymbol: string;
  label: string;
  name: string;
  symbol: string | null;
  quote: { bid: number; ask: number } | undefined;
  digits: number;
  onClose: () => void;
}) {
  return (
    <div className="sticky top-0 z-10 flex items-center gap-3 border-b bg-background px-4 py-3">
      <SymbolIcon className="size-10" label={label} symbol={chartSymbol} />
      <div className="min-w-0 flex-1">
        <p className="truncate font-semibold">{name}</p>
        <p className="truncate text-muted-foreground text-xs">
          {symbol ? `MT5: ${symbol}` : "Não encontrado no MT5"}
          {quote
            ? ` · ${priceText(quote.bid, digits)} / ${priceText(quote.ask, digits)}`
            : ""}
        </p>
      </div>
      <button
        aria-label="Fechar"
        className="rounded-full border px-2.5 py-1 text-sm"
        onClick={onClose}
        type="button"
      >
        ✕
      </button>
    </div>
  );
}

/** Asks to confirm a SL/TP moved on the chart (sent at once in one-click). */
function ModifyBar({ account }: { account: string }) {
  const pending = usePendingModify();
  const ui = useTradeUi();
  const modify = useMutation(api.eatrade.modify);
  const [error, setError] = useState("");
  const send = useCallback(async () => {
    if (!pending) {
      return;
    }
    try {
      await modify({
        account,
        ticket: pending.ticket,
        sl: pending.sl,
        tp: pending.tp,
      });
      setError("");
    } catch (e) {
      setError(errorText(e));
    } finally {
      setPendingModify(null);
    }
  }, [pending, modify, account]);
  useEffect(() => {
    if (pending && ui.oneClick) {
      send();
    }
  }, [pending, ui.oneClick, send]);
  if (error) {
    return (
      <div className="pointer-events-auto rounded-full border bg-card px-3 py-1.5 text-[var(--down)] text-xs shadow">
        {error}
      </div>
    );
  }
  if (!pending || ui.oneClick) {
    return null;
  }
  return (
    <div className="pointer-events-auto flex items-center gap-2 rounded-full border bg-card/95 py-1 pr-1 pl-3 text-xs shadow-lg backdrop-blur">
      <span>
        Mover {pending.what === "sl" ? "o stop" : "o alvo"} de #{pending.ticket}{" "}
        para {pending.what === "sl" ? pending.sl : pending.tp}?
      </span>
      <button
        className="rounded-full px-2.5 py-1 text-muted-foreground"
        onClick={() => setPendingModify(null)}
        type="button"
      >
        Cancelar
      </button>
      <button
        className="rounded-full bg-foreground px-2.5 py-1 text-background"
        onClick={send}
        type="button"
      >
        Confirmar
      </button>
    </div>
  );
}

/** The EA's session, the chart asset's MT5 name, its spec and live quote. */
function useEaLink(chartSymbol: string, active: boolean) {
  const session = useQuery(api.eatrade.session, {});
  const catalog = useBrokerCatalog();
  const watch = useMutation(api.eatrade.watch);
  const account = session?.account ?? "";
  const symbol = session
    ? orderSymbol(chartSymbol, session.symbols, catalog)
    : null;

  // Ask the EA to quote this asset (and poll every second) while trading
  useEffect(() => {
    if (!(account && symbol && active)) {
      return;
    }
    const beat = () => {
      watch({ account, symbols: [symbol] }).catch(() => undefined);
    };
    beat();
    const id = setInterval(beat, HEARTBEAT_MS);
    return () => clearInterval(id);
  }, [account, symbol, active, watch]);

  const specs = useQuery(
    api.eatrade.specs,
    account && symbol ? { account, symbols: [symbol] } : "skip"
  );
  const spec: SymbolSpec | undefined = specs?.[0];
  const quote = session?.quotes.find((q) => q.symbol === symbol);
  return { session, account, symbol, spec, quote, digits: spec?.digits ?? 5 };
}

type Link = ReturnType<typeof useEaLink>;

/** One-click: a market order with the saved risk, stop and target. */
function useQuickOrder(link: Link) {
  const send = useMutation(api.eatrade.sendOrder);
  const [quick, setQuick] = useState<{ id: string | null; error: string }>({
    id: null,
    error: "",
  });
  const run = async (side: Side) => {
    const { session, symbol, spec, quote, account } = link;
    if (!(session && symbol && spec && quote)) {
      openOrder(side);
      return;
    }
    const saved = readPrefs();
    const prefs: TicketPrefs = {
      ...saved,
      slMode: "pips",
      tpMode: saved.tpMode === "price" ? "rr" : saved.tpMode,
    };
    const t = computeTicket({
      prefs,
      side,
      type: "market",
      pendingPrice: 0,
      slPrice: 0,
      tpPrice: 0,
      spec,
      quote,
      balance: session.info.balance,
      limits: session.limits,
    });
    if (!t || t.errors.length > 0) {
      openOrder(side);
      return;
    }
    try {
      const id = await send({
        account,
        symbol,
        side,
        orderType: "market",
        volume: t.lot.lot,
        sl: t.sl,
        tp: t.tp,
        partials: t.targets.map((x) => ({ price: x.price, volume: x.volume })),
        breakeven: prefs.partialsOn && prefs.breakeven,
        comment: "Grafico 1-clique",
        riskPct: t.lot.riskPct,
      });
      setQuick({ id, error: "" });
    } catch (e) {
      setQuick({ id: null, error: errorText(e) });
    }
  };
  return { quick, run };
}

function spreadOf(link: Link) {
  const { spec, quote } = link;
  if (!(spec && quote)) {
    return null;
  }
  const pip =
    spec.digits === 3 || spec.digits === 5 ? spec.point * 10 : spec.point;
  return (quote.ask - quote.bid) / pip;
}

function problemOf(link: Link, label: string, online: boolean) {
  const { session, symbol } = link;
  if (session === null) {
    return "O EA do MT5 ainda não sincronizou com o app. Confira se o MT5 está aberto e o EA anexado.";
  }
  if (session && !symbol) {
    return `${label} não foi encontrado na conta MT5 #${session.account} (${session.server}).`;
  }
  if (session && !online) {
    return "O EA está offline há mais de 20 s: as ordens podem expirar.";
  }
  return "";
}

/** Publishes the order preview and the positions as chart lines. */
function useLines(link: Link, chartSymbol: string, ticket: Ticket | null) {
  const ui = useTradeUi();
  const draft = useDraft();
  const modify = usePendingModify();
  const { session, symbol, digits, quote } = link;
  const lines = useMemo(
    () =>
      session && symbol
        ? chartLines({
            session,
            symbol,
            ticket,
            open: draft.open,
            side: draft.side,
            showPositions: ui.positions,
            showPnl: ui.pnl,
            modify,
          })
        : [],
    [session, symbol, ticket, draft.open, draft.side, ui, modify]
  );
  useEffect(() => {
    setChartTrade({
      chartSymbol,
      digits,
      lines,
      market: quote ? { bid: quote.bid, ask: quote.ask } : null,
    });
  }, [chartSymbol, digits, lines, quote]);
  useEffect(() => () => setChartTrade(null), []);
}

function OrderPanel({
  link,
  chartSymbol,
  label,
  name,
  onTicket,
}: {
  link: Link;
  chartSymbol: string;
  label: string;
  name: string;
  onTicket: (t: Ticket | null) => void;
}) {
  const ui = useTradeUi();
  const now = useNow(1000);
  const { session, symbol, spec, quote, digits } = link;
  const age = session ? now - session.updatedAt : Number.POSITIVE_INFINITY;
  const problem = problemOf(link, label, age < ONLINE_MS);
  return (
    <div
      className={cn(
        "absolute inset-x-0 bottom-0 z-[45] h-[46%] overflow-y-auto rounded-t-2xl border-t bg-background shadow-2xl",
        "md:inset-x-auto md:top-2 md:right-2 md:bottom-2 md:h-auto md:w-[380px] md:rounded-2xl md:border"
      )}
    >
      <SheetHeader
        chartSymbol={chartSymbol}
        digits={digits}
        label={label}
        name={name}
        onClose={closeOrder}
        quote={quote}
        symbol={symbol}
      />
      <div className="p-4">
        {problem ? (
          <p className="mb-3 rounded-xl bg-muted p-3 text-sm">{problem}</p>
        ) : null}
        {session && symbol ? (
          <LinkProvider value={age < LINKED_MS}>
            <OrderTicket
              bound
              header={
                <p className="text-muted-foreground text-xs">
                  Arraste as linhas de entrada, stop e alvo no gráfico.
                  {ui.oneClick ? " Um clique ligado: envia sem confirmar." : ""}
                </p>
              }
              onSymbol={() => undefined}
              onTicket={onTicket}
              session={session}
              spec={spec}
              symbol={symbol}
            />
          </LinkProvider>
        ) : null}
      </div>
    </div>
  );
}

function Inner({
  chartSymbol,
  label,
  name,
  up,
  down,
}: {
  chartSymbol: string;
  label: string;
  name: string;
  up: string;
  down: string;
}) {
  const ui = useTradeUi();
  const draft = useDraft();
  const link = useEaLink(chartSymbol, ui.buttons || draft.open || ui.positions);
  const [ticket, setTicket] = useState<Ticket | null>(null);
  const { quick, run } = useQuickOrder(link);
  useLines(link, chartSymbol, draft.open ? ticket : null);

  const onSide = (side: Side) => {
    if (ui.oneClick) {
      run(side);
    } else {
      openOrder(side);
    }
  };

  return (
    <>
      {ui.buttons ? (
        <div className="pointer-events-none absolute top-6 right-16 z-20 flex flex-col items-end gap-1 md:top-2 md:right-auto md:left-16 md:items-start">
          <BuySellBar
            chartSymbol={chartSymbol}
            digits={link.digits}
            down={down}
            label={label}
            onSide={onSide}
            quote={link.quote}
            spreadPips={spreadOf(link)}
            up={up}
          />
          {quick.error ? (
            <p className="pointer-events-auto rounded-md bg-card/95 px-2 py-1 text-[var(--down)] text-xs shadow">
              {quick.error}
            </p>
          ) : null}
          {quick.id ? (
            <div className="pointer-events-auto rounded-md bg-card/95 px-2 py-1 shadow">
              <LastCommand account={link.account} id={quick.id as never} />
            </div>
          ) : null}
        </div>
      ) : null}
      <div className="pointer-events-none absolute top-2 left-1/2 z-40 -translate-x-1/2">
        {link.account ? <ModifyBar account={link.account} /> : null}
      </div>
      {draft.open ? (
        <OrderPanel
          chartSymbol={chartSymbol}
          label={label}
          link={link}
          name={name}
          onTicket={setTicket}
        />
      ) : null}
    </>
  );
}

/** Keeps a Convex error out of the chart. */
class Boundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  render() {
    return this.state.failed ? null : this.props.children;
  }
}

export function ChartTrade(props: {
  chartSymbol: string;
  label: string;
  name: string;
  up: string;
  down: string;
}) {
  return (
    <TelegramProvider fallback={null}>
      <Boundary>
        <Inner {...props} />
      </Boundary>
    </TelegramProvider>
  );
}
