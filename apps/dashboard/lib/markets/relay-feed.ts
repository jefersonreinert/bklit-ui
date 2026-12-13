"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { Row } from "../metatrader/ohlc-archive";
import type { OhlcCandle, OhlcTick } from "../metatrader/ohlc-feed";
import {
  type Aggregator,
  type AlignOptions,
  createAggregator,
} from "./aggregate";
import { useBrokerCatalog } from "./broker-catalog";
import { matchFeedSymbol, rowCandle, rowTick } from "./mt5-candles";
import { siteUrl } from "./site-url";
import { type CustomTf, parseTimeframe, sourceFor } from "./timeframe";

/**
 * Live MT5 prices straight from the relay on the server (services/mt5-relay):
 * the CasaBrasaFastFeed EA streams every tick there, the browser gets them
 * over one WebSocket — no database in between, so it is real time and costs
 * nothing per tick. Any timeframe: the MT5 ones directly, custom minutes /
 * hours / days built from them, seconds and tick charts from the ticks.
 */

const base = () => `${siteUrl()}/mt5`;
const wsUrl = () => `${base().replace(/^http/, "ws")}/ws`;

export interface RelaySymbol {
  s: string;
  /** digits */
  d: number;
  /** last tick time (ms) */
  m: number;
  b: number;
  a: number;
  n?: string;
  path?: string;
}

interface RelayList {
  /** broker clock − UTC (s) */
  offset: number;
  symbols: RelaySymbol[];
}

/* ------------------------------ Symbol list ------------------------------- */

const LIST_TTL = 60_000;
let listCache: { at: number; list: RelayList | null } | null = null;
let listLoading: Promise<RelayList | null> | null = null;

async function fetchList(): Promise<RelayList | null> {
  try {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 5000);
    const res = await fetch(`${base()}/symbols`, { signal: ctrl.signal });
    clearTimeout(timer);
    if (!res.ok) {
      return null;
    }
    const data = (await res.json()) as {
      offset?: number;
      quotes?: (RelaySymbol | null)[];
    };
    return {
      offset: data.offset ?? 0,
      symbols: (data.quotes ?? []).filter((q): q is RelaySymbol => !!q?.s),
    };
  } catch {
    return null;
  }
}

function loadList(): Promise<RelayList | null> {
  if (listCache && Date.now() - listCache.at < LIST_TTL) {
    return Promise.resolve(listCache.list);
  }
  listLoading ??= fetchList().then((list) => {
    listCache = { at: Date.now(), list };
    listLoading = null;
    return list;
  });
  return listLoading;
}

/** Symbols the relay streams now (null: relay unreachable; undefined: loading). */
export function useRelayList(): RelayList | null | undefined {
  const [list, setList] = useState<RelayList | null | undefined>(
    listCache?.list ?? undefined
  );
  useEffect(() => {
    let alive = true;
    const load = () =>
      loadList().then((l) => {
        if (alive) {
          setList(l);
        }
      });
    load();
    const id = setInterval(load, LIST_TTL);
    return () => {
      alive = false;
      clearInterval(id);
    };
  }, []);
  return list;
}

/* --------------------------------- Socket --------------------------------- */

// biome-ignore lint/suspicious/noExplicitAny: relay messages are plain JSON
type Msg = any;
type Listener = (m: Msg) => void;

interface Sub {
  msg: Record<string, unknown>;
  listeners: Set<Listener>;
}

/** One WebSocket for the whole app, reconnecting and re-subscribing. */
class RelaySocket {
  private ws: WebSocket | null = null;
  private subs = new Map<string, Sub>();
  private retry: ReturnType<typeof setTimeout> | null = null;
  private idle: ReturnType<typeof setTimeout> | null = null;
  offsetSec = 0;
  online = false;
  private statusListeners = new Set<() => void>();

  onStatus(fn: () => void) {
    this.statusListeners.add(fn);
    return () => {
      this.statusListeners.delete(fn);
    };
  }

  private status(online: boolean) {
    this.online = online;
    for (const fn of this.statusListeners) {
      fn();
    }
  }

  private connect() {
    if (this.ws || typeof WebSocket === "undefined") {
      return;
    }
    const ws = new WebSocket(wsUrl());
    this.ws = ws;
    ws.onopen = () => {
      for (const sub of this.subs.values()) {
        ws.send(JSON.stringify(sub.msg));
      }
    };
    ws.onmessage = (e) => {
      let m: Msg;
      try {
        m = JSON.parse(String(e.data));
      } catch {
        return;
      }
      if (m.e === "hello") {
        this.offsetSec = Number(m.offset) || 0;
        this.status(true);
        return;
      }
      // Every quote/tick also goes to the live price list ("*|quotes")
      if (m.e === "quotes" || m.e === "t") {
        const all = this.subs.get(QUOTES_KEY);
        if (all) {
          for (const fn of all.listeners) {
            fn(m);
          }
        }
        if (m.e === "quotes") {
          return;
        }
      }
      const tf =
        m.e === "t" || m.e === "ticks" || m.e === "hist" ? "ticks" : m.tf;
      const sub = this.subs.get(`${m.s}|${tf}`);
      if (sub) {
        for (const fn of sub.listeners) {
          fn(m);
        }
      }
    };
    ws.onclose = () => {
      this.ws = null;
      this.status(false);
      if (this.subs.size > 0) {
        this.retry = setTimeout(() => {
          this.retry = null;
          this.connect();
        }, 2000);
      }
    };
    ws.onerror = () => ws.close();
  }

  send(msg: object) {
    if (this.ws?.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify(msg));
    }
  }

  subscribe(
    s: string,
    tf: string,
    fn: Listener,
    limit = 2000,
    msg: Record<string, unknown> = { op: "sub", s, tf, limit }
  ) {
    const key = `${s}|${tf}`;
    let sub = this.subs.get(key);
    if (!sub) {
      sub = { msg, listeners: new Set() };
      this.subs.set(key, sub);
    }
    sub.listeners.add(fn);
    if (this.idle) {
      clearTimeout(this.idle);
      this.idle = null;
    }
    // Every subscriber gets the history: ask again for the newcomer
    this.send(sub.msg);
    this.connect();
    return () => {
      const cur = this.subs.get(key);
      cur?.listeners.delete(fn);
      if (cur && cur.listeners.size === 0) {
        this.subs.delete(key);
        this.send({ op: "unsub", s, tf });
      }
      if (this.subs.size === 0) {
        // Close after a while without charts (tab switches keep it)
        this.idle = setTimeout(() => {
          if (this.retry) {
            clearTimeout(this.retry);
            this.retry = null;
          }
          this.ws?.close();
          this.ws = null;
        }, 30_000);
      }
    };
  }
}

const QUOTES_KEY = "*|quotes";

let socket: RelaySocket | null = null;
const relay = () => {
  socket ??= new RelaySocket();
  return socket;
};

/** Every quote and tick of the relay (live price list). */
export function subscribeRelayQuotes(fn: Listener) {
  return relay().subscribe("*", "quotes", fn, 0, { op: "quotes" });
}

/** New quote snapshot (yesterday's closes, symbols added meanwhile). */
export function refreshRelayQuotes() {
  relay().send({ op: "quotes" });
}

/** Ask the relay to stream these broker symbols (rows on screen). */
export function watchRelay(symbols: string[]) {
  if (symbols.length > 0) {
    relay().send({ op: "watch", s: symbols.slice(0, 100) });
  }
}

/* --------------------------------- Candles -------------------------------- */

export interface RelayCandles {
  /** Undefined while asking the relay; false: it doesn't stream this symbol */
  available: boolean | undefined;
  symbol: string | null;
  candles: OhlcCandle[] | null;
  digits?: number;
  online: boolean;
  loadOlder: () => void;
}

const sortRows = (rows: OhlcCandle[]) => rows.sort((a, b) => a.time - b.time);

/** Most second candles kept on a chart (each "older" page adds 1,500). */
const MAX_SECOND_CANDLES = 20_000;

/** Second candles of the tick database: [ms, open, high, low, close, ticks]. */
const histCandle = (r: number[]): OhlcCandle => ({
  time: r[0] ?? 0,
  open: r[1] ?? 0,
  high: r[2] ?? 0,
  low: r[3] ?? 0,
  close: r[4] ?? 0,
  volume: r[5] ?? 0,
  realVolume: 0,
  spread: 0,
});

/**
 * Second timeframes ("1s", "5s"…): the history comes from the tick
 * database (relay op "hist"), the live part from the relay's ticks.
 */
function secondsAggregator(
  tf: CustomTf,
  align: AlignOptions,
  history: OhlcCandle[],
  ticks: OhlcTick[]
): Aggregator {
  const agg = createAggregator(tf, align, "bid", { candles: history });
  const last = history.at(-1);
  const from = last ? last.time + tf.ms : Number.NEGATIVE_INFINITY;
  agg.addTicks(ticks.filter((t) => t.time >= from));
  return agg;
}

/** Source candles upserted by time. */
function upsert(rows: OhlcCandle[], add: OhlcCandle[]) {
  // Live tick: the forming candle (or the next one) — no full rebuild
  const only = add.length === 1 ? add[0] : undefined;
  const last = rows.at(-1);
  if (only && (!last || only.time > last.time)) {
    rows.push(only);
    return rows;
  }
  if (only && last && only.time === last.time) {
    rows[rows.length - 1] = only;
    return rows;
  }
  const map = new Map(rows.map((r) => [r.time, r]));
  for (const r of add) {
    map.set(r.time, r);
  }
  return sortRows([...map.values()]);
}

export function useRelayCandles(
  label: string,
  tfId: string,
  alignUtc = false,
  enabled = true
): RelayCandles {
  const list = useRelayList();
  const catalog = useBrokerCatalog();
  // Live symbols first, then any symbol of the broker (the relay asks the
  // EA to start sending it)
  const symbol = useMemo(() => {
    if (!(list && enabled)) {
      return null;
    }
    const live = list.symbols.map((s) => s.s);
    if (live.includes(label)) {
      return label;
    }
    if (catalog?.bySymbol.has(label)) {
      return label;
    }
    return (
      matchFeedSymbol(label, live) ??
      (catalog ? matchFeedSymbol(label, [...catalog.bySymbol.keys()]) : null)
    );
  }, [list, catalog, label, enabled]);
  const info = list?.symbols.find((s) => s.s === symbol);
  const catalogDigits = symbol
    ? catalog?.bySymbol.get(symbol)?.digits
    : undefined;
  const offsetSec = list?.offset ?? 0;
  const tf = useMemo(() => parseTimeframe(tfId), [tfId]);
  const src = tf ? sourceFor(tf) : null;
  const key = src ? (src.kind === "bars" ? src.tf : "ticks") : null;

  const [candles, setCandles] = useState<OhlcCandle[] | null>(null);
  const [online, setOnline] = useState(() => relay().online);
  const rows = useRef<OhlcCandle[]>([]);
  const more = useRef(true);
  const histBusy = useRef(false);
  const frame = useRef<number | null>(null);

  useEffect(() => relay().onStatus(() => setOnline(relay().online)), []);

  useEffect(() => {
    setCandles(null);
    rows.current = [];
    more.current = true;
    histBusy.current = false;
    if (!(symbol && tf && key)) {
      return;
    }
    const off = offsetSec * 1000;
    const align: AlignOptions = {
      offsetMs: alignUtc ? 0 : off,
      brokerOffsetMs: off,
    };
    let agg: Aggregator | null = null;
    const publish = () => {
      if (frame.current !== null) {
        return;
      }
      frame.current = requestAnimationFrame(() => {
        frame.current = null;
        if (agg) {
          setCandles([...agg.candles]);
        }
      });
    };
    const rebuild = () => {
      agg = createAggregator(tf, align, "bid", { candles: rows.current });
      publish();
    };
    const ticks: OhlcTick[] = [];
    // Second timeframes: candles from the tick database before the live ticks
    const secTf = tf.unit === "s" ? tf.n : null;
    let history: OhlcCandle[] = [];
    let waitHist: ReturnType<typeof setTimeout> | null = null;
    const rebuildSeconds = () => {
      agg = secondsAggregator(tf, align, history, ticks);
      publish();
    };
    // A symbol the EA was just asked for: its history takes a few seconds
    let retries = 0;
    let retry: ReturnType<typeof setTimeout> | null = null;
    const askAgain = () => {
      if (retries++ < 30) {
        retry = setTimeout(() => {
          relay().send({ op: "sub", s: symbol, tf: key, limit: 2000 });
        }, 2000);
      }
    };
    const unsub = relay().subscribe(symbol, key, (m: Msg) => {
      if (m.e === "bars") {
        rows.current = sortRows((m.bars as Row[]).map(rowCandle));
        // A few candles only = built from live ticks; the history is coming
        if (rows.current.length < 100) {
          askAgain();
        }
        rebuild();
      } else if (m.e === "k" && agg) {
        const c = rowCandle(m.k as Row);
        rows.current = upsert(rows.current, [c]);
        if (!agg.addCandles([c])) {
          rebuild();
        }
        publish();
      } else if (m.e === "older") {
        const older = (m.bars as Row[]).map(rowCandle);
        more.current = older.length > 0;
        if (older.length > 0) {
          rows.current = upsert(rows.current, older);
          rebuild();
        }
      } else if (m.e === "ticks") {
        if ((m.ticks as Row[]).length === 0) {
          askAgain();
        }
        ticks.length = 0;
        ticks.push(...(m.ticks as Row[]).map(rowTick));
        if (!secTf) {
          agg = createAggregator(tf, align, "bid", { ticks });
          publish();
        } else if (history.length > 0) {
          rebuildSeconds(); // reconnected: keep the database candles
        } else {
          agg = createAggregator(tf, align, "bid", { ticks });
          // Draw once the database history is here (the chart keeps the
          // zoom of its first data); without an answer, the ticks alone
          waitHist = setTimeout(publish, 4000);
          relay().send({
            op: "hist",
            s: symbol,
            sec: secTf,
            before: ticks[0]?.time ?? Date.now(),
            limit: 1500,
          });
        }
      } else if (m.e === "hist" && secTf && m.sec === secTf) {
        const got = (m.bars as number[][]).map(histCandle);
        histBusy.current = false;
        if (m.id === "older") {
          // Stop at MAX_SECOND_CANDLES (memory on phones)
          more.current =
            got.length > 0 && history.length + got.length < MAX_SECOND_CANDLES;
          history = sortRows([...got, ...history]);
        } else {
          history = got;
        }
        if (waitHist) {
          clearTimeout(waitHist);
          waitHist = null;
        }
        rows.current = history;
        rebuildSeconds();
      } else if (m.e === "t" && agg) {
        const t = rowTick([m.m, m.b, m.a, m.l, m.v, m.f]);
        if (secTf) {
          ticks.push(t);
          if (!agg.addTicks([t])) {
            rebuildSeconds();
          }
          if (waitHist) {
            return; // first draw waits for the history
          }
        } else if (!agg.addTicks([t])) {
          ticks.push(t);
          agg = createAggregator(tf, align, "bid", { ticks });
        }
        publish();
      }
    });
    return () => {
      unsub();
      if (waitHist) {
        clearTimeout(waitHist);
      }
      if (retry) {
        clearTimeout(retry);
      }
      if (frame.current !== null) {
        cancelAnimationFrame(frame.current);
        frame.current = null;
      }
    };
  }, [symbol, tf, key, alignUtc, offsetSec]);

  const loadOlder = useCallback(() => {
    const first = rows.current[0];
    if (!(symbol && key && first && more.current)) {
      return;
    }
    if (key === "ticks") {
      // Second timeframes: older candles from the tick database, one
      // request at a time
      if (tf?.unit === "s" && !histBusy.current) {
        histBusy.current = true;
        relay().send({
          op: "hist",
          s: symbol,
          sec: tf.n,
          before: first.time,
          limit: 1500,
          id: "older",
        });
      }
      return;
    }
    relay().send({
      op: "older",
      s: symbol,
      tf: key,
      before: first.time,
      limit: 2000,
    });
  }, [symbol, key, tf]);

  return {
    available:
      (list === undefined || catalog === undefined) && enabled
        ? undefined
        : !!symbol,
    symbol,
    candles,
    digits: info?.d ?? catalogDigits,
    online,
    loadOlder,
  };
}

/** Closes of a day of M15 candles, kept up to date (Explore cards). */
const SPARK_BARS = 96;
const DAY_MS = 86_400_000;

export function subscribeRelaySpark(
  symbol: string,
  fn: (closes: number[]) => void
) {
  let rows: OhlcCandle[] = [];
  // Today's candles (broker day, same as the "hoje" change); just after
  // midnight, the last few hours instead
  const emit = () => {
    const last = rows.at(-1);
    if (!last) {
      return fn([]);
    }
    const day = Math.floor(last.time / DAY_MS);
    const today = rows.filter((r) => Math.floor(r.time / DAY_MS) === day);
    const use = today.length >= 8 ? today : rows.slice(-32);
    fn(use.map((r) => r.close));
  };
  return relay().subscribe(
    symbol,
    "M15",
    (m: Msg) => {
      if (m.e === "bars") {
        rows = sortRows((m.bars as Row[]).map(rowCandle));
        emit();
      } else if (m.e === "k") {
        // The card draws the live price itself: redraw on a new candle only
        const before = rows.length;
        rows = upsert(rows, [rowCandle(m.k as Row)]);
        if (rows.length !== before) {
          emit();
        }
      }
    },
    SPARK_BARS
  );
}

/** Last ticks of a broker symbol, then each new one (live line chart). */
export function subscribeRelayTicks(
  symbol: string,
  fn: (ticks: { time: number; bid: number }[], reset: boolean) => void
) {
  return relay().subscribe(
    symbol,
    "ticks",
    (m: Msg) => {
      if (m.e === "ticks") {
        fn(
          (m.ticks as Row[])
            .map(rowTick)
            // Rows without a bid (0) would stretch the price scale to 0
            .filter((t) => t.bid > 0)
            .map((t) => ({ time: t.time, bid: t.bid })),
          true
        );
      } else if (m.e === "t") {
        const bid = Number(m.b) || 0;
        if (bid > 0) {
          fn([{ time: Number(m.m) || Date.now(), bid }], false);
        }
      }
    },
    500
  );
}
