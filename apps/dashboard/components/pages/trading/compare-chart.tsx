"use client";

import { renderPatternPreset, useChartFillStyle } from "@bklitui/ui/charts";
import {
  type PointerEvent,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type WheelEvent,
} from "react";
import { appLocale } from "@/lib/i18n/locale";
import type { CompareRow } from "@/lib/markets/compare";
import { cn } from "@/lib/utils";

/**
 * Relative-performance chart of the "Comparar" card, drawn in real pixels
 * like the range chart: thin lines, the main asset's area in the chart
 * fill chosen in Settings (gradient / solid / pattern), and TradingView-like
 * controls — wheel / pinch to zoom, drag to pan, drag the Y axis to stretch
 * it, drag the X axis to zoom in time, double-tap an axis (or ⟲) to reset.
 */

export interface CompareLine {
  symbol: string;
  label: string;
  color: string;
}

const H = 260;
const PAD_TOP = 14;
const PAD_BOTTOM = 26;
const AXIS_W = 46;
const MIN_SPAN = 5;
/** Opacity at the top of the area per fill mode (same as the range chart). */
const AREA_TOP = { default: 0.2, gradient: 0.3, solid: 0.14, pattern: 0.18 };

type Drag =
  | { kind: "pan"; x0: number; start: number; end: number }
  | { kind: "y"; y0: number; lo: number; hi: number }
  | { kind: "x"; x0: number; start: number; end: number }
  | { kind: "pinch"; d0: number; start: number; end: number; mid: number };

function pctLabel(v: number) {
  if (Math.abs(v) < 0.05) {
    return "0%";
  }
  const d = Math.abs(v) < 10 ? 1 : 0;
  return `${v > 0 ? "+" : ""}${v.toLocaleString(appLocale(), { maximumFractionDigits: d })}%`;
}

function niceTicks(lo: number, hi: number, n = 5) {
  const span = hi - lo || 1;
  const raw = span / n;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const step =
    [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= raw) ?? raw;
  const out: number[] = [];
  for (let v = Math.ceil(lo / step) * step; v <= hi; v += step) {
    out.push(Math.round(v * 100) / 100);
  }
  return out;
}

const dateLabel = (d: Date, long: boolean) =>
  d.toLocaleDateString(
    appLocale(),
    long
      ? { month: "short", year: "2-digit" }
      : { day: "numeric", month: "short" }
  );

function useWidth() {
  const box = useRef<HTMLDivElement>(null);
  const [w, setW] = useState(600);
  useEffect(() => {
    const el = box.current;
    if (!el) {
      return;
    }
    const ro = new ResizeObserver(([e]) => {
      if (e && e.contentRect.width > 0) {
        setW(Math.round(e.contentRect.width));
      }
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return { box, w };
}

export function CompareChart({
  rows,
  lines,
  main,
}: {
  rows: CompareRow[];
  lines: CompareLine[];
  main: string;
}) {
  const uid = useId().replace(/:/g, "");
  const fill = useChartFillStyle();
  const { box, w: W } = useWidth();
  const n = rows.length;
  const last = Math.max(1, n - 1);
  // Visible window in row indices (fractional while zooming)
  const [win, setWin] = useState<[number, number]>([0, last]);
  const [yManual, setYManual] = useState<[number, number] | null>(null);
  const [hover, setHover] = useState<number | null>(null);
  const drag = useRef<Drag | null>(null);
  const pointers = useRef(new Map<number, number>());

  // New data (range or assets changed): show all of it again
  useEffect(() => {
    setWin([0, Math.max(1, rows.length - 1)]);
    setYManual(null);
  }, [rows]);

  const plotW = W - AXIS_W;
  const plotH = H - PAD_TOP - PAD_BOTTOM;
  const [start, end] = win;
  const x = (i: number) => ((i - start) / (end - start || 1)) * plotW;
  const toIndex = (px: number) => start + (px / plotW) * (end - start);

  const auto = useMemo(() => {
    let lo = 0;
    let hi = 0;
    const a = Math.max(0, Math.floor(start));
    const b = Math.min(n - 1, Math.ceil(end));
    for (let i = a; i <= b; i++) {
      for (const l of lines) {
        const v = Number(rows[i]?.[l.symbol] ?? 0);
        lo = Math.min(lo, v);
        hi = Math.max(hi, v);
      }
    }
    const pad = (hi - lo) * 0.08 || 1;
    return [lo - pad, hi + pad] as [number, number];
  }, [rows, lines, start, end, n]);
  const [lo, hi] = yManual ?? auto;
  const y = (v: number) => PAD_TOP + (1 - (v - lo) / (hi - lo || 1)) * plotH;

  // Cheap (≤ a few thousand points): recomputed with every view change
  const paths = (() => {
    const a = Math.max(0, Math.floor(start) - 1);
    const b = Math.min(n - 1, Math.ceil(end) + 1);
    return lines.map((l) => {
      let d = "";
      for (let i = a; i <= b; i++) {
        const v = Number(rows[i]?.[l.symbol] ?? 0);
        d += `${i === a ? "M" : "L"}${x(i).toFixed(1)} ${y(v).toFixed(1)}`;
      }
      const area = `${d}L${x(b).toFixed(1)} ${H - PAD_BOTTOM}L${x(a).toFixed(1)} ${H - PAD_BOTTOM}Z`;
      return { ...l, d, area };
    });
  })();

  /** Keep a window inside the data with at least MIN_SPAN rows. */
  const clampWin = (s: number, e: number): [number, number] => {
    let span = Math.max(Math.min(MIN_SPAN, last), Math.min(last, e - s));
    let a = s;
    if (a < 0) {
      a = 0;
    }
    if (a + span > last) {
      a = Math.max(0, last - span);
      span = Math.min(span, last);
    }
    return [a, a + span];
  };

  const zoomAt = (factor: number, anchorPx: number) => {
    const anchor = toIndex(anchorPx);
    setWin(
      clampWin(
        anchor - (anchor - start) * factor,
        anchor + (end - anchor) * factor
      )
    );
  };

  const local = (e: PointerEvent | WheelEvent, el: Element) => {
    const r = el.getBoundingClientRect();
    return {
      px: ((e.clientX - r.left) / r.width) * W,
      py: ((e.clientY - r.top) / r.height) * H,
    };
  };

  const onWheel = (e: WheelEvent<SVGSVGElement>) => {
    const { px } = local(e, e.currentTarget);
    if (px > plotW) {
      // Over the Y axis: stretch / squeeze it
      const f = e.deltaY > 0 ? 1.1 : 1 / 1.1;
      const mid = (lo + hi) / 2;
      setYManual([mid - ((hi - lo) / 2) * f, mid + ((hi - lo) / 2) * f]);
      return;
    }
    zoomAt(e.deltaY > 0 ? 1.15 : 1 / 1.15, px);
  };

  const onDown = (e: PointerEvent<SVGSVGElement>) => {
    const { px, py } = local(e, e.currentTarget);
    e.currentTarget.setPointerCapture(e.pointerId);
    pointers.current.set(e.pointerId, px);
    if (pointers.current.size === 2) {
      const [a = 0, b = 0] = [...pointers.current.values()];
      drag.current = {
        kind: "pinch",
        d0: Math.abs(a - b) || 1,
        start,
        end,
        mid: toIndex((a + b) / 2),
      };
      setHover(null);
      return;
    }
    if (px > plotW) {
      drag.current = { kind: "y", y0: py, lo, hi };
    } else if (py > H - PAD_BOTTOM) {
      drag.current = { kind: "x", x0: px, start, end };
    } else {
      drag.current = { kind: "pan", x0: px, start, end };
      setHover(Math.round(Math.max(0, Math.min(last, toIndex(px)))));
    }
  };

  const onMove = (e: PointerEvent<SVGSVGElement>) => {
    const { px, py } = local(e, e.currentTarget);
    if (pointers.current.has(e.pointerId)) {
      pointers.current.set(e.pointerId, px);
    }
    const d = drag.current;
    if (!d) {
      if (e.pointerType === "mouse" && px < plotW && py < H - PAD_BOTTOM) {
        setHover(Math.round(Math.max(0, Math.min(last, toIndex(px)))));
      }
      return;
    }
    if (d.kind === "pinch") {
      const [a = 0, b = 0] = [...pointers.current.values()];
      const f = d.d0 / (Math.abs(a - b) || 1);
      setWin(
        clampWin(d.mid - (d.mid - d.start) * f, d.mid + (d.end - d.mid) * f)
      );
    } else if (d.kind === "y") {
      // Drag down = squeeze (zoom out), up = stretch (zoom in)
      const f = Math.exp((py - d.y0) / 120);
      const mid = (d.lo + d.hi) / 2;
      setYManual([
        mid - ((d.hi - d.lo) / 2) * f,
        mid + ((d.hi - d.lo) / 2) * f,
      ]);
    } else if (d.kind === "x") {
      // Drag left = zoom out, right = zoom in, anchored at the right edge
      const f = Math.exp((d.x0 - px) / 160);
      setWin(clampWin(d.end - (d.end - d.start) * f, d.end));
    } else {
      const shift = ((d.x0 - px) / plotW) * (d.end - d.start);
      setWin(clampWin(d.start + shift, d.end + shift));
      if (Math.abs(d.x0 - px) > 6) {
        setHover(null);
      }
    }
  };

  const onUp = (e: PointerEvent<SVGSVGElement>) => {
    pointers.current.delete(e.pointerId);
    if (pointers.current.size === 0) {
      drag.current = null;
    }
  };

  const reset = () => {
    setWin([0, last]);
    setYManual(null);
  };
  const zoomed = yManual !== null || start > 0.01 || end < last - 0.01;

  if (n < 2) {
    return null;
  }
  const at = hover == null ? null : rows[hover];
  const yTicks = niceTicks(lo, hi);
  const spanDays = (end - start) * 1.0;
  const xTicks = [0.08, 0.36, 0.64, 0.92].map((f) => {
    const i = Math.round(start + f * (end - start));
    const r = rows[Math.max(0, Math.min(n - 1, i))];
    return { px: x(i), text: r ? dateLabel(r.date, spanDays > 200) : "" };
  });
  const mainLine = paths.find((p) => p.symbol === main);
  const mainColor = mainLine?.color ?? "var(--kpi-1)";
  const grad = `cc-grad-${uid}`;
  const pat = `cc-pat-${uid}`;
  const clip = `cc-clip-${uid}`;
  const pattern = fill.mode === "pattern";

  return (
    <div className="relative select-none" ref={box}>
      <div className="pointer-events-none absolute top-0 left-1 z-10 flex min-h-5 flex-wrap gap-x-2 text-[11px]">
        {at ? (
          <>
            <span className="text-muted-foreground">
              {at.date.toLocaleDateString(appLocale(), {
                day: "numeric",
                month: "short",
                year: "numeric",
              })}
            </span>
            {lines.map((l) => (
              <span
                className="tabular-nums"
                key={l.symbol}
                style={{ color: l.color }}
              >
                {l.label} {pctLabel(Number(at[l.symbol] ?? 0))}
              </span>
            ))}
          </>
        ) : null}
      </div>
      {/* biome-ignore lint/a11y/noNoninteractiveElementInteractions: chart gestures (zoom, pan, axis drag); buttons below do the same */}
      <svg
        aria-label="Comparação de desempenho"
        className="h-[260px] w-full touch-none"
        onDoubleClick={reset}
        onPointerCancel={onUp}
        onPointerDown={onDown}
        onPointerLeave={(e) => {
          if (e.pointerType === "mouse") {
            setHover(null);
          }
        }}
        onPointerMove={onMove}
        onPointerUp={onUp}
        onWheel={onWheel}
        role="application"
        viewBox={`0 0 ${W} ${H}`}
      >
        <defs>
          <clipPath id={clip}>
            <rect height={H - PAD_BOTTOM} width={plotW} x={0} y={0} />
          </clipPath>
          <linearGradient id={grad} x1="0" x2="0" y1="0" y2="1">
            <stop
              offset="0%"
              stopColor={mainColor}
              stopOpacity={AREA_TOP[fill.mode]}
            />
            <stop
              offset="100%"
              stopColor={mainColor}
              stopOpacity={fill.mode === "solid" ? AREA_TOP.solid : 0}
            />
          </linearGradient>
        </defs>
        {pattern
          ? renderPatternPreset(fill.pattern, pat, {
              color: mainColor,
              scale: fill.scale,
              opacity: fill.opacity,
            })
          : null}
        {yTicks.map((v) => (
          <g key={v}>
            <line
              stroke="currentColor"
              strokeDasharray={v === 0 ? undefined : "3 5"}
              strokeOpacity={v === 0 ? 0.35 : 0.12}
              x1={0}
              x2={plotW}
              y1={y(v)}
              y2={y(v)}
            />
            <text
              className="fill-muted-foreground text-[11px] tabular-nums"
              x={plotW + 6}
              y={y(v) + 4}
            >
              {pctLabel(v)}
            </text>
          </g>
        ))}
        <g clipPath={`url(#${clip})`}>
          {mainLine ? (
            <>
              {pattern && !fill.tint ? null : (
                <path d={mainLine.area} fill={`url(#${grad})`} />
              )}
              {pattern ? (
                <path d={mainLine.area} fill={`url(#${pat})`} />
              ) : null}
            </>
          ) : null}
          {paths
            .filter((p) => p.symbol !== main)
            .map((p) => (
              <path
                d={p.d}
                fill="none"
                key={p.symbol}
                stroke={p.color}
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth={1.1}
              />
            ))}
          {mainLine ? (
            <path
              d={mainLine.d}
              fill="none"
              stroke={mainLine.color}
              strokeLinecap="round"
              strokeLinejoin="round"
              strokeWidth={1.5}
            />
          ) : null}
          {hover == null ? null : (
            <>
              <line
                stroke="currentColor"
                strokeOpacity="0.35"
                x1={x(hover)}
                x2={x(hover)}
                y1={PAD_TOP}
                y2={H - PAD_BOTTOM}
              />
              {lines.map((l) => (
                <circle
                  cx={x(hover)}
                  cy={y(Number(rows[hover]?.[l.symbol] ?? 0))}
                  fill={l.color}
                  key={l.symbol}
                  r={3}
                />
              ))}
            </>
          )}
        </g>
        {/* Axis hit areas: drag to scale */}
        <rect
          className="cursor-ns-resize"
          fill="transparent"
          height={H - PAD_BOTTOM}
          width={AXIS_W}
          x={plotW}
          y={0}
        />
        <rect
          className="cursor-ew-resize"
          fill="transparent"
          height={PAD_BOTTOM}
          width={plotW}
          x={0}
          y={H - PAD_BOTTOM}
        />
        {xTicks.map((t, i) => (
          <text
            className="fill-muted-foreground text-[11px]"
            // biome-ignore lint/suspicious/noArrayIndexKey: four fixed ticks
            key={i}
            textAnchor="middle"
            x={t.px}
            y={H - 8}
          >
            {t.text}
          </text>
        ))}
      </svg>
      <div className="mt-1 flex items-center gap-2">
        <p className="flex-1 text-[11px] text-muted-foreground leading-snug">
          Arraste para mover · pinça ou roda para zoom · arraste o eixo à
          direita (vertical) ou as datas (tempo) · toque duplo volta ao normal.
        </p>
        {(
          [
            ["−", "Afastar", () => zoomAt(1.4, plotW / 2)],
            ["+", "Aproximar", () => zoomAt(1 / 1.4, plotW / 2)],
          ] as const
        ).map(([t, label, run]) => (
          <button
            aria-label={label}
            className="flex size-8 shrink-0 items-center justify-center rounded-full border bg-background text-base shadow-sm"
            key={label}
            onClick={run}
            type="button"
          >
            {t}
          </button>
        ))}
        <button
          aria-label="Ajustar tudo"
          className={cn(
            "flex size-8 shrink-0 items-center justify-center rounded-full border bg-background text-sm shadow-sm",
            !zoomed && "opacity-40"
          )}
          disabled={!zoomed}
          onClick={reset}
          type="button"
        >
          ⟲
        </button>
      </div>
    </div>
  );
}
