"use client";

import { type PointerEvent, useState } from "react";
import {
  dragLine,
  type TradeLine,
  useChartTrade,
} from "@/lib/journal/quick-trade";
import { useChart } from "./chart-context";

/**
 * Order lines on the chart: the entry / stop / target of the order being
 * prepared (drag them to change it) and the open positions and pending
 * orders with their stop and target (dragging one asks to move it). Colours
 * follow the chart: the candles' up colour for targets, down for stops.
 */

const TAG_H = 18;
const NEUTRAL = "var(--foreground)";

function Line({
  line,
  color,
  digits,
  market,
}: {
  line: TradeLine;
  color: string;
  digits: number;
  market: { bid: number; ask: number } | null;
}) {
  const { yScale, innerWidth, innerHeight, margin } = useChart();
  const [drag, setDrag] = useState<number | null>(null);
  const price = drag ?? line.price;
  const y = yScale(price) ?? 0;
  if (!Number.isFinite(y) || y < -TAG_H || y > innerHeight + TAG_H) {
    return null;
  }
  const yc = Math.min(Math.max(y, TAG_H / 2), innerHeight - TAG_H / 2);

  const priceAt = (e: PointerEvent<HTMLDivElement>) => {
    const svg = e.currentTarget.closest("svg");
    if (!svg) {
      return null;
    }
    const top = svg.getBoundingClientRect().top + margin.top;
    const p = yScale.invert(e.clientY - top);
    return Number(p.toFixed(digits));
  };
  const onDown = (e: PointerEvent<HTMLDivElement>) => {
    if (!line.draggable) {
      return;
    }
    e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);
    setDrag(line.price);
  };
  const onMove = (e: PointerEvent<HTMLDivElement>) => {
    if (drag === null) {
      return;
    }
    e.stopPropagation();
    const p = priceAt(e);
    if (p !== null && p > 0) {
      setDrag(p);
    }
  };
  const onUp = (e: PointerEvent<HTMLDivElement>) => {
    if (drag === null) {
      return;
    }
    e.stopPropagation();
    if (Math.abs(drag - line.price) > 0) {
      dragLine(line, drag, market);
    }
    setDrag(null);
  };

  const dashed = line.role === "sl" || line.role === "tp";
  return (
    <g className="trade-line">
      <line
        stroke={color}
        strokeDasharray={dashed ? "6 4" : undefined}
        strokeOpacity={drag === null ? 0.9 : 1}
        strokeWidth={drag === null ? 1 : 1.5}
        x1={0}
        x2={innerWidth}
        y1={y}
        y2={y}
      />
      {/* Label + handle on the left */}
      <foreignObject
        className="overflow-visible"
        height={TAG_H + 4}
        width={Math.max(120, innerWidth - 8)}
        x={6}
        y={yc - (TAG_H + 4) / 2}
      >
        <div className="pointer-events-none flex h-full items-center">
          <div
            className="pointer-events-auto flex h-[20px] select-none items-center gap-1.5 whitespace-nowrap rounded-[4px] border bg-[var(--background)] px-1.5 font-medium text-[11px] shadow-sm"
            onPointerCancel={onUp}
            onPointerDown={onDown}
            onPointerMove={onMove}
            onPointerUp={onUp}
            style={{
              borderColor: color,
              color,
              cursor: line.draggable ? "ns-resize" : "default",
              touchAction: "none",
            }}
          >
            {line.draggable ? (
              <span aria-hidden="true" className="opacity-70">
                ⠿
              </span>
            ) : null}
            <span>{line.label}</span>
            <span className="font-mono tabular-nums opacity-80">
              {price.toFixed(digits)}
            </span>
            {line.money ? (
              <span className="text-[var(--foreground)] tabular-nums">
                {line.money}
              </span>
            ) : null}
          </div>
        </div>
      </foreignObject>
      {/* Price tag on the axis */}
      <foreignObject
        className="overflow-visible"
        height={TAG_H}
        width={margin.right}
        x={innerWidth}
        y={yc - TAG_H / 2}
      >
        <div
          className="flex h-full w-full items-center pl-2 font-medium font-mono text-[11px] tabular-nums"
          style={{
            background: color,
            color: color === NEUTRAL ? "var(--background)" : "#fff",
          }}
        >
          {price.toFixed(digits)}
        </div>
      </foreignObject>
    </g>
  );
}

export function TradeLayer({
  up,
  down,
  neutral = NEUTRAL,
}: {
  up: string;
  down: string;
  neutral?: string;
}) {
  const trade = useChartTrade();
  if (!trade || trade.lines.length === 0) {
    return null;
  }
  const colorOf = (l: TradeLine) => {
    if (l.role === "tp") {
      return up;
    }
    if (l.role === "sl") {
      return down;
    }
    return neutral;
  };
  return (
    <g className="trade-layer">
      {trade.lines.map((l) => (
        <Line
          color={colorOf(l)}
          digits={trade.digits}
          key={l.id}
          line={l}
          market={trade.market}
        />
      ))}
    </g>
  );
}
