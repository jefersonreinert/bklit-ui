"use client";

import {
  renderPatternPreset,
  useChartFillStyle,
  useChartStable,
  useYScale,
} from "@bklitui/ui/charts";
import { type CSSProperties, type ReactNode, useId, useMemo } from "react";
import { SymbolIcon } from "@/components/pages/trading/symbol-icon";
import {
  type GroupStats,
  SENTIMENT_LABEL,
  type Sentiment,
  type Tone,
} from "@/lib/cot/analytics";
import type { CotInstrument } from "@/lib/cot/instruments";
import type { GroupRole } from "@/lib/cot/reports";
import { appLocale } from "@/lib/i18n/locale";
import { Icon, type IconName } from "@/lib/icons";
import { cn } from "@/lib/utils";

/**
 * Shared pieces of the COT screens. Colours come from the app theme: the
 * neutral series ramp (warm browns in beige, greys in light and dark), so
 * the page follows whichever theme is on. Groups are told apart by step
 * and dash pattern, never by hue; areas and bars use the fill the user
 * picked in Configurações → Gráficos (texture, gradient or solid).
 * Long / short words and arrows keep the theme's own success / danger.
 */

export const COT_STYLE = `
.cot-viz{--cot-ink:var(--series-1);--cot-spec:var(--series-1);--cot-real:var(--series-2);--cot-hedge:var(--series-3);--cot-other:var(--series-4);--cot-small:var(--series-5);--cot-long:var(--success);--cot-short:var(--destructive,#d9534f);--cot-warn:var(--warning)}
`;

export function CotStyle() {
  // biome-ignore lint/security/noDangerouslySetInnerHtml: static CSS
  return <style dangerouslySetInnerHTML={{ __html: COT_STYLE }} />;
}

export const ROLE_COLOR: Record<GroupRole, string> = {
  spec: "var(--cot-spec)",
  hedge: "var(--cot-hedge)",
  real: "var(--cot-real)",
  other: "var(--cot-other)",
  small: "var(--cot-small)",
};

/** Dash per role, so neutral lines stay apart (undefined = solid). */
export const ROLE_DASH: Record<GroupRole, string | undefined> = {
  spec: undefined,
  real: "10 4",
  hedge: "5 4",
  other: "2 3",
  small: "1 4",
};

export const ROLE_WIDTH: Record<GroupRole, number> = {
  spec: 2.5,
  real: 1.75,
  hedge: 1.75,
  other: 1.5,
  small: 1.5,
};

/** Legend sample: the group's line, with its step and dash. */
export function RoleLine({ role }: { role: GroupRole }) {
  return (
    <svg aria-hidden className="h-2 w-5 shrink-0" viewBox="0 0 20 8">
      <line
        stroke={ROLE_COLOR[role]}
        strokeDasharray={ROLE_DASH[role]}
        strokeLinecap="round"
        strokeWidth={role === "spec" ? 2.5 : 2}
        x1={1}
        x2={19}
        y1={4}
        y2={4}
      />
    </svg>
  );
}

/**
 * The user's chart fill (Configurações → Gráficos) for one colour: SVG
 * defs plus the layers to paint a path with it.
 */
export function useCotFill(color: string) {
  const style = useChartFillStyle();
  const uid = useId().replace(/[^a-zA-Z0-9]/g, "");
  const pid = `cotp${uid}`;
  const gid = `cotg${uid}`;
  const pattern = style.mode === "pattern";
  const solid = style.mode === "solid";
  const defs = (
    <defs>
      <linearGradient id={gid} x1="0" x2="0" y1="0" y2="1">
        <stop offset="0%" stopColor={color} stopOpacity={solid ? 0.2 : 0.3} />
        <stop offset="100%" stopColor={color} stopOpacity={solid ? 0.2 : 0.03} />
      </linearGradient>
      {pattern
        ? renderPatternPreset(style.pattern, pid, {
            color,
            scale: style.scale,
            opacity: style.opacity,
          })
        : null}
    </defs>
  );
  const paint = (d: string) => (
    <>
      {!pattern || style.tint ? (
        <path d={d} fill={`url(#${gid})`} opacity={pattern ? 0.6 : 1} />
      ) : null}
      {pattern ? <path d={d} fill={`url(#${pid})`} /> : null}
    </>
  );
  return { defs, paint, pid, gid, pattern };
}

/** A box (HTML) filled with the user's texture of `color`. */
export function TextureBox({
  color = "var(--cot-ink)",
  className,
  style,
}: {
  color?: string;
  className?: string;
  style?: CSSProperties;
}) {
  const f = useCotFill(color);
  return (
    <span className={cn("block overflow-hidden", className)} style={style}>
      <svg aria-hidden className="block size-full" preserveAspectRatio="none">
        {f.defs}
        {f.pattern ? null : (
          <rect fill={color} height="100%" opacity={0.28} width="100%" />
        )}
        {f.pattern ? (
          <rect fill={`url(#${f.pid})`} height="100%" width="100%" />
        ) : null}
      </svg>
    </span>
  );
}

/**
 * Inside a bklit LineChart: the area between a series and `base` (zero by
 * default), painted with the user's fill. Put it before the lines.
 */
export function ChartArea({
  dataKey,
  color = "var(--cot-ink)",
  base = 0,
}: {
  dataKey: string;
  color?: string;
  base?: number;
}) {
  const { renderData, xScale, xAccessor } = useChartStable();
  const yScale = useYScale();
  const f = useCotFill(color);
  const d = useMemo(() => {
    const pts: [number, number][] = [];
    for (const row of renderData) {
      const v = Number(row[dataKey]);
      if (Number.isFinite(v)) {
        pts.push([xScale(xAccessor(row)) ?? 0, yScale(v) ?? 0]);
      }
    }
    if (pts.length < 2) {
      return "";
    }
    const y0 = (yScale(base) ?? 0).toFixed(1);
    const line = pts
      .map(([x, y], i) => `${i ? "L" : "M"}${x.toFixed(1)} ${y.toFixed(1)}`)
      .join("");
    const first = pts[0]?.[0] ?? 0;
    const last = pts.at(-1)?.[0] ?? 0;
    return `${line}L${last.toFixed(1)} ${y0}L${first.toFixed(1)} ${y0}Z`;
  }, [renderData, xScale, xAccessor, yScale, dataKey, base]);
  if (!d) {
    return null;
  }
  return (
    <g pointerEvents="none">
      {f.defs}
      {f.paint(d)}
    </g>
  );
}

/** Inside a bklit LineChart: a horizontal band (y1..y2) in the user's fill. */
export function ChartBand({
  y1,
  y2,
  color = "var(--cot-ink)",
}: {
  y1: number;
  y2: number;
  color?: string;
}) {
  const { innerWidth } = useChartStable();
  const yScale = useYScale();
  const f = useCotFill(color);
  const top = Math.min(yScale(y1) ?? 0, yScale(y2) ?? 0);
  const bottom = Math.max(yScale(y1) ?? 0, yScale(y2) ?? 0);
  const d = `M0 ${top}H${innerWidth}V${bottom}H0Z`;
  return (
    <g opacity={0.7} pointerEvents="none">
      {f.defs}
      {f.paint(d)}
    </g>
  );
}

const nf = () => new Intl.NumberFormat(appLocale(), { maximumFractionDigits: 0 });
export const fmtInt = (n: number) => nf().format(n);
export const fmtSigned = (n: number) =>
  `${n > 0 ? "+" : n < 0 ? "−" : ""}${nf().format(Math.abs(n))}`;
export const fmtCompact = (n: number) =>
  new Intl.NumberFormat(appLocale(), {
    notation: "compact",
    maximumFractionDigits: 1,
  }).format(n);
export const fmtPct = (n: number, d = 1) => {
  const r = Number(n.toFixed(d));
  return `${r > 0 ? "+" : r < 0 ? "−" : ""}${Math.abs(r).toFixed(d)}%`;
};
export const fmtDay = (t: number, year = true) =>
  new Date(t).toLocaleDateString(appLocale(), {
    day: "2-digit",
    month: "short",
    ...(year ? { year: "numeric" } : {}),
    timeZone: "UTC",
  });

const SENT_ICON: Record<Sentiment, IconName> = {
  "Strong Bullish": "IconArrowUp",
  Bullish: "IconArrowUpRight",
  Neutral: "IconMinusSmall",
  Bearish: "IconArrowDownLeft",
  "Strong Bearish": "IconArrowDown",
};

export function SentimentPill({
  s,
  size = "sm",
}: {
  s: Sentiment;
  size?: "sm" | "lg";
}) {
  const up = s.includes("Bullish");
  const down = s.includes("Bearish");
  return (
    <span
      className={cn(
        "inline-flex shrink-0 items-center gap-1 rounded-full border font-medium",
        size === "lg" ? "px-3 py-1 text-sm" : "px-2 py-0.5 text-xs",
        up && "border-[var(--cot-long)]/30 bg-[var(--cot-long)]/10",
        down && "border-[var(--cot-short)]/30 bg-[var(--cot-short)]/10",
        !(up || down) && "bg-muted text-muted-foreground"
      )}
    >
      <Icon
        className={cn(
          size === "lg" ? "size-4" : "size-3.5",
          up && "text-[var(--cot-long)]",
          down && "text-[var(--cot-short)]"
        )}
        name={SENT_ICON[s]}
      />
      {SENTIMENT_LABEL[s]}
    </span>
  );
}

/** 0–100 track; the bottom and top 10 % (extremes) are tinted. */
export function IndexMeter({
  value,
  label,
  className,
}: {
  value: number | null;
  label?: string;
  className?: string;
}) {
  if (value === null) {
    return <span className="text-muted-foreground text-xs">—</span>;
  }
  const v = Math.round(value);
  return (
    <div
      className={cn("flex items-center gap-2", className)}
      title={`Índice COT ${v}: 0 = o mais vendido do período, 100 = o mais comprado`}
    >
      <div className="relative h-2 flex-1 rounded-full bg-muted">
        <TextureBox className="absolute inset-y-0 left-0 w-[10%] rounded-l-full" />
        <TextureBox className="absolute inset-y-0 right-0 w-[10%] rounded-r-full" />
        <span
          className="-translate-x-1/2 -translate-y-1/2 absolute top-1/2 size-3.5 rounded-full border-2 border-card bg-foreground shadow-sm"
          style={{ left: `${v}%` }}
        />
      </div>
      <span className="w-7 text-right font-semibold text-xs tabular-nums">
        {v}
      </span>
      {label ? (
        <span className="text-[11px] text-muted-foreground">{label}</span>
      ) : null}
    </div>
  );
}

/**
 * Net ÷ open interest, from the centre: right = long (solid ink), left =
 * short (the user's texture), so the side never depends on colour.
 */
export function DivergingBar({ pct, max = 50 }: { pct: number; max?: number }) {
  const w = (Math.min(Math.abs(pct), max) / max) * 50;
  const side =
    pct >= 0 ? { left: "calc(50% + 1px)" } : { right: "calc(50% + 1px)" };
  return (
    <div className="flex items-center gap-2">
      <div className="relative h-2.5 flex-1">
        <div className="absolute inset-y-0 left-1/2 w-px bg-border" />
        {pct >= 0 ? (
          <div
            className="absolute inset-y-0 rounded-[3px] bg-[var(--cot-ink)]"
            style={{ width: `${w}%`, ...side }}
          />
        ) : (
          <TextureBox
            className="absolute inset-y-0 rounded-[3px] ring-1 ring-[var(--cot-ink)]/50 ring-inset"
            style={{ width: `${w}%`, ...side }}
          />
        )}
      </div>
      <span className="w-12 text-right text-xs tabular-nums">{fmtPct(pct)}</span>
    </div>
  );
}

/** Long (solid) and short (textured) contracts of a group, with numbers. */
export function LongShortBar({ g }: { g: GroupStats }) {
  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex h-2.5 gap-0.5 overflow-hidden rounded-full">
        <div
          className="rounded-l-full bg-[var(--cot-ink)]"
          style={{ width: `${g.longPct}%` }}
        />
        <TextureBox className="flex-1 rounded-r-full ring-1 ring-[var(--cot-ink)]/40 ring-inset" />
      </div>
      <div className="flex justify-between text-[11px] text-muted-foreground tabular-nums">
        <span>
          <b className="font-medium text-foreground">{Math.round(g.longPct)}%</b>{" "}
          compra · {fmtCompact(g.long)}
        </span>
        <span>
          {fmtCompact(g.short)} · venda{" "}
          <b className="font-medium text-foreground">
            {Math.round(100 - g.longPct)}%
          </b>
        </span>
      </div>
    </div>
  );
}

export function Sparkline({
  values,
  color = "var(--cot-ink)",
  className,
}: {
  values: number[];
  color?: string;
  className?: string;
}) {
  const f = useCotFill(color);
  if (values.length < 3) {
    return <div className={className} />;
  }
  const min = Math.min(0, ...values);
  const max = Math.max(0, ...values);
  const span = max - min || 1;
  const w = 120;
  const h = 32;
  const y = (v: number) => h - ((v - min) / span) * h;
  const d = values
    .map(
      (v, i) =>
        `${i ? "L" : "M"}${((i / (values.length - 1)) * w).toFixed(2)},${y(v).toFixed(2)}`
    )
    .join(" ");
  const zero = y(0).toFixed(2);
  return (
    <svg
      aria-hidden
      className={cn("overflow-visible", className)}
      preserveAspectRatio="none"
      viewBox={`0 0 ${w} ${h}`}
    >
      {f.defs}
      {f.paint(`${d} L${w},${zero} L0,${zero} Z`)}
      <line
        stroke="currentColor"
        strokeDasharray="2 3"
        strokeOpacity={0.25}
        vectorEffect="non-scaling-stroke"
        x1={0}
        x2={w}
        y1={y(0)}
        y2={y(0)}
      />
      <path
        d={d}
        fill="none"
        stroke={color}
        strokeLinejoin="round"
        strokeWidth={1.75}
        vectorEffect="non-scaling-stroke"
      />
    </svg>
  );
}

export function MarketIcon({
  inst,
  className,
}: {
  inst: CotInstrument;
  className?: string;
}) {
  return (
    <SymbolIcon
      className={cn("size-9", className)}
      label={inst.ticker}
      symbol={inst.yahoo}
    />
  );
}

const TONE_ICON: Record<Tone, IconName> = {
  up: "IconArrowUpRight",
  down: "IconArrowDownLeft",
  neutral: "IconMinusSmall",
  warn: "IconTarget",
};

export function ToneIcon({ tone }: { tone: Tone }) {
  return (
    <span
      className={cn(
        "flex size-7 shrink-0 items-center justify-center rounded-full",
        tone === "up" && "bg-[var(--cot-long)]/12 text-[var(--cot-long)]",
        tone === "down" && "bg-[var(--cot-short)]/12 text-[var(--cot-short)]",
        tone === "warn" && "bg-[var(--cot-warn)]/15 text-[var(--cot-warn)]",
        tone === "neutral" && "bg-muted text-muted-foreground"
      )}
    >
      <Icon className="size-4" name={TONE_ICON[tone]} />
    </span>
  );
}

export function SourceBadge({
  source,
  stale,
}: {
  source: "plataforma" | "cftc";
  stale: boolean;
}) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs",
        stale ? "border-[var(--cot-warn)]/50" : "text-muted-foreground"
      )}
      title={
        source === "plataforma"
          ? "Dados guardados na sua plataforma (Convex), atualizados pela CFTC toda semana"
          : "Lido agora direto da CFTC"
      }
    >
      <span
        className={cn(
          "size-1.5 rounded-full",
          stale ? "bg-[var(--cot-warn)]" : "bg-[var(--cot-long)]"
        )}
      />
      {stale
        ? "CFTC fora do ar · cópia da plataforma"
        : source === "plataforma"
          ? "Salvo na plataforma"
          : "Direto da CFTC"}
    </span>
  );
}

export function Panel({
  title,
  aside,
  children,
  className,
}: {
  title?: ReactNode;
  aside?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section className={cn("rounded-2xl border bg-card p-4 md:p-5", className)}>
      {title || aside ? (
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          {title ? <h2 className="font-semibold text-base">{title}</h2> : <span />}
          {aside}
        </div>
      ) : null}
      {children}
    </section>
  );
}

/** When the next report comes out (Friday 15:30 New York), local time. */
export function nextRelease(now = new Date()) {
  const d = new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), 20, 30)
  );
  while (d.getUTCDay() !== 5 || d.getTime() <= now.getTime()) {
    d.setUTCDate(d.getUTCDate() + 1);
  }
  return d.toLocaleString(appLocale(), {
    weekday: "short",
    day: "2-digit",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });
}
