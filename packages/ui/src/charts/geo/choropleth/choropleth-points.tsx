"use client";

// Casa Brasa addition to the vendored choropleth: thousands of points in one
// path per colour (markers are one element each, too heavy for 30,000+).
import { memo, useMemo } from "react";
import { useChoroplethStable } from "./choropleth-context";

export interface ChoroplethPointsProps {
  /** [longitude, latitude] of each point. */
  points: readonly [number, number][];
  /** Colour of each point (same order); one path is drawn per colour. */
  colors?: readonly string[];
  /** Fallback colour. Default: var(--foreground) */
  color?: string;
  /** Dot radius in px (kept on screen while zooming). Default: 1.6 */
  radius?: number;
  opacity?: number;
}

/** A zero-length segment: with a round cap it draws a dot of the stroke width. */
const dot = (x: number, y: number) => `M${x.toFixed(2)} ${y.toFixed(2)}h0`;

function ChoroplethPointsLayer({
  points,
  colors,
  color = "var(--foreground)",
  radius = 1.6,
  opacity = 0.85,
}: ChoroplethPointsProps) {
  const { projectPoint } = useChoroplethStable();
  const paths = useMemo(() => {
    const byColor = new Map<string, string[]>();
    points.forEach((p, i) => {
      const xy = projectPoint(p);
      if (!xy) {
        return;
      }
      const c = colors?.[i] ?? color;
      const list = byColor.get(c) ?? [];
      list.push(dot(xy[0], xy[1]));
      byColor.set(c, list);
    });
    return [...byColor.entries()].map(([c, d]) => ({ c, d: d.join("") }));
  }, [points, colors, color, projectPoint]);
  return (
    <g pointerEvents="none">
      {paths.map((p) => (
        // non-scaling stroke: dots keep their size on screen at any zoom
        <path
          d={p.d}
          fill="none"
          key={p.c}
          opacity={opacity}
          stroke={p.c}
          strokeLinecap="round"
          strokeWidth={radius * 2}
          vectorEffect="non-scaling-stroke"
        />
      ))}
    </g>
  );
}

export const ChoroplethPoints = memo(ChoroplethPointsLayer);
ChoroplethPoints.displayName = "ChoroplethPoints";
