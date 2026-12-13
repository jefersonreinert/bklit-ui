CREATE DATABASE IF NOT EXISTS market;

-- Every tick, UTC. src: hist = broker history (EA), live = relay stream
CREATE TABLE IF NOT EXISTS market.ticks
(
    symbol LowCardinality(String),
    time   DateTime64(3, 'UTC') CODEC(DoubleDelta, ZSTD(3)),
    bid    Float64 CODEC(Gorilla, ZSTD(3)),
    ask    Float64 CODEC(Gorilla, ZSTD(3)),
    last   Float64 DEFAULT 0 CODEC(Gorilla, ZSTD(3)),
    volume Float64 DEFAULT 0 CODEC(ZSTD(3)),
    src    Enum8('hist' = 1, 'live' = 2)
)
ENGINE = MergeTree
PARTITION BY toYYYYMM(time)
ORDER BY (symbol, time)
SETTINGS non_replicated_deduplication_window = 10000;

-- OHLC built automatically from the ticks (bid), per 1 s / 15 s / 1 min
CREATE TABLE IF NOT EXISTS market.bars_agg
(
    symbol LowCardinality(String),
    tf     UInt16,
    time   DateTime('UTC') CODEC(DoubleDelta, ZSTD(3)),
    open   AggregateFunction(argMin, Float64, DateTime64(3, 'UTC')),
    high   SimpleAggregateFunction(max, Float64),
    low    SimpleAggregateFunction(min, Float64),
    close  AggregateFunction(argMax, Float64, DateTime64(3, 'UTC')),
    ticks  SimpleAggregateFunction(sum, UInt64),
    spread_sum SimpleAggregateFunction(sum, Float64),
    spread_max SimpleAggregateFunction(max, Float64)
)
ENGINE = AggregatingMergeTree
PARTITION BY (tf, toYYYYMM(time))
ORDER BY (symbol, tf, time);

CREATE MATERIALIZED VIEW IF NOT EXISTS market.mv_bars_1s TO market.bars_agg AS
SELECT symbol, 1 AS tf, toStartOfSecond(time) AS time,
       argMinState(bid, ticks.time) AS open, max(bid) AS high, min(bid) AS low,
       argMaxState(bid, ticks.time) AS close, count() AS ticks,
       sum(ask - bid) AS spread_sum, max(ask - bid) AS spread_max
FROM market.ticks GROUP BY symbol, time;

CREATE MATERIALIZED VIEW IF NOT EXISTS market.mv_bars_15s TO market.bars_agg AS
SELECT symbol, 15 AS tf, toStartOfInterval(time, INTERVAL 15 SECOND) AS time,
       argMinState(bid, ticks.time) AS open, max(bid) AS high, min(bid) AS low,
       argMaxState(bid, ticks.time) AS close, count() AS ticks,
       sum(ask - bid) AS spread_sum, max(ask - bid) AS spread_max
FROM market.ticks GROUP BY symbol, time;

CREATE MATERIALIZED VIEW IF NOT EXISTS market.mv_bars_1m TO market.bars_agg AS
SELECT symbol, 60 AS tf, toStartOfMinute(time) AS time,
       argMinState(bid, ticks.time) AS open, max(bid) AS high, min(bid) AS low,
       argMaxState(bid, ticks.time) AS close, count() AS ticks,
       sum(ask - bid) AS spread_sum, max(ask - bid) AS spread_max
FROM market.ticks GROUP BY symbol, time;

-- Readable OHLC: SELECT * FROM market.bars WHERE symbol = ... AND tf = 15
CREATE VIEW IF NOT EXISTS market.bars AS
SELECT b.symbol AS symbol, b.tf AS tf, b.time AS time,
       argMinMerge(b.open) AS open, max(b.high) AS high, min(b.low) AS low,
       argMaxMerge(b.close) AS close, sum(b.ticks) AS tick_count,
       sum(b.spread_sum) / sum(b.ticks) AS spread_avg, max(b.spread_max) AS spread_max
FROM market.bars_agg AS b GROUP BY b.symbol, b.tf, b.time;

-- Asset information (broker spec + identity + Yahoo), latest row wins
CREATE TABLE IF NOT EXISTS market.symbols
(
    server     LowCardinality(String),
    symbol     String,
    ticker     String,
    name       String,
    kind       LowCardinality(String),
    grp        LowCardinality(String),
    path       String,
    isin       String,
    exchange   LowCardinality(String),
    sector     LowCardinality(String),
    country    LowCardinality(String),
    base_cur   LowCardinality(String),
    quote_cur  LowCardinality(String),
    digits     UInt8,
    app_symbol String,
    logo       String,
    spec       String,
    yahoo      String,
    updated    DateTime('UTC') DEFAULT now()
)
ENGINE = ReplacingMergeTree(updated)
ORDER BY (server, symbol);
