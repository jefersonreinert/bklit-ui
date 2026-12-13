// tick-store: records every MT5 tick into ClickHouse on VPS Brasil.
// - live: listens to the local relay (op "quotes" = every tick, UTC ms)
// - history: loads the CasaBrasaTickHistory EA month files (broker time
//   GMT+2/+3 following New York DST -> UTC), keeping only ticks from
//   before the first live tick of the symbol
// Writes through the SSH tunnel 127.0.0.1:18123 (tick-tunnel.service).
import { closeSync, existsSync, fstatSync, openSync, readFileSync, readdirSync, readSync, statSync, unlinkSync } from "node:fs";
import { createServer } from "node:http";
import { gzipSync } from "node:zlib";
import WebSocket from "ws";

const CH = "http://127.0.0.1:18123/";
const AUTH = "Basic " + Buffer.from(`default:${readFileSync("/root/.secrets/clickhouse-brasil", "utf8").trim()}`).toString("base64");
const RELAY = "ws://127.0.0.1:8790/ws";
const HIST = "/root/.mt5b/drive_c/users/root/AppData/Roaming/MetaQuotes/Terminal/Common/Files/CasaBrasa/ticks";
const MAX_BUFFER = 3_000_000;
const log = (...a) => console.log(new Date().toISOString(), ...a);

async function ch(query, body, extra = {}) {
  const params = new URLSearchParams({ query, ...extra });
  const res = await fetch(`${CH}?${params}`, {
    method: "POST",
    headers: { Authorization: AUTH, ...(body ? { "Content-Encoding": "gzip" } : {}) },
    body: body ? gzipSync(body) : undefined,
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`ClickHouse ${res.status}: ${text.slice(0, 300)}`);
  return text;
}

/* ------------------------------- live -------------------------------- */
let rows = [];
let flushing = false;

function connect() {
  const ws = new WebSocket(RELAY);
  ws.on("open", () => {
    log("relay conectado");
    ws.send(JSON.stringify({ op: "quotes" }));
  });
  ws.on("message", (raw) => {
    const s = String(raw);
    if (!s.startsWith('{"e":"t"')) return;
    const t = JSON.parse(s);
    // A tick from the future = broker clock read with a wrong offset
    if (!(t.m <= Date.now() + 5000)) return;
    if (rows.length < MAX_BUFFER) {
      rows.push(`${t.s}\t${(t.m / 1000).toFixed(3)}\t${t.b}\t${t.a}\t${t.l || 0}\t${t.v || 0}\tlive`);
    }
  });
  ws.on("close", () => setTimeout(connect, 3000));
  ws.on("error", () => ws.close());
}

async function flush() {
  if (flushing || rows.length === 0) return;
  flushing = true;
  const batch = rows;
  rows = [];
  try {
    await ch("INSERT INTO market.ticks (symbol, time, bid, ask, last, volume, src) FORMAT TabSeparated", `${batch.join("\n")}\n`);
  } catch (e) {
    log("falha ao gravar ao vivo, tento de novo:", e.message);
    rows = batch.concat(rows).slice(0, MAX_BUFFER);
  } finally {
    flushing = false;
  }
}

/* ------------------------------ history ------------------------------ */
// IC Markets server time = New York time + 7 h (GMT+2 winter, GMT+3 summer)
const nyFmt = new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", timeZoneName: "shortOffset" });
const offCache = new Map();
function brokerOffsetMs(brokerMs) {
  const hour = Math.floor(brokerMs / 3_600_000);
  let off = offCache.get(hour);
  if (off === undefined) {
    const utcGuess = new Date(hour * 3_600_000 - 2 * 3_600_000);
    const name = nyFmt.formatToParts(utcGuess).find((p) => p.type === "timeZoneName")?.value ?? "GMT-5";
    off = name === "GMT-4" ? 3 * 3_600_000 : 2 * 3_600_000;
    offCache.set(hour, off);
  }
  return off;
}

async function bounds(sym) {
  const r = await ch(
    "SELECT toUnixTimestamp64Milli(minIf(time, src = 'live')) FROM market.ticks WHERE symbol = {s:String} FORMAT TabSeparated",
    null,
    { param_s: sym }
  );
  const live = Number(r.trim());
  return { liveMin: live > 0 ? live : Infinity };
}

// A month already sent (even partly) is refused by ClickHouse through the
// per-chunk deduplication token, so a retry never doubles ticks.
// Month files can be huge (BTCUSD: 1.3 GB, 55 M ticks): read them in
// pieces so memory stays small
const PIECE = 200_000 * 24;
async function loadMonth(sym, month, file) {
  const fd = openSync(file, "r");
  const total = { read: 0, stored: 0 };
  try {
    const size = fstatSync(fd).size;
    const buf = Buffer.allocUnsafe(PIECE);
    for (let pos = 0, part = 0; pos < size; pos += PIECE, part++) {
      const n = readSync(fd, buf, 0, Math.min(PIECE, size - pos), pos);
      const r = await loadTicks(sym, month, buf.subarray(0, n - (n % 24)), part);
      total.read += r.read;
      total.stored += r.stored;
    }
  } finally {
    closeSync(fd);
  }
  return total;
}

// Last history tick already stored between two times (UTC ms)
async function histMaxBetween(sym, from, to) {
  const r = await ch(
    "SELECT toUnixTimestamp64Milli(max(time)) FROM market.ticks WHERE symbol = {s:String} AND src = 'hist' AND time >= fromUnixTimestamp64Milli({a:Int64}) AND time <= fromUnixTimestamp64Milli({b:Int64}) FORMAT TabSeparated",
    null,
    { param_s: sym, param_a: String(from), param_b: String(to) }
  );
  const v = Number(r.trim());
  return v > 0 ? v : Number.NEGATIVE_INFINITY;
}

// Raw EA records (time_msc broker, bid, ask: 24 bytes each) → ticks table.
// Only ticks after the history already stored in the same time span (the
// EA's daily update re-sends recent ticks; a retried chunk resumes) and
// before the symbol's first live tick.
async function loadTicks(sym, month, buf, part) {
  const n = Math.floor(buf.length / 24);
  const { liveMin } = await bounds(sym);
  const first = n > 0 ? Number(buf.readBigInt64LE(0)) : 0;
  const last = n > 0 ? Number(buf.readBigInt64LE((n - 1) * 24)) : 0;
  const firstUtc = first - brokerOffsetMs(first);
  const lastUtc = last - brokerOffsetMs(last);
  const histMax = n > 0 ? await histMaxBetween(sym, firstUtc, lastUtc) : Number.NEGATIVE_INFINITY;
  const out = Buffer.allocUnsafe(n * 24);
  let k = 0;
  for (let i = 0; i < n; i++) {
    const o = i * 24;
    const broker = Number(buf.readBigInt64LE(o));
    const utc = broker - brokerOffsetMs(broker);
    if (utc >= liveMin || utc <= histMax) continue;
    out.writeBigInt64LE(BigInt(utc), k);
    buf.copy(out, k + 8, o + 8, o + 24);
    k += 24;
  }
  const CHUNK = 200_000 * 24; // small blocks: the bar views aggregate each one
  for (let p = 0; p < k; p += CHUNK) {
    await ch(
      "INSERT INTO market.ticks (symbol, time, bid, ask, src) SELECT {s:String}, time, toDecimal64(toString(round(bid, 7)), 8), toDecimal64(toString(round(ask, 7)), 8), 'hist' FROM input('time DateTime64(3), bid Float64, ask Float64') FORMAT RowBinary",
      out.subarray(p, Math.min(k, p + CHUNK)),
      { param_s: sym, insert_deduplication_token: `${sym}|${month}|${part}|${p}|${k}` }
    );
  }
  return { read: n, stored: k / 24 };
}

let scanning = false;
async function scanHistory() {
  if (scanning || !existsSync(HIST)) return;
  scanning = true;
  try {
    for (const sym of readdirSync(HIST)) {
      const dir = `${HIST}/${sym}`;
      if (!statSync(dir).isDirectory()) continue;
      // newest month first, as the EA writes them
      const months = readdirSync(dir).filter((f) => f.endsWith(".bin")).sort().reverse();
      for (const f of months) {
        const m = f.slice(0, -4);
        if (!existsSync(`${dir}/${m}.done`)) continue;
        const r = await loadMonth(sym, m, `${dir}/${f}`);
        unlinkSync(`${dir}/${f}`);
        log(`historico ${sym} ${m}: ${r.stored}/${r.read} ticks gravados`);
      }
    }
  } catch (e) {
    log("falha no historico, tento de novo:", e.message);
  } finally {
    scanning = false;
  }
}

/* ------------------------- bars API (local only) ------------------------ */
// GET /bars?s=EURUSD&sec=1&before=<ms>&limit=1500 → [[ms, o, h, l, c, ticks], …]
// (oldest first). Second candles for the app chart, built from the ticks;
// the window widens over weekends/gaps until `limit` candles are found.
const WINDOWS_H = [6, 72, 240, 720];
async function bars(sym, sec, before, limit) {
  let out = [];
  for (const h of WINDOWS_H) {
    const r = await ch(
      `SELECT toUnixTimestamp64Milli(toDateTime64(toStartOfInterval(time, toIntervalSecond({sec:UInt32})), 3)) AS t,
              argMin(bid, time), max(bid), min(bid), argMax(bid, time), count()
       FROM market.ticks
       WHERE symbol = {s:String} AND time < fromUnixTimestamp64Milli({b:Int64}) AND time >= fromUnixTimestamp64Milli({b:Int64}) - toIntervalHour({h:UInt32})
       GROUP BY t ORDER BY t DESC LIMIT {n:UInt32} FORMAT JSONCompact`,
      null,
      { param_s: sym, param_sec: String(sec), param_b: String(before), param_h: String(h), param_n: String(limit) }
    );
    out = JSON.parse(r).data.map((row) => row.map(Number));
    if (out.length >= limit) break;
  }
  return out.reverse();
}

const SYMBOL = /^[A-Za-z0-9._#&+-]{1,40}$/;
const MONTH = /^\d{4}-\d{2}$/;
createServer(async (req, res) => {
  const url = new URL(req.url ?? "/", "http://tick-store");
  if (url.pathname === "/ingest" && req.method === "POST") {
    // The CasaBrasaTickHistory EA posts its month chunks here (WebRequest)
    const s = url.searchParams.get("s") ?? "";
    const m = url.searchParams.get("m") ?? "";
    const part = Number(url.searchParams.get("part") ?? 0);
    const chunks = [];
    for await (const c of req) chunks.push(c);
    const body = Buffer.concat(chunks);
    if (!(SYMBOL.test(s) && MONTH.test(m) && Number.isInteger(part) && body.length % 24 === 0)) {
      res.writeHead(400).end("bad request");
      return;
    }
    try {
      const r = await loadTicks(s, m, body, part);
      log(`direto ${s} ${m} parte ${part}: ${r.stored}/${r.read} ticks gravados`);
      res.writeHead(200).end(`ok ${r.stored}`);
    } catch (e) {
      log("falha no envio direto:", e.message);
      res.writeHead(502).end("erro");
    }
    return;
  }
  if (url.pathname !== "/bars") {
    res.writeHead(404).end();
    return;
  }
  const s = url.searchParams.get("s") ?? "";
  const sec = Number(url.searchParams.get("sec"));
  const before = Number(url.searchParams.get("before") ?? Date.now());
  const limit = Math.min(5000, Number(url.searchParams.get("limit") ?? 1500));
  if (!(SYMBOL.test(s) && Number.isInteger(sec) && sec >= 1 && sec <= 3600 && Number.isFinite(before) && limit > 0)) {
    res.writeHead(400).end("bad request");
    return;
  }
  try {
    const data = await bars(s, sec, Math.floor(before), Math.floor(limit));
    res.writeHead(200, { "Content-Type": "application/json" }).end(JSON.stringify(data));
  } catch (e) {
    log("falha em /bars:", e.message);
    res.writeHead(502).end("[]");
  }
}).listen(8795, "127.0.0.1");

connect();
setInterval(flush, 2000);
setInterval(scanHistory, 10_000);
log("tick-store iniciado");
