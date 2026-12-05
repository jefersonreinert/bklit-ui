import { memo, useId } from "react";
import { useChart } from "./chart-context";

interface CandlestickProps {
  animate?: boolean;
  positiveFill?: string;
  negativeFill?: string;
  positiveWickFill?: string;
  negativeWickFill?: string;
  positiveBorder?: string;
  negativeBorder?: string;
  /** Colour of a candle by its index in the full series (Pine barcolor) */
  colorAt?: (index: number) => string | undefined;
}

export function Candlestick({
  positiveFill = "#e0d8c8",
  negativeFill = "#000000",
  positiveWickFill = "#000000",
  negativeWickFill = "#000000",
  positiveBorder = "#000000",
  negativeBorder = "#000000",
  colorAt,
}: CandlestickProps) {
  const { data, xScale, yScale, bandWidth, innerWidth, innerHeight, viewStart } =
    useChart();
  const start = viewStart ?? 0;
  // Stretched price axis: keep candles inside the plot area
  const clipId = `candles-clip-${useId().replace(/:/g, "")}`;

  // Adaptive rendering based on zoom level
  // bandWidth < 1px: single line (high→low), colored by direction
  // bandWidth 1-3px: thin body + wick, no border stroke
  // bandWidth >= 3px: full candle with body, wick, and border
  const bw = bandWidth ?? 1;
  const mode = bw < 1 ? "line" : bw < 3 ? "thin" : "full";

  return (
    <g className="chart-candlesticks" clipPath={`url(#${clipId})`}>
      <defs>
        <clipPath id={clipId}>
          <rect height={innerHeight} width={innerWidth} x={0} y={0} />
        </clipPath>
      </defs>
      {data.map((d: any, index: number) => {
        const isUp = d.close >= d.open;
        const custom = colorAt?.(start + index);
        return (
          <CandleMark
            bodyFill={custom ?? (isUp ? positiveFill : negativeFill)}
            border={isUp ? positiveBorder : negativeBorder}
            bw={bw}
            // biome-ignore lint/suspicious/noArrayIndexKey: candle slot
            key={index}
            mode={mode}
            wick={custom ?? (isUp ? positiveWickFill : negativeWickFill)}
            x={xScale(index) ?? 0}
            yClose={yScale(d.close) ?? 0}
            yHigh={yScale(d.high) ?? 0}
            yLow={yScale(d.low) ?? 0}
            yOpen={yScale(d.open) ?? 0}
          />
        );
      })}
    </g>
  );
}

/**
 * One candle. Memoized on its numbers, so a live tick redraws only the
 * forming candle (and all of them only when the scale changes).
 */
const CandleMark = memo(function CandleMark({
  x,
  yOpen,
  yClose,
  yHigh,
  yLow,
  bw,
  mode,
  bodyFill,
  wick,
  border,
}: {
  x: number;
  yOpen: number;
  yClose: number;
  yHigh: number;
  yLow: number;
  bw: number;
  mode: "line" | "thin" | "full";
  bodyFill: string;
  wick: string;
  border: string;
}) {
  if (mode === "line") {
    return (
      <line
        stroke={bodyFill}
        strokeWidth={Math.max(0.5, bw)}
        x1={x}
        x2={x}
        y1={yHigh}
        y2={yLow}
      />
    );
  }
  const bodyTop = Math.min(yOpen, yClose);
  const bodyHeight = Math.max(1, Math.abs(yClose - yOpen));
  const bodyLeft = x - bw / 2;
  if (mode === "thin") {
    return (
      <g>
        <line stroke={wick} strokeWidth={1} x1={x} x2={x} y1={yHigh} y2={yLow} />
        <rect fill={bodyFill} height={bodyHeight} rx={0} width={bw} x={bodyLeft} y={bodyTop} />
      </g>
    );
  }
  return (
    <g>
      <line stroke={wick} strokeWidth={1.5} x1={x} x2={x} y1={yHigh} y2={yLow} />
      <rect
        fill={bodyFill}
        height={bodyHeight}
        rx={1}
        stroke={border}
        strokeWidth={0.5}
        width={bw}
        x={bodyLeft}
        y={bodyTop}
      />
    </g>
  );
});
