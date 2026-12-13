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

Tables (`market` database): `ticks` (UTC, src hist/live; prices
Decimal64(8) with Delta+ZSTD, ~2.8 bytes per tick), `bars_agg` + `bars`
view (OHLC 15 s / 1 min kept up to date from the ticks, with tick count
and spread), `bars_from_ticks(s, sec, from, to)` (any timeframe, e.g. 1 s,
built from the ticks on demand — storing 1 s bars took twice the ticks), `symbols` (broker catalogue + app identity: ticker, kind, group,
Yahoo symbol, logo key). Times are UTC; read them in any zone with
`toTimeZone(time, 'America/New_York')`.
