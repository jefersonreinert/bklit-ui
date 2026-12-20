// MT5 relay: the CasaBrasaFastFeed EA (same VPS) streams every tick over a
// local TCP socket; browsers get them over WebSocket with no database in the
// way, so the app shows the MT5 price as soon as the network allows.
//
//   EA ──TCP 127.0.0.1:8787──► relay (memory) ──WS :8790 (via Cloudflare Tunnel)──► app
//
// EA lines (broker times, converted here with the offset):
//   O|offset_sec                         clock offset (broker − UTC), heartbeat
//   I|sym|digits|bid/last|desc|path      symbol info
//   T|sym|time_msc|bid|ask|last|vol|flags  tick
//   B|sym|TF|time|o|h|l|c|tickvol|realvol|spread  candle (upsert)
// Browser messages: see README.md.

import { mkdirSync, readdirSync, readFileSync, writeFile, writeFileSync } from "node:fs";
import { createServer as createHttp } from "node:http";
import { createServer as createTcp } from "node:net";
import { WebSocketServer } from "ws";

const INGEST_PORT = Number(process.env.RELAY_INGEST_PORT ?? 8787);
const PORT = Number(process.env.RELAY_PORT ?? 8790);
const KEEP_BARS = Number(process.env.RELAY_KEEP_BARS ?? 5000);
const KEEP_TICKS = Number(process.env.RELAY_KEEP_TICKS ?? 20_000);

export const TF_SEC = {
  M1: 60, M2: 120, M3: 180, M4: 240, M5: 300, M6: 360, M10: 600, M12: 720,
  M15: 900, M20: 1200, M30: 1800, H1: 3600, H2: 7200, H3: 10_800,
  H4: 14_400, H6: 21_600, H8: 28_800, H12: 43_200, D1: 86_400,
  W1: 604_800, MN1: 2_592_000,
};
const TFS = Object.keys(TF_SEC);
const DAY = 86_400_000;
const TICK_FLAG_BID = 2;
const TICK_FLAG_LAST = 8;

/** Start (UTC ms) of the MT5 candle of `tf` containing `t` (broker clock). */
export function barStart(t, tf, offsetMs) {
  const local = t + offsetMs;
  if (tf === "MN1") {
    const d = new Date(local);
    return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1) - offsetMs;
  }
  if (tf === "W1") {
    // MT5 weeks start on Sunday (epoch day 3)
    const day = Math.floor(local / DAY);
    return (Math.floor((day - 3) / 7) * 7 + 3) * DAY - offsetMs;
  }
  const ms = TF_SEC[tf] * 1000;
  return Math.floor(local / ms) * ms - offsetMs;
}

// Broker clock offset (EA "O|" line). Kept on disk: after a relay restart
// the tick EA may send ticks before the candle EA tells the offset, and a
// tick read with offset 0 would be stamped hours off.
const OFFSET_FILE = new URL("./catalog/offset.json", import.meta.url);
let offsetMs = 0;
let offsetKnown = false;
let lastSavedOffset = Number.NaN;
try {
  offsetMs = JSON.parse(readFileSync(OFFSET_FILE, "utf8")).offsetMs;
  offsetKnown = Number.isFinite(offsetMs);
} catch {
  offsetMs = 0;
}
let eaSeenAt = 0;
/** sym → { info, quote, bars: {TF: Row[]}, ticks: Row[] } */
const symbols = new Map();

function entry(sym) {
  let e = symbols.get(sym);
  if (!e) {
    e = { info: { symbol: sym, digits: 5, chart: "bid" }, quote: null, bars: {}, ticks: [] };
    symbols.set(sym, e);
  }
  return e;
}

/** Upserts a candle (rows sorted by time, newest last). */
function upsertBar(rows, bar) {
  const last = rows.at(-1);
  if (!last || bar[0] > last[0]) {
    rows.push(bar);
    if (rows.length > KEEP_BARS) rows.splice(0, rows.length - KEEP_BARS);
    return;
  }
  if (bar[0] === last[0]) {
    rows[rows.length - 1] = bar;
    return;
  }
  let lo = 0;
  let hi = rows.length - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (rows[mid][0] === bar[0]) {
      rows[mid] = bar;
      return;
    }
    if (rows[mid][0] < bar[0]) lo = mid + 1;
    else hi = mid - 1;
  }
  rows.splice(lo, 0, bar);
}

/** A tick moves the forming candle of every timeframe (MT5 rule). */
function applyTick(e, tick) {
  const price = e.info.chart === "last" ? tick[3] : tick[1];
  const flag = e.info.chart === "last" ? TICK_FLAG_LAST : TICK_FLAG_BID;
  const counts = tick[5] ? (Math.floor(tick[5] / flag) % 2 === 1) : price > 0;
  if (!counts || !(price > 0)) return [];
  const changed = [];
  for (const tf of TFS) {
    const rows = e.bars[tf];
    if (!rows || rows.length === 0) continue; // waits for the EA snapshot
    const start = barStart(tick[0], tf, offsetMs);
    const last = rows[rows.length - 1];
    if (last[0] === start) {
      last[2] = Math.max(last[2], price);
      last[3] = Math.min(last[3], price);
      last[4] = price;
      last[5] += 1;
      last[6] += tick[4];
    } else if (start > last[0]) {
      rows.push([start, price, price, price, price, 1, tick[4], 0]);
      if (rows.length > KEEP_BARS) rows.shift();
    } else {
      continue;
    }
    changed.push(tf);
  }
  return changed;
}

/* ------------------------------ browsers -------------------------------- */

/** ws → { quotes: bool, series: Set<"SYM|TF">, ticks: Set<sym> } */
const clients = new Map();

const send = (ws, msg) => {
  if (ws.readyState === 1) ws.send(typeof msg === "string" ? msg : JSON.stringify(msg));
};

function quoteMsg(sym, e) {
  const q = e.quote;
  return q ? { e: "q", s: sym, m: q[0], b: q[1], a: q[2], l: q[3], d: e.info.digits } : null;
}

function onTick(sym, e, tick, changed) {
  const tickMsg = JSON.stringify({ e: "t", s: sym, m: tick[0], b: tick[1], a: tick[2], l: tick[3], v: tick[4], f: tick[5] });
  for (const [ws, sub] of clients) {
    if (sub.quotes || sub.ticks.has(sym)) send(ws, tickMsg);
    for (const tf of changed) {
      if (sub.series.has(`${sym}|${tf}`)) {
        send(ws, { e: "k", s: sym, tf, k: e.bars[tf].at(-1) });
      }
    }
  }
}

function onBar(sym, tf, bar) {
  for (const [ws, sub] of clients) {
    if (sub.series.has(`${sym}|${tf}`)) send(ws, { e: "k", s: sym, tf, k: bar });
  }
}

function snapshotQuotes() {
  const list = [];
  for (const [sym, e] of symbols) {
    const q = quoteMsg(sym, e);
    if (q) {
      const d1 = e.bars.D1;
      const prev = d1 && d1.length > 1 ? d1[d1.length - 2][4] : null;
      list.push({ ...q, p: prev, n: e.info.desc ?? "", path: e.info.path ?? "" });
    }
  }
  return { e: "quotes", offset: offsetMs / 1000, quotes: list };
}

function handleClient(ws, raw) {
  let msg;
  try {
    msg = JSON.parse(String(raw));
  } catch {
    return;
  }
  const sub = clients.get(ws);
  if (!sub) return;
  if (msg.op === "quotes") {
    sub.quotes = true;
    send(ws, snapshotQuotes());
  } else if (msg.op === "sub" && typeof msg.s === "string") {
    if (!symbols.has(msg.s)) watch(msg.s);
    const e = symbols.get(msg.s);
    // A chart opened this series: ask the EA for its history if we lack it
    if (TF_SEC[msg.tf] && (e?.bars[msg.tf]?.length ?? 0) < 300) askHistory(msg.s, msg.tf);
    // The candle EA confirms each minute only the series charts show
    else if (TF_SEC[msg.tf]) eaSock?.write(`A|${msg.s}|${msg.tf}\n`);
    if (msg.tf === "ticks") {
      sub.ticks.add(msg.s);
      send(ws, { e: "ticks", s: msg.s, ticks: e ? e.ticks.slice(-(msg.limit ?? KEEP_TICKS)) : [] });
    } else if (TF_SEC[msg.tf]) {
      sub.series.add(`${msg.s}|${msg.tf}`);
      const rows = e?.bars[msg.tf] ?? [];
      send(ws, { e: "bars", s: msg.s, tf: msg.tf, bars: rows.slice(-(msg.limit ?? 2000)) });
    }
  } else if (msg.op === "unsub" && typeof msg.s === "string") {
    sub.ticks.delete(msg.s);
    sub.series.delete(`${msg.s}|${msg.tf}`);
  } else if (msg.op === "older" && TF_SEC[msg.tf]) {
    const rows = symbols.get(msg.s)?.bars[msg.tf] ?? [];
    const before = rows.filter((r) => r[0] < msg.before).slice(-(msg.limit ?? 2000));
    send(ws, { e: "older", s: msg.s, tf: msg.tf, bars: before });
  } else if (msg.op === "watch" && Array.isArray(msg.s)) {
    // Rows on screen in the app: make them live (the EA starts sending them)
    for (const sym of msg.s.slice(0, 100)) {
      if (typeof sym === "string") watch(sym);
    }
  } else if (msg.op === "hist" && typeof msg.s === "string") {
    // Second candles from the tick database (tick-store, local only)
    const q = new URLSearchParams({
      s: msg.s,
      sec: String(msg.sec ?? 1),
      before: String(msg.before ?? Date.now()),
      limit: String(msg.limit ?? 1500),
    });
    fetch(`http://127.0.0.1:8795/bars?${q}`)
      .then((r) => (r.ok ? r.json() : []))
      .catch(() => [])
      .then((bars) => send(ws, { e: "hist", s: msg.s, sec: msg.sec, id: msg.id, bars }));
  } else if (msg.op === "ping") {
    send(ws, { e: "pong", t: msg.t, now: Date.now() });
  }
}

/* --------------------------------- EA ----------------------------------- */

/* ------------------------- Symbol catalog (scan EA) ----------------------- */
// CasaBrasaSymbolScan sends every broker symbol with what identifies the
// real asset (basis, ISIN, country, sector...): S|<json> ... SE|n|server|co.
const CATALOG_DIR = new URL("./catalog/", import.meta.url);
mkdirSync(CATALOG_DIR, { recursive: true });
/** server → { company, time, symbols: Map<sym, info> } */
const catalogs = new Map();
let pending = new Map();

function loadCatalogs() {
  for (const f of readdirSync(CATALOG_DIR)) {
    if (!f.endsWith(".json") || f.startsWith("watched") || f.startsWith("unwatch")) continue;
    try {
      const c = JSON.parse(readFileSync(new URL(f, CATALOG_DIR), "utf8"));
      catalogs.set(c.server, { ...c, symbols: new Map(c.symbols.map((x) => [x.s, x])) });
    } catch (e) {
      console.log(`catalog ${f} ignored: ${e.message}`);
    }
  }
}
loadCatalogs();

/* ---------------- Symbols the app asked for (EA streams them too) ---------- */
const WATCHED_FILE = new URL("watched.json", CATALOG_DIR);
const MAX_WATCHED = 380;
let watched = [];
try {
  watched = JSON.parse(readFileSync(WATCHED_FILE, "utf8"));
} catch {
  watched = [];
}
let eaSock = null;

const inCatalog = (sym) => [...catalogs.values()].some((c) => c.symbols.has(sym));

const asked = new Map();
/** "H|SYM|TF" to the candle EA (once every 20 s per series). */
function askHistory(sym, tf) {
  const key = `${sym}|${tf}`;
  const at = asked.get(key) ?? 0;
  if (Date.now() - at < 20_000 || !eaSock) return;
  asked.set(key, Date.now());
  eaSock.write(`H|${sym}|${tf}\n`);
}

/*
 * "unwatch.json": symbols kept OUT of Market Watch (too many symbols made
 * the collector terminal fall minutes behind). Sent as "U|SYM" every time
 * the candle EA connects (the terminal may not save its Market Watch on a
 * forced stop); a symbol the app asks for again leaves the list.
 */
const UNWATCH_FILE = new URL("unwatch.json", CATALOG_DIR);
let unwatched = new Set();
try {
  unwatched = new Set(JSON.parse(readFileSync(UNWATCH_FILE, "utf8")));
} catch {
  unwatched = new Set();
}
function dropUnwatched(sock) {
  if (unwatched.size === 0) return;
  watched = watched.filter((s) => !unwatched.has(s));
  writeFileSync(WATCHED_FILE, JSON.stringify(watched));
  for (const sym of unwatched) sock.write(`U|${sym}\n`);
  console.log(`unwatch: ${unwatched.size} symbols out of Market Watch`);
}

function watch(sym) {
  if (unwatched.delete(sym)) writeFileSync(UNWATCH_FILE, JSON.stringify([...unwatched]));
  if (symbols.has(sym) || !inCatalog(sym)) return;
  if (!watched.includes(sym)) {
    watched.push(sym);
    if (watched.length > MAX_WATCHED) watched = watched.slice(-MAX_WATCHED);
    writeFileSync(WATCHED_FILE, JSON.stringify(watched));
  }
  eaSock?.write(`W|${sym}\n`);
}

function catalogLine(line) {
  if (line.startsWith("S|")) {
    try {
      const info = JSON.parse(line.slice(2));
      if (info?.s) pending.set(info.s, info);
    } catch {
      // broken line: skipped, the next scan sends it again
    }
    return true;
  }
  if (line.startsWith("SE|")) {
    const [, count, server = "unknown", company = ""] = line.split("|");
    const cat = { server, company, time: Date.now(), count: Number(count), symbols: pending };
    catalogs.set(server, cat);
    pending = new Map();
    const file = new URL(`${server.replace(/[^\w.-]/g, "_")}.json`, CATALOG_DIR);
    writeFileSync(file, JSON.stringify({ ...cat, symbols: [...cat.symbols.values()] }));
    console.log(`catalog ${server}: ${cat.symbols.size}/${count} symbols saved`);
    return true;
  }
  return false;
}

function handleLine(line) {
  if (catalogLine(line)) return;
  if (line.startsWith("X|")) {
    console.log(`EA could not add ${line.slice(2)}`);
    return;
  }
  const f = line.split("|");
  const kind = f[0];
  if (kind === "T" && f.length >= 8) {
    if (!offsetKnown) return; // broker offset unknown yet: the time would be wrong
    const e = entry(f[1]);
    const tick = [Number(f[2]) - offsetMs, Number(f[3]), Number(f[4]), Number(f[5]), Number(f[6]), Number(f[7])];
    e.quote = tick;
    e.ticks.push(tick);
    if (e.ticks.length > KEEP_TICKS * 1.2) e.ticks.splice(0, e.ticks.length - KEEP_TICKS);
    onTick(f[1], e, tick, applyTick(e, tick));
  } else if (kind === "B" && f.length >= 11 && TF_SEC[f[2]]) {
    const e = entry(f[1]);
    const rows = (e.bars[f[2]] ??= []);
    const bar = [Number(f[3]) * 1000 - offsetMs, ...f.slice(4, 11).map(Number)];
    upsertBar(rows, bar);
    // Only the forming candle goes out live (a history burst is not 2,000 updates)
    const recent = Date.now() - bar[0] < (TF_SEC[f[2]] * 2 + 120) * 1000;
    if (bar[0] === rows.at(-1)[0] && recent) onBar(f[1], f[2], bar);
  } else if (kind === "I" && f.length >= 4) {
    const e = entry(f[1]);
    e.info = { symbol: f[1], digits: Number(f[2]), chart: f[3] === "last" ? "last" : "bid", desc: f[4] ?? "", path: f[5] ?? "" };
  } else if (kind === "O") {
    offsetMs = Number(f[1]) * 1000;
    if (!offsetKnown || offsetMs !== lastSavedOffset) {
      lastSavedOffset = offsetMs;
      writeFile(OFFSET_FILE, JSON.stringify({ offsetMs }), () => {});
    }
    offsetKnown = true;
    eaSeenAt = Date.now();
  }
}

createTcp((sock) => {
  sock.setNoDelay(true);
  let buf = "";
  console.log(`EA conectado (${sock.remoteAddress})`);
  // Requests go to the candle EA, not to the ticks-only one ("R|ticks")
  sock.isTicks = false;
  // Only the candle EA takes requests: the scan EA connects right after
  // it, sends the catalog and leaves (it used to take over eaSock, so every
  // W|/H| went to a dead socket). Set up once its first line shows it.
  const setupCandles = () => {
    if (sock.destroyed) return;
    eaSock = sock;
    console.log("EA de velas pronto para pedidos");
    // The EA forgets on restart what the app asked for: ask again
    for (const sym of watched) sock.write(`W|${sym}\n`);
    // One-shot "unwatch.json": take these out of Market Watch (and the list)
    dropUnwatched(sock);
  };
  sock.on("data", (chunk) => {
    eaSeenAt = Date.now();
    buf += chunk.toString("utf8");
    let nl = buf.indexOf("\n");
    while (nl >= 0) {
      const line = buf.slice(0, nl).trim();
      buf = buf.slice(nl + 1);
      // First line tells the EA: "R|ticks" (TickFeed), "S|"/"SE|" (scan),
      // anything else (O|, I|…) the candle EA
      if (line && !sock.kind) {
        if (line === "R|ticks") sock.kind = "ticks";
        else if (line.startsWith("S|") || line.startsWith("SE|")) sock.kind = "scan";
        else {
          sock.kind = "candles";
          setTimeout(setupCandles, 500);
        }
      }
      if (line === "R|ticks") sock.isTicks = true;
      else if (line) handleLine(line);
      nl = buf.indexOf("\n");
    }
  });
  sock.on("error", () => undefined);
  sock.on("close", () => {
    if (eaSock === sock) eaSock = null;
    console.log("EA desconectado");
  });
}).listen(INGEST_PORT, "127.0.0.1", () => console.log(`ingest EA em 127.0.0.1:${INGEST_PORT}`));

const http = createHttp((req, res) => {
  const url = new URL(req.url ?? "/", "http://relay");
  res.setHeader("access-control-allow-origin", "*");
  res.setHeader("content-type", "application/json");
  if (url.pathname === "/health") {
    res.end(JSON.stringify({ ok: true, symbols: symbols.size, clients: clients.size, eaSeenMsAgo: Date.now() - eaSeenAt, offsetSec: offsetMs / 1000 }));
  } else if (url.pathname === "/symbols") {
    res.end(JSON.stringify(snapshotQuotes()));
  } else if (url.pathname === "/catalog" && url.searchParams.has("compact")) {
    // [symbol, description, path, isin, exchange, sector, base cur, quote cur, digits, country]
    const out = [...catalogs.values()].map((c) => ({
      server: c.server,
      company: c.company,
      time: c.time,
      fields: ["s", "desc", "path", "isin", "exchange", "sector", "b_cur", "q_cur", "dig", "country"],
      rows: [...c.symbols.values()].map((x) => [x.s, x.desc ?? "", x.path ?? "", x.isin ?? "", x.exchange ?? "", x.sector ?? "", x.b_cur ?? "", x.q_cur ?? "", x.dig ?? 2, x.country ?? ""]),
    }));
    res.setHeader("cache-control", "public, max-age=300");
    res.end(JSON.stringify(out));
  } else if (url.pathname === "/catalog/info") {
    // Every field the scan EA sends for one symbol (spread, swaps, margins, sessions…)
    const sym = url.searchParams.get("s") ?? "";
    let info = null;
    for (const c of catalogs.values()) {
      const x = c.symbols.get(sym);
      if (x) {
        info = { server: c.server, company: c.company, time: c.time, ...x };
        break;
      }
    }
    res.setHeader("cache-control", "public, max-age=300");
    res.statusCode = info ? 200 : 404;
    res.end(JSON.stringify(info ?? { ok: false }));
  } else if (url.pathname === "/catalog") {
    const server = url.searchParams.get("server");
    const list = [...catalogs.values()].filter((c) => !server || c.server === server);
    res.end(JSON.stringify(list.map((c) => ({ server: c.server, company: c.company, time: c.time, symbols: [...c.symbols.values()] }))));
  } else {
    res.statusCode = 404;
    res.end('{"ok":false}');
  }
});
const wss = new WebSocketServer({ server: http, path: "/ws", perMessageDeflate: false });
wss.on("connection", (ws) => {
  clients.set(ws, { quotes: false, series: new Set(), ticks: new Set() });
  ws.on("message", (raw) => handleClient(ws, raw));
  ws.on("close", () => clients.delete(ws));
  ws.on("error", () => undefined);
  send(ws, { e: "hello", offset: offsetMs / 1000, eaSeenMsAgo: Date.now() - eaSeenAt });
});
http.listen(PORT, "127.0.0.1", () => console.log(`WebSocket em 127.0.0.1:${PORT}/ws`));
