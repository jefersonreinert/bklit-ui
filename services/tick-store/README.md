# tick-store

Every MetaTrader tick, stored for backtests, in ClickHouse on the VPS Brasil.

- **ClickHouse** (VPS Brasil, `127.0.0.1:8123` only, password in
  `/root/.secrets/clickhouse`): `schema.sql`, `clickhouse-config.xml`
  (`/etc/clickhouse-server/config.d/casabrasa.xml`, low memory).
- **tick-tunnel.service** (Contabo): SSH tunnel `127.0.0.1:18123` → Brasil `8123`.
- **tick-store.service** (Contabo, `/opt/tick-store`): `ingest.mjs`
  - live: every tick of the mt5-relay (`op: "quotes"`), already UTC;
  - history: month files of the `CasaBrasaTickHistory` EA (collector MT5,
    queue in `Common\Files\CasaBrasa\ticks\queue.txt`), broker time
    (GMT+2/+3 following New York DST) converted to UTC, only before the
    symbol's first live tick; per-chunk deduplication token.

Local HTTP (127.0.0.1:8795): `POST /ingest?s=&m=&part=` (EA 2.10 posts
its month chunks straight here; files only as fallback) and
`GET /bars?s=&sec=&before=&limit=` (second candles; the relay forwards
the app's `op: "hist"` requests, so 1 s / 5 s / 15 s… charts have history).
Cold tier: parts older than 30 days move to Cloudflare R2 (bucket
`casa-brasa-ticks`, ClickHouse disk `r2` + 3 GiB cache, policy `tiered`).

Tables (`market` database): `ticks` (UTC, src hist/live; prices
Decimal64(8) with Delta+ZSTD, ~2.8 bytes per tick), `bars_agg` + `bars`
view (OHLC 15 s / 1 min kept up to date from the ticks, with tick count
and spread), `bars_from_ticks(s, sec, from, to)` (any timeframe, e.g. 1 s,
built from the ticks on demand — storing 1 s bars took twice the ticks), `symbols` (broker catalogue + app identity: ticker, kind, group,
Yahoo symbol, logo key). Times are UTC; read them in any zone with
`toTimeZone(time, 'America/New_York')`.

## Automation (all symbols, for the backtest platform)

- **History + daily updates** — `CasaBrasaTickHistory` 2.30 on two charts of the
  collector MT5 (`InpWorker` 0/1 of `InpWorkers` 2) walks the 7,708-symbol
  queue; a finished symbol gets its new ticks every `InpUpdateHours` (24 h,
  `ticks\<SYM>\LAST`). The server skips ticks it already has
  (`histMaxBetween`), so updates and retries never double. `PAUSE` file =
  wait (disk guard).
- **Parquet archive in R2** — `bin/ticks-archive` (VPS Brasil, hourly
  `ticks-archive.timer`) writes `parquet/ticks/symbol=<SYM>/month=<YYYY-MM>.parquet`,
  `parquet/bars_1m/...` and `parquet/symbols.parquet` to the bucket
  `casa-brasa-ticks` (ClickHouse named collection `r2_archive`), rewriting a
  symbol-month when its tick count changed (`market.archive`). Any tool reads
  them straight from R2 (DuckDB, pandas/pyarrow, ClickHouse `s3()`).
- **Collector disk** — `bin/mt5b-tick-cache-clean` (Contabo,
  `mt5b-tick-cache-clean.timer`, 10 min) deletes the MT5 tick cache (`.tkc`)
  of finished symbols except the current month and writes/removes `PAUSE`
  below 3 GB / above 5 GB free.
