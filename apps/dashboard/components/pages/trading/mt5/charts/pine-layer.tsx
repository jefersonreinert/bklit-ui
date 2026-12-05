import { type ReactNode, useId, useMemo } from "react";
import type { PineOutput, PinePlot } from "@/lib/markets/pine";
import { useChart } from "./chart-context";

/**
 * Draws Pine Script® plots: on the candles (overlay scripts) or in their
 * own pane under the chart (RSI, MACD...). Both follow the candle chart's
 * visible window.
 */

interface Frame {
  /** First visible candle (index in the full series) */
  start: number;
  /** Visible candles */
  count: number;
  x: (i: number) => number;
  y: (v: number) => number;
  height: number;
  column: number;
  /** Candle high/low for shapes above/below the bar (overlay only) */
  bar?: (i: number) => { high: number; low: number } | undefined;
}

function segments(plot: PinePlot, f: Frame): string {
  let d = "";
  let open = false;
  for (let i = 0; i < f.count; i++) {
    const v = plot.values[f.start + i];
    if (v === null || v === undefined) {
      open = false;
      continue;
    }
    d += `${open ? "L" : "M"}${f.x(i).toFixed(1)},${f.y(v).toFixed(1)}`;
    open = true;
  }
  return d;
}

function lastValue(plot: PinePlot): number | null {
  for (let i = plot.values.length - 1; i >= 0; i--) {
    const v = plot.values[i];
    if (v !== null && v !== undefined) {
      return v;
    }
  }
  return null;
}

function shapePath(shape: string | undefined, cx: number, cy: number, r: number) {
  if (shape?.includes("down")) {
    return `M${cx - r},${cy - r * 0.8}L${cx + r},${cy - r * 0.8}L${cx},${cy + r * 0.9}Z`;
  }
  if (shape?.includes("up")) {
    return `M${cx - r},${cy + r * 0.8}L${cx + r},${cy + r * 0.8}L${cx},${cy - r * 0.9}Z`;
  }
  if (shape?.includes("cross") || shape?.includes("xcross")) {
    return `M${cx - r},${cy - r}L${cx + r},${cy + r}M${cx + r},${cy - r}L${cx - r},${cy + r}`;
  }
  if (shape?.includes("square")) {
    return `M${cx - r},${cy - r}h${r * 2}v${r * 2}h${-r * 2}Z`;
  }
  if (shape?.includes("diamond")) {
    return `M${cx},${cy - r}L${cx + r},${cy}L${cx},${cy + r}L${cx - r},${cy}Z`;
  }
  // circle and the rest
  return `M${cx - r},${cy}a${r},${r} 0 1,0 ${r * 2},0a${r},${r} 0 1,0 ${-r * 2},0`;
}

function PlotMarks({ plot, f }: { plot: PinePlot; f: Frame }) {
  const items: ReactNode[] = [];
  switch (plot.style) {
    case "hline": {
      const v = lastValue(plot);
      if (v === null) {
        return null;
      }
      const y = f.y(v);
      return (
        <line
          stroke={plot.color}
          strokeDasharray="4 4"
          strokeOpacity={0.8}
          strokeWidth={1}
          x1={0}
          x2={f.x(f.count - 1) + f.column / 2}
          y1={y}
          y2={y}
        />
      );
    }
    case "background":
      for (let i = 0; i < f.count; i++) {
        const v = plot.values[f.start + i];
        if (v !== null && v !== undefined) {
          items.push(
            <rect
              fill={plot.colors[f.start + i] ?? plot.color}
              height={f.height}
              key={i}
              width={f.column}
              x={f.x(i) - f.column / 2}
              y={0}
            />
          );
        }
      }
      return <g>{items}</g>;
    case "histogram":
    case "columns": {
      const zero = f.y(0);
      const w = Math.max(1, f.column * (plot.style === "columns" ? 0.7 : 0.35));
      for (let i = 0; i < f.count; i++) {
        const v = plot.values[f.start + i];
        if (v === null || v === undefined) {
          continue;
        }
        const y = f.y(v);
        items.push(
          <rect
            fill={plot.colors[f.start + i] ?? plot.color}
            height={Math.max(0.5, Math.abs(zero - y))}
            key={i}
            width={w}
            x={f.x(i) - w / 2}
            y={Math.min(zero, y)}
          />
        );
      }
      return <g>{items}</g>;
    }
    case "shape": {
      const r = Math.max(3, Math.min(6, f.column * 0.35));
      for (let i = 0; i < f.count; i++) {
        const at = f.start + i;
        if (plot.values[at] === null || plot.values[at] === undefined) {
          continue;
        }
        const bar = f.bar?.(i);
        const loc = (plot.location ?? "").toLowerCase();
        let cy: number;
        if (bar && loc.includes("below")) {
          cy = f.y(bar.low) + r * 2.2;
        } else if (bar && loc.includes("above")) {
          cy = f.y(bar.high) - r * 2.2;
        } else if (loc.includes("bottom")) {
          cy = f.height - r * 1.5;
        } else if (loc.includes("top") || !bar) {
          cy = r * 1.5;
        } else {
          cy = f.y(bar.high) - r * 2.2;
        }
        const color = plot.colors[at] ?? plot.color;
        const d = shapePath(plot.shape, f.x(i), cy, r);
        items.push(
          plot.shape?.includes("cross") ? (
            <path d={d} key={i} stroke={color} strokeWidth={1.5} />
          ) : (
            <path d={d} fill={color} key={i} />
          )
        );
      }
      return <g>{items}</g>;
    }
    default: {
      // Line, coloured bar by bar when the script says so
      const varying = plot.colors.some(
        (c, i) => c !== undefined && c !== plot.colors[i - 1] && i > 0
      );
      if (!varying) {
        return (
          <path
            d={segments(plot, f)}
            fill="none"
            stroke={plot.color}
            strokeLinejoin="round"
            strokeWidth={plot.width}
          />
        );
      }
      for (let i = 1; i < f.count; i++) {
        const a = plot.values[f.start + i - 1];
        const b = plot.values[f.start + i];
        if (a === null || b === null || a === undefined || b === undefined) {
          continue;
        }
        items.push(
          <line
            key={i}
            stroke={plot.colors[f.start + i] ?? plot.color}
            strokeLinecap="round"
            strokeWidth={plot.width}
            x1={f.x(i - 1)}
            x2={f.x(i)}
            y1={f.y(a)}
            y2={f.y(b)}
          />
        );
      }
      return <g>{items}</g>;
    }
  }
}

/** Overlay scripts, drawn inside the candle chart. */
export function PineOverlay({ outputs }: { outputs: PineOutput[] }) {
  const { data, viewStart, xScale, yScale, innerWidth, innerHeight, columnWidth } =
    useChart();
  const clipId = `pine-clip-${useId().replace(/:/g, "")}`;
  const overlay = outputs.filter((o) => o.result?.overlay);
  if (overlay.length === 0) {
    return null;
  }
  const f: Frame = {
    start: viewStart ?? 0,
    count: data.length,
    x: (i) => xScale(i) ?? 0,
    y: (v) => yScale(v) ?? 0,
    height: innerHeight,
    column: columnWidth,
    bar: (i) => data[i] as { high: number; low: number } | undefined,
  };
  return (
    <g className="pointer-events-none" clipPath={`url(#${clipId})`}>
      <defs>
        <clipPath id={clipId}>
          <rect height={innerHeight} width={innerWidth} x={0} y={0} />
        </clipPath>
      </defs>
      {overlay.flatMap((o) =>
        (o.result?.plots ?? []).map((p) => (
          <PlotMarks f={f} key={`${o.script.id}:${p.key}`} plot={p} />
        ))
      )}
    </g>
  );
}

/** Legend on the chart: one line per script with its latest values. */
export function PineLegend({
  outputs,
  precision,
}: {
  outputs: PineOutput[];
  precision: number;
}) {
  const overlay = outputs.filter((o) => o.result?.overlay || o.error);
  if (overlay.length === 0) {
    return null;
  }
  return (
    <g className="pointer-events-none select-none" fontSize={10}>
      {overlay.map((o, n) => (
        <text key={o.script.id} x={4} y={14 + n * 13}>
          <tspan fill="var(--fg-muted)">{o.result?.title ?? o.script.name} </tspan>
          {o.error ? (
            <tspan fill="var(--down)">erro</tspan>
          ) : (
            o.result?.plots
              .filter((p) => p.style === "line")
              .map((p) => {
                const v = lastValue(p);
                return (
                  <tspan fill={p.color} key={p.key}>
                    {v === null ? "—" : v.toFixed(precision)}{" "}
                  </tspan>
                );
              })
          )}
        </text>
      ))}
    </g>
  );
}

export interface ChartView {
  start: number;
  count: number;
}

/** A non-overlay script in its own pane under the candles. */
export function PinePane({
  output,
  view,
  width,
  height,
  left,
  right,
}: {
  output: PineOutput;
  view: ChartView | null;
  width: number;
  height: number;
  left: number;
  right: number;
}) {
  const inner = Math.max(0, width - left - right);
  const top = 16;
  const bottom = 4;
  const plotH = Math.max(10, height - top - bottom);
  const plots = output.result?.plots ?? [];

  const frame = useMemo(() => {
    if (!view || view.count === 0) {
      return null;
    }
    let lo = Number.POSITIVE_INFINITY;
    let hi = Number.NEGATIVE_INFINITY;
    for (const p of plots) {
      if (p.style === "background" || p.style === "shape") {
        continue;
      }
      if (p.style === "hline") {
        const v = lastValue(p);
        if (v !== null) {
          lo = Math.min(lo, v);
          hi = Math.max(hi, v);
        }
        continue;
      }
      for (let i = 0; i < view.count; i++) {
        const v = p.values[view.start + i];
        if (v !== null && v !== undefined) {
          lo = Math.min(lo, v);
          hi = Math.max(hi, v);
        }
      }
      if (p.style === "histogram" || p.style === "columns") {
        lo = Math.min(lo, 0);
        hi = Math.max(hi, 0);
      }
    }
    if (!Number.isFinite(lo)) {
      lo = 0;
      hi = 1;
    }
    const pad = (hi - lo || 1) * 0.08;
    lo -= pad;
    hi += pad;
    const column = inner / view.count;
    const padX = column / 2;
    const step = view.count > 1 ? (inner - padX * 2) / (view.count - 1) : 0;
    const f: Frame = {
      start: view.start,
      count: view.count,
      x: (i) => padX + i * step,
      y: (v) => plotH - ((v - lo) / (hi - lo)) * plotH,
      height: plotH,
      column,
    };
    return { f, lo, hi };
  }, [view, plots, inner, plotH]);

  const clipId = `pane-clip-${useId().replace(/:/g, "")}`;
  const digits = frame && Math.abs(frame.hi) < 10 ? 4 : 2;

  return (
    <svg className="block border-t" height={height} width={width}>
      <text className="select-none" fontSize={10} x={left + 4} y={11}>
        <tspan fill="var(--fg-muted)">
          {output.result?.title ?? output.script.name}{" "}
        </tspan>
        {output.error ? (
          <tspan fill="var(--down)">erro: {output.error.message.slice(0, 80)}</tspan>
        ) : (
          plots
            .filter((p) => p.style !== "hline" && p.style !== "background")
            .map((p) => {
              const v = lastValue(p);
              return (
                <tspan fill={p.color} key={p.key}>
                  {v === null ? "—" : v.toFixed(digits)}{" "}
                </tspan>
              );
            })
        )}
      </text>
      {frame ? (
        <>
          <defs>
            <clipPath id={clipId}>
              <rect height={plotH} width={inner} x={0} y={0} />
            </clipPath>
          </defs>
          <g clipPath={`url(#${clipId})`} transform={`translate(${left},${top})`}>
            {plots.map((p) => (
              <PlotMarks f={frame.f} key={p.key} plot={p} />
            ))}
          </g>
          <g className="select-none" fill="var(--fg-muted)" fontSize={10}>
            <text x={left + inner + 6} y={top + 8}>
              {frame.hi.toFixed(digits)}
            </text>
            <text x={left + inner + 6} y={top + plotH}>
              {frame.lo.toFixed(digits)}
            </text>
          </g>
        </>
      ) : null}
    </svg>
  );
}
