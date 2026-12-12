"use client";

import { renderPatternPreset, useChartFillStyle } from "@bklitui/ui/charts";
import { type CSSProperties, type ReactNode, useId } from "react";
import type { StockReport } from "@/lib/server/stock-research";
import { cn } from "@/lib/utils";
import { COLOR } from "./fundamentals-ui";

/** Shared fills of the IA tab charts (theme colour + Settings fill style). */

export type Impact = StockReport["news"][number]["impact"];
export interface Paint {
  defs: ReactNode;
  grad: string;
  pat: string;
}

/**
 * News impact in the app's chart look instead of green/red: the theme's
 * dashboard colour (--kpi-1) and the fill style chosen in Settings.
 * Positive = full colour (gradient/solid per the setting), neutral = soft
 * wash, negative = the chosen texture (diagonal lines by default).
 */
export function useImpactPaint(): Paint {
  const fill = useChartFillStyle();
  const uid = useId().replace(/[^a-zA-Z0-9]/g, "");
  const grad = `ai-imp-g-${uid}`;
  const pat = `ai-imp-p-${uid}`;
  const defs = (
    <svg aria-hidden="true" className="absolute size-0 overflow-hidden">
      <defs>
        <linearGradient id={grad} x1="0" x2="0" y1="0" y2="1">
          <stop offset="0%" stopColor={COLOR} stopOpacity={1} />
          <stop
            offset="100%"
            stopColor={COLOR}
            stopOpacity={fill.mode === "gradient" ? 0.5 : 0.9}
          />
        </linearGradient>
        {renderPatternPreset(
          fill.mode === "pattern" ? fill.pattern : "diagonal-up",
          pat,
          { color: COLOR, scale: fill.scale, opacity: 1 }
        )}
      </defs>
    </svg>
  );
  return { defs, grad, pat };
}

export function Swatch({
  impact,
  paint,
  className,
  style,
  title,
}: {
  impact: Impact;
  paint: Paint;
  className?: string;
  style?: CSSProperties;
  title?: string;
}) {
  return (
    <svg aria-hidden="true" className={cn("block", className)} style={style}>
      {title ? <title>{title}</title> : null}
      {impact === "positive" ? (
        <rect fill={`url(#${paint.grad})`} height="100%" width="100%" />
      ) : null}
      {impact === "neutral" ? (
        <rect fill={COLOR} fillOpacity={0.22} height="100%" width="100%" />
      ) : null}
      {impact === "negative" ? (
        <>
          <rect fill={COLOR} fillOpacity={0.08} height="100%" width="100%" />
          <rect fill={`url(#${paint.pat})`} height="100%" width="100%" />
        </>
      ) : null}
    </svg>
  );
}
