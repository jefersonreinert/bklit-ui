"use client";

import {
  DEFAULT_CHART_FILL_STYLE,
  renderPatternPreset,
} from "@bklitui/ui/charts";
import { useId } from "react";
import { usePreferences } from "@/lib/preferences";
import type { ChartFillPrefs } from "@/lib/preferences-fonts";
import { cn } from "@/lib/utils";

/**
 * How today is marked on calendars: the look chosen in Configurações →
 * Calendário (a texture, a flat colour or a gradient), or, left on
 * "Como os gráficos", the same fill as the charts.
 */
export function useCalendarFill(): ChartFillPrefs {
  const prefs = usePreferences();
  const own = prefs.calendarFill;
  const base = own && own.mode !== "default" ? own : prefs.chartFill;
  return {
    mode: base?.mode ?? DEFAULT_CHART_FILL_STYLE.mode,
    pattern: base?.pattern ?? DEFAULT_CHART_FILL_STYLE.pattern,
    scale: base?.scale ?? DEFAULT_CHART_FILL_STYLE.scale,
    opacity: base?.opacity ?? DEFAULT_CHART_FILL_STYLE.opacity,
    tint: base?.tint ?? DEFAULT_CHART_FILL_STYLE.tint,
  };
}

/** Whether text on the mark should use the background colour. */
export const solidFill = (f: ChartFillPrefs) =>
  f.mode === "solid" || f.mode === "default";

/**
 * Fills its (relative) parent with the calendar look, in the chart colour:
 * a square that follows the theme, the corner radius and the texture.
 */
export function DayFill({
  fill,
  className,
}: {
  fill: ChartFillPrefs;
  className?: string;
}) {
  const id = `day-fill-${useId().replace(/:/g, "")}`;
  const box = cn(
    "pointer-events-none absolute inset-0 rounded-[inherit]",
    className
  );
  if (fill.mode === "pattern") {
    return (
      <svg aria-hidden="true" className={box} preserveAspectRatio="none">
        {fill.tint ? (
          <defs>
            <linearGradient id={`${id}-wash`} x1="0" x2="0" y1="0" y2="1">
              <stop offset="0%" stopColor="var(--chart-1)" stopOpacity="0.28" />
              <stop
                offset="100%"
                stopColor="var(--chart-1)"
                stopOpacity="0.06"
              />
            </linearGradient>
          </defs>
        ) : null}
        {renderPatternPreset(fill.pattern as never, id, {
          color: "var(--chart-1)",
          scale: fill.scale,
          opacity: fill.opacity,
        })}
        {fill.tint ? (
          <rect fill={`url(#${id}-wash)`} height="100%" width="100%" />
        ) : null}
        <rect fill={`url(#${id})`} height="100%" width="100%" />
      </svg>
    );
  }
  if (fill.mode === "gradient") {
    return (
      <span
        aria-hidden="true"
        className={box}
        style={{
          background:
            "linear-gradient(to bottom, color-mix(in oklab, var(--chart-1) 85%, transparent), color-mix(in oklab, var(--chart-1) 15%, transparent))",
        }}
      />
    );
  }
  return (
    <span
      aria-hidden="true"
      className={box}
      style={{ background: "var(--chart-1)" }}
    />
  );
}
