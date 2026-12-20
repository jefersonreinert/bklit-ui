# mt5-relay

Live MT5 prices for the app without a database in between (runs on the
VPS next to the collector MT5, `/opt/mt5-relay`, systemd `mt5-relay`).

    CasaBrasaFastFeed EA ──TCP 127.0.0.1:8787──► relay (memory) ──WS 127.0.0.1:8790──► Caddy /mt5/* ──► app
    CasaBrasaSymbolScan EA ─────────────────────► catalog/<server>.json

EA → relay lines: `O|offset`, `I|sym|digits|bid/last|desc|path`, `T|…` ticks,
`B|sym|TF|…` candles, `S|<json>` / `SE|n|server|company` symbol catalog,
`X|sym` (could not add). Relay → EA: `W|sym` (the app opened it: start
sending it; remembered in catalog/watched.json and asked again on reconnect).

Browser (WebSocket `/mt5/ws`): `{op:"sub", s, tf}` (MT5 timeframe or
`"ticks"`) → `bars`/`ticks` then live `k`/`t`; `{op:"older", s, tf, before}`;
`{op:"quotes"}`. HTTP: `/mt5/health`, `/mt5/symbols`, `/mt5/catalog`
(`?compact=1` for the app), `/mt5/catalog/info?s=SYM` (every field of one
symbol: spread, swaps, margins, sessions…). The EAs need `127.0.0.1` in Tools → Options →
Expert Advisors → WebRequest list (the bare host; sockets check it).
