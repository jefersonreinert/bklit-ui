CREATE DATABASE IF NOT EXISTS market;

CREATE TABLE market.ticks
(
    `symbol` LowCardinality(String),
    `time` DateTime64(3, 'UTC') CODEC(Delta(8), T64, ZSTD(6)),
    `bid` Decimal(18, 8) CODEC(Delta(8), ZSTD(6)),
    `ask` Decimal(18, 8) CODEC(Delta(8), ZSTD(6)),
    `last` Decimal(18, 8) DEFAULT 0 CODEC(Delta(8), ZSTD(6)),
    `volume` Float64 DEFAULT 0 CODEC(ZSTD(6)),
    `src` Enum8('hist' = 1, 'live' = 2)
)
ENGINE = MergeTree
PARTITION BY toYYYYMM(time)
ORDER BY (symbol, time)
SETTINGS non_replicated_deduplication_window = 10000, index_granularity = 8192
;

CREATE TABLE market.bars_agg
(
    `symbol` LowCardinality(String),
    `tf` UInt16,
    `time` DateTime('UTC') CODEC(Delta(4), ZSTD(6)),
    `open` AggregateFunction(argMin, Decimal(18, 8), DateTime64(3, 'UTC')) CODEC(ZSTD(6)),
    `high` SimpleAggregateFunction(max, Decimal(18, 8)) CODEC(ZSTD(6)),
    `low` SimpleAggregateFunction(min, Decimal(18, 8)) CODEC(ZSTD(6)),
    `close` AggregateFunction(argMax, Decimal(18, 8), DateTime64(3, 'UTC')) CODEC(ZSTD(6)),
    `ticks` SimpleAggregateFunction(sum, UInt64) CODEC(ZSTD(6)),
    `spread_sum` SimpleAggregateFunction(sum, Decimal(38, 8)) CODEC(ZSTD(6)),
    `spread_max` SimpleAggregateFunction(max, Decimal(18, 8)) CODEC(ZSTD(6))
)
ENGINE = AggregatingMergeTree
PARTITION BY (tf, toYYYYMM(time))
ORDER BY (symbol, tf, time)
SETTINGS index_granularity = 8192
;

CREATE MATERIALIZED VIEW market.mv_bars_15s TO market.bars_agg
(
    `symbol` LowCardinality(String),
    `tf` UInt8,
    `time` DateTime('UTC'),
    `open` AggregateFunction(argMin, Decimal(18, 8), DateTime64(3, 'UTC')),
    `high` Decimal(18, 8),
    `low` Decimal(18, 8),
    `close` AggregateFunction(argMax, Decimal(18, 8), DateTime64(3, 'UTC')),
    `ticks` UInt64,
    `spread_sum` Decimal(38, 8),
    `spread_max` Decimal(18, 8)
)
AS SELECT
    symbol,
    15 AS tf,
    toStartOfInterval(t.time, toIntervalSecond(15)) AS time,
    argMinState(bid, t.time) AS open,
    max(bid) AS high,
    min(bid) AS low,
    argMaxState(bid, t.time) AS close,
    count() AS ticks,
    sum(toDecimal128(ask - bid, 8)) AS spread_sum,
    max(ask - bid) AS spread_max
FROM market.ticks AS t
GROUP BY
    symbol,
    time
;

CREATE MATERIALIZED VIEW market.mv_bars_1m TO market.bars_agg
(
    `symbol` LowCardinality(String),
    `tf` UInt8,
    `time` DateTime('UTC'),
    `open` AggregateFunction(argMin, Decimal(18, 8), DateTime64(3, 'UTC')),
    `high` Decimal(18, 8),
    `low` Decimal(18, 8),
    `close` AggregateFunction(argMax, Decimal(18, 8), DateTime64(3, 'UTC')),
    `ticks` UInt64,
    `spread_sum` Decimal(38, 8),
    `spread_max` Decimal(18, 8)
)
AS SELECT
    symbol,
    60 AS tf,
    toStartOfMinute(t.time) AS time,
    argMinState(bid, t.time) AS open,
    max(bid) AS high,
    min(bid) AS low,
    argMaxState(bid, t.time) AS close,
    count() AS ticks,
    sum(toDecimal128(ask - bid, 8)) AS spread_sum,
    max(ask - bid) AS spread_max
FROM market.ticks AS t
GROUP BY
    symbol,
    time
;

CREATE VIEW market.bars
(
    `symbol` LowCardinality(String),
    `tf` UInt16,
    `time` DateTime('UTC'),
    `open` Decimal(18, 8),
    `high` SimpleAggregateFunction(max, Decimal(18, 8)),
    `low` SimpleAggregateFunction(min, Decimal(18, 8)),
    `close` Decimal(18, 8),
    `tick_count` UInt64,
    `spread_avg` Decimal(18, 8),
    `spread_max` SimpleAggregateFunction(max, Decimal(18, 8))
)
AS SELECT
    b.symbol AS symbol,
    b.tf AS tf,
    b.time AS time,
    argMinMerge(b.open) AS open,
    max(b.high) AS high,
    min(b.low) AS low,
    argMaxMerge(b.close) AS close,
    sum(b.ticks) AS tick_count,
    toDecimal64(sum(b.spread_sum) / sum(b.ticks), 8) AS spread_avg,
    max(b.spread_max) AS spread_max
FROM market.bars_agg AS b
GROUP BY
    b.symbol,
    b.tf,
    b.time
;

CREATE VIEW market.bars_from_ticks
AS SELECT
    symbol,
    {sec:UInt32} AS tf,
    toStartOfInterval(t.time, toIntervalSecond({sec:UInt32})) AS time,
    argMin(bid, t.time) AS open,
    max(bid) AS high,
    min(bid) AS low,
    argMax(bid, t.time) AS close,
    count() AS tick_count,
    toDecimal64(avg(ask - bid), 8) AS spread_avg,
    max(ask - bid) AS spread_max
FROM market.ticks AS t
WHERE (symbol = {s:String}) AND (t.time >= {from:DateTime64(3, 'UTC')}) AND (t.time < {to:DateTime64(3, 'UTC')})
GROUP BY
    symbol,
    time
ORDER BY time ASC
;

CREATE TABLE market.symbols
(
    `server` LowCardinality(String),
    `symbol` String,
    `ticker` String,
    `name` String,
    `kind` LowCardinality(String),
    `grp` LowCardinality(String),
    `path` String,
    `isin` String,
    `exchange` LowCardinality(String),
    `sector` LowCardinality(String),
    `country` LowCardinality(String),
    `base_cur` LowCardinality(String),
    `quote_cur` LowCardinality(String),
    `digits` UInt8,
    `app_symbol` String,
    `logo` String,
    `spec` String,
    `yahoo` String,
    `updated` DateTime('UTC') DEFAULT now()
)
ENGINE = ReplacingMergeTree(updated)
ORDER BY (server, symbol)
SETTINGS index_granularity = 8192
;

