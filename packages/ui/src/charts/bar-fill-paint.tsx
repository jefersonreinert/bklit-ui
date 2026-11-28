"use client";

import { type ReactNode, useId } from "react";
import { useChartFillStyle } from "./chart-fill-style";
import { renderPatternPreset } from "./pattern-preset";

/**
 * Paint for a bar series under the app-wide fill style: the fill to use and
 * the `<defs>` it needs. A plain-colour fill follows the style; a url() fill
 * follows it only when its colour is named in `stroke`.
 */
export function useBarFillPaint(
  dataKey: string,
  fill: string,
  stroke: string | undefined,
  follow = true
): { paint: string; defs: ReactNode } {
  const style = useChartFillStyle();
  const uid = useId().replace(/:/g, "");
  let color: string | null = null;
  if (!fill.startsWith("url(")) {
    color = fill;
  } else if (stroke && !stroke.startsWith("url(")) {
    color = stroke;
  }
  if (!follow || style.mode === "default" || color === null) {
    return { paint: fill, defs: null };
  }
  const id = `bar-paint-${dataKey}-${uid}`;
  if (style.mode === "solid") {
    return { paint: color, defs: null };
  }
  if (style.mode === "gradient") {
    return {
      paint: `url(#${id})`,
      defs: (
        <defs>
          <linearGradient id={id} x1="0" x2="0" y1="0" y2="1">
            <stop offset="0%" stopColor={color} stopOpacity={1} />
            <stop offset="100%" stopColor={color} stopOpacity={0.35} />
          </linearGradient>
        </defs>
      ),
    };
  }
  return {
    paint: `url(#${id})`,
    defs: renderPatternPreset(style.pattern, id, {
      color,
      scale: style.scale,
      opacity: style.opacity,
      tileBackground: style.tint
        ? `color-mix(in oklch, ${color} 22%, transparent)`
        : undefined,
    }),
  };
}
