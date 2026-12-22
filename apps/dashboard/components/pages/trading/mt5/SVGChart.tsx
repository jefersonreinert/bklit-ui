import { useMemo, useRef, useState } from "react";
import { useTheme } from "next-themes";
import { darkChart } from "@/lib/markets/trading";
import type { PineOutput } from "@/lib/markets/pine";
import useMeasure from "react-use-measure";
import {
  CandlestickChart,
  Candlestick,
  Grid,
  XAxis,
  YAxis,
  ChartTooltip,
  LivePriceLine,
  Crosshair,
  useChart,
  useLastCandle,
} from "./charts";
import {
  type ChartView,
  overlayTables,
  PineLegend,
  PineOverlay,
  PinePane,
  PineTables,
} from "./charts/pine-layer";
import type { Candle, ChartSettings } from "./engine/ChartEngine";
import { DrawingLayer, type DrawingLayerProps } from "./tv/drawing-layer";
import { TradeLayer } from "./charts/trade-layer";
import { formatTooltipDate, tzShortLabel } from "./lib/timezone";
import { appLocale } from "@/lib/i18n/locale";

interface SVGChartProps {
  data: Candle[];
  settings: ChartSettings;
  activeTF?: string;
  drawingProps?: DrawingLayerProps;
  goToDate?: Date | null;
  /** When true, auto-scroll follows the last candle (replay mode) */
  followLast?: boolean;
  /** Called when the view reaches the oldest candle (load more history). */
  onReachStart?: () => void;
  /** Pine Script® indicators on the chart */
  pine?: PineOutput[];
  /** Follows the keyboard's move / zoom commands (the main chart). */
  commands?: boolean;
}

/** Phones: one line of OHLC at the top instead of the floating tooltip. */
function OhlcLegend({ precision }: { precision: number }) {
  const { tooltipData } = useChart();
  const last = useLastCandle();
  const point = (tooltipData?.point ?? last) as
    | { open: number; high: number; low: number; close: number }
    | undefined;
  if (!point) return null;
  const color = point.close >= point.open ? "var(--up)" : "var(--down)";
  const item = (k: string, v: number) => (
    <tspan>
      <tspan fill="var(--fg-muted)">{k} </tspan>
      <tspan fill={color}>{v.toFixed(precision)}  </tspan>
    </tspan>
  );
  return (
    <text x={2} y={-5} fontSize={10} className="select-none font-mono" style={{ whiteSpace: "pre" }}>
      {item("O", point.open)}
      {item("H", point.high)}
      {item("L", point.low)}
      {item("C", point.close)}
    </text>
  );
}

export function SVGChart({ data, settings: chosen, drawingProps, goToDate, followLast, onReachStart, pine = [], commands }: SVGChartProps) {
  const [ref, bounds] = useMeasure();
  const { resolvedTheme } = useTheme();
  const dark = resolvedTheme === "dark";
  const settings = useMemo(() => (dark ? darkChart(chosen) : chosen), [dark, chosen]);
  const [view, setView] = useState<ChartView | null>(null);
  const panes = pine.filter((o) => o.result && !o.result.overlay);
  const tables = useMemo(() => overlayTables(pine), [pine]);
  // barcolor() of the overlay scripts (the last script wins)
  const barColorAt = useMemo(() => {
    const lists = pine
      .map((o) => (o.result?.overlay ? o.result.barColors : null))
      .filter((l): l is (string | undefined)[] => !!l);
    if (lists.length === 0) return undefined;
    return (i: number) => {
      for (let n = lists.length - 1; n >= 0; n--) {
        const c = lists[n]?.[i];
        if (c) return c;
      }
      return undefined;
    };
  }, [pine]);
  const paneH = bounds.height > 0 ? Math.max(70, Math.min(130, bounds.height * 0.2)) : 110;
  // Convert MT5 Candle[] to OHLCDataPoint[]
  // Live ticks change only the last candle(s): keep the converted older
  // ones (2,000 new Dates per tick was most of the garbage collector's work)
  const prevIn = useRef<Candle[]>([]);
  const prevOut = useRef<{ date: Date; open: number; high: number; low: number; close: number }[]>([]);
  const ohlcData = useMemo(() => {
    const out = new Array(data.length);
    const oldIn = prevIn.current;
    const oldOut = prevOut.current;
    for (let i = 0; i < data.length; i++) {
      const c = data[i] as Candle;
      // The forming candle may be mutated in place: always rebuild the last two
      out[i] =
        i < data.length - 2 && oldIn[i] === c && oldOut[i]
          ? oldOut[i]
          : { date: new Date(c.time), open: c.open, high: c.high, low: c.low, close: c.close };
    }
    prevIn.current = data;
    prevOut.current = out;
    return out;
  }, [data]);

  const precision = settings.precision ?? 5;
  const timezone = settings.timezone || "";
  const tzLabel = useMemo(() => tzShortLabel(timezone), [timezone]);
  const compact = bounds.width > 0 && bounds.width < 640;

  // Right axis wide enough for the longest price label
  const right = useMemo(() => {
    let max = 0;
    for (const c of data) if (c.high > max) max = c.high;
    return Math.ceil(max.toFixed(precision).length * 7.2) + 18;
  }, [data, precision]);

  if (ohlcData.length === 0) {
    return (
      <div className="w-full h-full flex items-center justify-center text-[var(--fg-muted)] font-black uppercase text-[10px] tracking-widest opacity-30">
        Loading symbol data...
      </div>
    );
  }

  return (
    <div
      ref={ref}
      className="w-full h-full select-none flex flex-col"
      style={{ background: settings.background }}
    >
      <div className="relative min-h-0 flex-1">
      <CandlestickChart
        data={ohlcData}
        animationDuration={0}
        zoomable
        margin={{ top: compact ? 18 : 20, right, bottom: 30, left: compact ? 4 : 10 }}
        goToDate={goToDate}
        followLast={followLast}
        onReachStart={onReachStart}
        onView={setView}
        commands={commands}
      >
        {settings.gridEnabled ? (
          <Grid stroke={settings.gridColor} strokeOpacity={0.3} vertical horizontal />
        ) : null}

        <Candlestick
          animate={false}
          positiveFill={settings.bodyUp}
          negativeFill={settings.bodyDown}
          positiveWickFill={settings.wickUp}
          negativeWickFill={settings.wickDown}
          positiveBorder={settings.borderUp}
          negativeBorder={settings.borderDown}
          colorAt={barColorAt}
        />

        <LivePriceLine
          color={dark ? settings.bodyUp : settings.bodyDown}
          precision={precision}
          textColor="#000000"
        />

        <PineOverlay outputs={pine} />

        <Crosshair />

        <g transform="translate(0, 40)">
          <PineLegend outputs={pine} precision={precision} />
        </g>

        {compact ? (
          settings.showOhlc === false ? null : (
            <OhlcLegend precision={precision} />
          )
        ) : (
          <ChartTooltip
            showCrosshair={false}
            showDatePill={false}
            rows={(point) => {
              if (!point) return [];
              const date = point.date as Date;
              const dateStr = timezone
                ? formatTooltipDate(date, timezone)
                : date.toLocaleString(appLocale());
              const isUp = (point.close as number) >= (point.open as number);
              const color = isUp ? "var(--up)" : "var(--down)";
              return [
                { label: dateStr + (tzLabel ? ` ${tzLabel}` : ""), value: "", color: "var(--fg-muted)" },
                { label: "Abertura", value: (point.open as number).toFixed(precision), color: "var(--fg-muted)" },
                { label: "Máxima", value: (point.high as number).toFixed(precision), color: "var(--up)" },
                { label: "Mínima", value: (point.low as number).toFixed(precision), color: "var(--down)" },
                { label: "Fechamento", value: (point.close as number).toFixed(precision), color: color },
              ];
            }}
          />
        )}

        {/* Drawing layer — rendered above candles/crosshair */}
        {drawingProps && <DrawingLayer {...drawingProps} />}

        {/* Order preview, positions and pending orders (MT5 EA) */}
        <TradeLayer up={settings.bodyUp} down={settings.bodyDown} />

        <XAxis numTicks={Math.max(2, Math.floor((bounds.width || 800) / 120))} timezone={timezone} />

        <YAxis
          position="right"
          avoidPriceLabel
          numTicks={Math.max(4, Math.floor((bounds.height || 600) / 70))}
          formatValue={(v) => v.toFixed(precision)}
        />
      </CandlestickChart>
      <PineTables
        inset={{ top: compact ? 18 : 20, right, bottom: 30, left: compact ? 4 : 10 }}
        tables={tables}
      />
      </div>
      {panes.map((o) => (
        <PinePane
          height={paneH}
          key={o.script.id}
          left={compact ? 4 : 10}
          output={o}
          right={right}
          view={view}
          width={bounds.width}
        />
      ))}
    </div>
  );
}
