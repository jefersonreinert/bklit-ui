import { localPoint } from "@visx/event";
import { ParentSize } from "@visx/responsive";
import { scaleLinear } from "@visx/scale";
import {
  type ReactNode,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { cn } from "@/lib/utils";
import { ChartProvider, type LineConfig, type Margin } from "./chart-context";
import { useChartInteraction } from "./use-chart-interaction";
import { onChartCommand } from "@/lib/markets/chart-commands";

export interface OHLCDataPoint {
  date: Date;
  open: number;
  high: number;
  low: number;
  close: number;
}

export interface CandlestickChartProps {
  data: OHLCDataPoint[];
  margin?: Partial<Margin>;
  animationDuration?: number;
  aspectRatio?: string;
  className?: string;
  style?: React.CSSProperties;
  candleGap?: number;
  zoomable?: boolean;
  minVisibleCandles?: number;
  zoomSpeed?: number;
  goToDate?: Date | null;
  /** Auto-scroll to keep the latest candle visible (for replay mode) */
  followLast?: boolean;
  /** Called when the view reaches the oldest candle (load more history). */
  onReachStart?: () => void;
  /** Visible window, for panes drawn under the chart (Pine indicators). */
  onView?: (view: { start: number; count: number }) => void;
  /** Follows the keyboard's move / zoom commands (the main chart only). */
  commands?: boolean;
  children: ReactNode;
}

const DEFAULT_MARGIN: Margin = { top: 30, right: 60, bottom: 30, left: 10 };
const DEFAULT_VISIBLE = 200; // candles shown on initial load

function ChartInner({
  width,
  height,
  data: fullData,
  margin,
  animationDuration,
  candleGap,
  zoomable,
  minVisibleCandles,
  zoomSpeed,
  goToDate,
  followLast,
  onReachStart,
  onView,
  commands,
  children,
  containerRef,
}: any) {
  const [isLoaded, setIsLoaded] = useState(false);
  const [hoveredCandleIndex, setHoveredCandleIndex] = useState<number | null>(null);

  // Initial view: show the last DEFAULT_VISIBLE candles (not all data)
  const [viewRange, setViewRange] = useState<[number, number]>(() => {
    const end = Math.max(0, fullData.length - 1);
    const start = Math.max(0, end - DEFAULT_VISIBLE);
    return [start, end];
  });

  // Price axis: auto-fit (scale 1, shift 0) until the user drags the axis.
  // scale > 1 squeezes candles, < 1 stretches them; shift moves the centre
  // (as a fraction of the auto-fit span).
  const [yView, setYView] = useState({ scale: 1, shift: 0 });
  const manualY = yView.scale !== 1 || yView.shift !== 0;

  const innerWidth = Math.max(0, width - margin.left - margin.right);
  const innerHeight = Math.max(0, height - margin.top - margin.bottom);

  // Max visible candles: at least 2px per candle body
  const maxVisibleCandles = Math.max(minVisibleCandles, Math.floor(innerWidth / 2));

  // Sync viewRange when data changes
  const prevLength = useRef(fullData.length);
  const prevFirst = useRef<number | null>(fullData[0]?.date.getTime() ?? null);
  useEffect(() => {
    const first = fullData[0]?.date.getTime() ?? null;
    const added = fullData.length - prevLength.current;
    // Older history prepended: keep the same candles in view
    if (
      !followLast &&
      added > 0 &&
      prevLength.current > 0 &&
      first !== null &&
      prevFirst.current !== null &&
      first < prevFirst.current
    ) {
      let shift = 0;
      while (shift < fullData.length && fullData[shift].date.getTime() < prevFirst.current) shift++;
      setViewRange(([start, end]) => [start + shift, end + shift]);
      prevFirst.current = first;
      prevLength.current = fullData.length;
      return;
    }
    prevFirst.current = first;
    if (fullData.length !== prevLength.current) {
      if (followLast) {
        // Replay mode: always keep the last candle visible, show last DEFAULT_VISIBLE
        const end = Math.max(0, fullData.length - 1);
        const start = Math.max(0, end - DEFAULT_VISIBLE);
        setViewRange([start, end]);
      } else if (Math.abs(fullData.length - prevLength.current) > 1 || prevLength.current === 0) {
        // Big data change (symbol switch, initial load): show last DEFAULT_VISIBLE
        const end = Math.max(0, fullData.length - 1);
        const start = Math.max(0, end - DEFAULT_VISIBLE);
        setViewRange([start, end]);
        setYView({ scale: 1, shift: 0 });
      } else if (fullData.length > prevLength.current) {
        // New candle: auto-scroll if user is near the end
        setViewRange(([start, end]) => {
          const wasAtEnd = end >= prevLength.current - 2;
          if (wasAtEnd) {
            const visibleCount = end - start;
            return [fullData.length - 1 - visibleCount, fullData.length - 1];
          }
          return [start, end];
        });
      }
      prevLength.current = fullData.length;
    }
  }, [fullData.length, followLast]);

  // Go to specific date
  useEffect(() => {
    if (!goToDate || fullData.length === 0) return;
    const targetTime = goToDate.getTime();
    // Binary search for closest candle
    let lo = 0, hi = fullData.length - 1, best = 0;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      const t = fullData[mid].date.getTime();
      if (t <= targetTime) { best = mid; lo = mid + 1; }
      else hi = mid - 1;
    }
    // Center the view on that candle
    const half = Math.floor(DEFAULT_VISIBLE / 2);
    const start = Math.max(0, best - half);
    const end = Math.min(fullData.length - 1, start + DEFAULT_VISIBLE);
    setViewRange([start, end]);
  }, [goToDate, fullData.length]);

  // Scrolled to the oldest candle: ask for more history
  const reachRef = useRef(onReachStart);
  reachRef.current = onReachStart;
  useEffect(() => {
    if (fullData.length > 0 && viewRange[0] <= 5) {
      reachRef.current?.();
    }
  }, [viewRange[0] <= 5, fullData.length]);

  const data = useMemo(() => {
    const [start, end] = viewRange;
    return fullData.slice(Math.max(0, Math.floor(start)), Math.min(fullData.length, Math.ceil(end) + 1));
  }, [fullData, viewRange]);

  const viewRef = useRef(onView);
  viewRef.current = onView;
  const visibleStart = Math.max(0, Math.floor(viewRange[0]));
  useEffect(() => {
    viewRef.current?.({ start: visibleStart, count: data.length });
  }, [visibleStart, data.length]);

  // X Scale: index-based for perfect spacing
  const xScale = useMemo(() => {
    const domainMax = Math.max(0, data.length - 1);
    const padding = (innerWidth / Math.max(data.length, 1)) / 2;
    return scaleLinear({
      range: [padding, innerWidth - padding],
      domain: [0, domainMax],
    });
  }, [innerWidth, data.length]);

  // Y Scale: price-based, auto-fit to visible range
  const yScale = useMemo(() => {
    if (data.length === 0) return scaleLinear({ range: [innerHeight, 0], domain: [0, 100] });
    let minVal = Infinity;
    let maxVal = -Infinity;
    for (let i = 0; i < data.length; i++) {
      const d = data[i] as any;
      if (d.low < minVal) minVal = d.low;
      if (d.high > maxVal) maxVal = d.high;
    }
    const diff = maxVal - minVal || 1;
    const lo = minVal - diff * 0.05;
    const hi = maxVal + diff * 0.05;
    if (!manualY) {
      return scaleLinear({ range: [innerHeight, 0], domain: [lo, hi], nice: true });
    }
    const span = hi - lo;
    const centre = (lo + hi) / 2 + yView.shift * span;
    const half = (span * yView.scale) / 2;
    return scaleLinear({ range: [innerHeight, 0], domain: [centre - half, centre + half] });
  }, [innerHeight, data, manualY, yView]);

  const columnWidth = innerWidth / Math.max(data.length, 1);
  const bandWidth = columnWidth * (1 - candleGap);

  const lines: LineConfig[] = useMemo(
    () => [{ dataKey: 'close', stroke: 'transparent', strokeWidth: 0 }],
    []
  );

  const dateLabels = useMemo(() => data.map((d: any) => d.date.toISOString()), [data]);

  const contextValue = {
    data,
    fullData,
    viewStart: Math.max(0, Math.floor(viewRange[0])),
    xScale,
    yScale,
    width,
    height,
    innerWidth,
    innerHeight,
    margin,
    columnWidth,
    bandWidth,
    containerRef,
    isLoaded,
    animationDuration,
    xAccessor: (d: any) => d.date,
    hoveredCandleIndex,
    setHoveredCandleIndex,
    lines,
    dateLabels,
    orientation: 'vertical' as const,
  };

  // Pan handler: shift viewRange by candlesDelta
  const handlePan = useCallback(
    (candlesDelta: number) => {
      setViewRange(([prevStart, prevEnd]) => {
        const visibleCount = prevEnd - prevStart;
        let newStart = prevStart + candlesDelta;
        let newEnd = prevEnd + candlesDelta;

        // Clamp to data bounds
        if (newStart < 0) {
          newStart = 0;
          newEnd = visibleCount;
        }
        if (newEnd >= fullData.length) {
          newEnd = fullData.length - 1;
          newStart = Math.max(0, newEnd - visibleCount);
        }

        return [newStart, newEnd];
      });
    },
    [fullData.length]
  );

  // Zoom: factor > 1 shows more candles, anchored at fraction (0..1) of width
  const zoomRange = useCallback(
    ([prevStart, prevEnd]: [number, number], factor: number, fraction: number): [number, number] => {
        const visibleCount = prevEnd - prevStart + 1;
        const nextCount = Math.round(
          Math.max(minVisibleCandles, Math.min(maxVisibleCandles, visibleCount * factor))
        );
        if (nextCount === visibleCount) return [prevStart, prevEnd];
        const anchor = prevStart + (prevEnd - prevStart) * fraction;
        let newStart = Math.round(anchor - (nextCount - 1) * fraction);
        let newEnd = newStart + nextCount - 1;
        if (newStart < 0) {
          newEnd = Math.min(fullData.length - 1, newEnd - newStart);
          newStart = 0;
        }
        if (newEnd >= fullData.length) {
          newStart = Math.max(0, newStart - (newEnd - fullData.length + 1));
          newEnd = fullData.length - 1;
        }
        return [newStart, newEnd];
    },
    [fullData.length, minVisibleCandles, maxVisibleCandles]
  );
  const zoomBy = useCallback(
    (factor: number, fraction: number) => {
      if (!zoomable || fullData.length <= minVisibleCandles) return;
      setViewRange((prev) => zoomRange(prev, factor, fraction));
    },
    [zoomable, fullData.length, minVisibleCandles, zoomRange]
  );

  // Manually scaled price axis: dragging the chart also moves it up/down
  const handlePanY = useCallback(
    (dy: number) => {
      if (!manualY || innerHeight <= 0 || dy === 0) return;
      setYView((v) => ({ ...v, shift: v.shift + (dy / innerHeight) * v.scale }));
    },
    [manualY, innerHeight]
  );

  // Drag on the price axis (TradingView): down squeezes, up stretches.
  // Double tap puts it back on auto.
  const axisDrag = useRef<{ y: number; x: number; scale: number; range: [number, number] } | null>(null);
  const lastAxisTap = useRef(0);
  const onPriceAxisDown = (e: React.PointerEvent<SVGRectElement>) => {
    e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);
    const now = Date.now();
    if (now - lastAxisTap.current < 300) {
      setYView({ scale: 1, shift: 0 });
      axisDrag.current = null;
      lastAxisTap.current = 0;
      return;
    }
    lastAxisTap.current = now;
    axisDrag.current = { y: e.clientY, x: e.clientX, scale: yView.scale, range: viewRange };
  };
  const onPriceAxisMove = (e: React.PointerEvent<SVGRectElement>) => {
    const d = axisDrag.current;
    if (!d) return;
    const scale = Math.min(50, Math.max(0.05, d.scale * Math.exp((e.clientY - d.y) / 200)));
    setYView((v) => ({ ...v, scale }));
  };
  // Drag on the time axis: right widens candles, left fits more of them
  const onTimeAxisDown = (e: React.PointerEvent<SVGRectElement>) => {
    e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);
    axisDrag.current = { y: e.clientY, x: e.clientX, scale: yView.scale, range: viewRange };
  };
  const onTimeAxisMove = (e: React.PointerEvent<SVGRectElement>) => {
    const d = axisDrag.current;
    if (!d || !zoomable || fullData.length <= minVisibleCandles) return;
    setViewRange(zoomRange(d.range, Math.exp(-(e.clientX - d.x) / 150), 1));
  };
  const onAxisUp = () => {
    axisDrag.current = null;
  };

  const interaction = useChartInteraction({
    xScale,
    yScale,
    data,
    lines,
    margin,
    xAccessor: (d: any) => d.date,
    bisectDate: () => 0,
    canInteract: true,
    onPan: handlePan,
    onPanY: handlePanY,
    onZoom: zoomBy,
    innerWidth,
  });

  const finalContext = { ...contextValue, ...interaction };

  // Mouse wheel zoom (native listener: React's wheel listener is passive)
  const svgRef = useRef<SVGSVGElement>(null);
  const wheelRef = useRef({ zoomBy, zoomSpeed, left: margin.left, innerWidth });
  wheelRef.current = { zoomBy, zoomSpeed, left: margin.left, innerWidth };
  useEffect(() => {
    const el = svgRef.current;
    if (!el) return;
    const onWheel = (event: WheelEvent) => {
      const w = wheelRef.current;
      event.preventDefault();
      // Horizontal trackpad swipe pans
      if (Math.abs(event.deltaX) > Math.abs(event.deltaY)) {
        const step = Math.trunc(event.deltaX / 8);
        if (step !== 0) handlePanRef.current(step);
        return;
      }
      const point = localPoint(el, event);
      const mouseX = point ? point.x - w.left : w.innerWidth / 2;
      const fraction = Math.max(0, Math.min(1, mouseX / w.innerWidth));
      w.zoomBy(event.deltaY < 0 ? 1 - w.zoomSpeed : 1 + w.zoomSpeed, fraction);
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, []);
  const handlePanRef = useRef(handlePan);
  handlePanRef.current = handlePan;

  // Keyboard: move, zoom, first / last bar (lib/markets/chart-commands)
  const zoomByRef = useRef(zoomBy);
  zoomByRef.current = zoomBy;
  const lengthRef = useRef(fullData.length);
  lengthRef.current = fullData.length;
  useEffect(() => {
    if (!commands) return;
    return onChartCommand((c) => {
      if (c.type === "pan") {
        handlePanRef.current(c.bars);
      } else if (c.type === "zoom") {
        zoomByRef.current(c.factor, 1);
      } else {
        const last = Math.max(0, lengthRef.current - 1);
        setViewRange(([s, e]) => {
          const n = e - s;
          return c.to === "first" ? [0, Math.min(last, n)] : [Math.max(0, last - n), last];
        });
      }
    });
  }, [commands]);

  return (
    <ChartProvider value={finalContext}>
      <svg
        width={width}
        height={height}
        ref={svgRef}
        className="overflow-hidden"
      >
        <g transform={`translate(${margin.left},${margin.top})`} {...interaction.interactionHandlers} style={interaction.interactionStyle}>
          {/* Invisible rect to capture mouse events on empty space */}
          <rect
            x={0}
            y={0}
            width={innerWidth}
            height={innerHeight}
            fill="transparent"
            style={{ cursor: 'crosshair' }}
          />
          {children}
        </g>
        {/* Axis drag zones (on top of the chart, below nothing) */}
        <rect
          x={margin.left + innerWidth}
          y={margin.top}
          width={Math.max(0, width - margin.left - innerWidth)}
          height={innerHeight}
          fill="transparent"
          style={{ cursor: "ns-resize", touchAction: "none" }}
          onPointerDown={onPriceAxisDown}
          onPointerMove={onPriceAxisMove}
          onPointerUp={onAxisUp}
          onPointerCancel={onAxisUp}
        />
        <rect
          x={margin.left}
          y={margin.top + innerHeight}
          width={innerWidth}
          height={Math.max(0, height - margin.top - innerHeight)}
          fill="transparent"
          style={{ cursor: "ew-resize", touchAction: "none" }}
          onPointerDown={onTimeAxisDown}
          onPointerMove={onTimeAxisMove}
          onPointerUp={onAxisUp}
          onPointerCancel={onAxisUp}
        />
        {manualY ? (
          <g
            transform={`translate(${margin.left + innerWidth + (width - margin.left - innerWidth) / 2}, ${margin.top + innerHeight + (height - margin.top - innerHeight) / 2})`}
            onPointerDown={(e) => {
              e.stopPropagation();
              setYView({ scale: 1, shift: 0 });
            }}
            style={{ cursor: "pointer" }}
          >
            <title>Auto</title>
            <circle r={11} fill="var(--primary)" />
            <text
              textAnchor="middle"
              dy="0.35em"
              fontSize={11}
              fontWeight={700}
              fill="var(--primary-foreground)"
              className="select-none"
            >
              A
            </text>
          </g>
        ) : null}
      </svg>
    </ChartProvider>
  );
}

export function CandlestickChart({
  data,
  margin: marginProp,
  animationDuration = 0,
  className = "",
  style,
  candleGap = 0.2,
  zoomable = true,
  minVisibleCandles = 10,
  zoomSpeed = 0.1,
  goToDate,
  followLast,
  onReachStart,
  onView,
  commands,
  children,
}: CandlestickChartProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const margin = { ...DEFAULT_MARGIN, ...marginProp };

  return (
    <div
      ref={containerRef}
      className={cn("relative w-full h-full min-h-0", className)}
      style={{ touchAction: "none", ...style }}
    >
      <ParentSize>
        {({ width, height }) => (
          <ChartInner
            width={width}
            height={height}
            data={data}
            margin={margin}
            animationDuration={animationDuration}
            candleGap={candleGap}
            zoomable={zoomable}
            minVisibleCandles={minVisibleCandles}
            zoomSpeed={zoomSpeed}
            goToDate={goToDate}
            followLast={followLast}
            onReachStart={onReachStart}
            onView={onView}
            commands={commands}
            containerRef={containerRef}
          >
            {children}
          </ChartInner>
        )}
      </ParentSize>
    </div>
  );
}
