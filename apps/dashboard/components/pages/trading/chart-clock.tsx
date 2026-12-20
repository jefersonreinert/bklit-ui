"use client";

import { useEffect, useId, useMemo, useRef, useState } from "react";
import { cn } from "@/lib/utils";
import { FloatingMenu } from "./chart-menus";

/**
 * Analog clock of the chart (adapted from the UIKit's AnalogClock): a small
 * one in the top bar with the time in the chart's timezone; a click opens a
 * large one with the world's market sessions (open / closed, time to the
 * next open or close).
 */

const toRad = (deg: number) => (deg * Math.PI) / 180;
const pt = (cx: number, cy: number, deg: number, r: number) => ({
  x: cx + r * Math.cos(toRad(deg - 90)),
  y: cy + r * Math.sin(toRad(deg - 90)),
});

const zoneOf = (tz: string) =>
  !tz || tz === "Local" ? Intl.DateTimeFormat().resolvedOptions().timeZone : tz;

/** Wall time of `date` in `tz`, as a Date whose local fields are that time. */
function wall(date: Date, tz: string) {
  return new Date(date.toLocaleString("en-US", { timeZone: tz }));
}

function useNow(ms: number) {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const id = setInterval(() => setNow(new Date()), ms);
    return () => clearInterval(id);
  }, [ms]);
  return now;
}

export function AnalogClock({
  timezone,
  size = 160,
  smooth = true,
  ticks = true,
  className,
}: {
  timezone: string;
  size?: number;
  smooth?: boolean;
  ticks?: boolean;
  className?: string;
}) {
  const now = useNow(smooth ? 50 : 1000);
  const t = wall(now, zoneOf(timezone));
  const h = t.getHours() % 12;
  const m = t.getMinutes();
  const s = t.getSeconds();
  const ms = smooth ? now.getMilliseconds() : 0;
  const secDeg = s * 6 + ms * 0.006;
  const minDeg = m * 6 + s * 0.1;
  const hrDeg = h * 30 + m * 0.5;
  const c = size / 2;
  const R = size / 2 - Math.max(1.5, size * 0.04);
  const uid = useId().replace(/:/g, "");
  const marks = useMemo(
    () =>
      Array.from({ length: ticks ? 60 : 12 }, (_, i) => {
        const deg = ticks ? i * 6 : i * 30;
        const hour = ticks ? i % 5 === 0 : true;
        const quarter = ticks ? i % 15 === 0 : i % 3 === 0;
        const inset = quarter ? size * 0.09 : hour ? size * 0.06 : size * 0.025;
        return { a: pt(c, c, deg, R), b: pt(c, c, deg, R - inset), hour, quarter };
      }),
    [c, R, size, ticks]
  );
  const hand = (deg: number, tip: number, half: number, tail: number) => {
    const a = pt(c, c, deg, tip);
    const b = pt(c, c, deg + 90, half);
    const d = pt(c, c, deg + 180, tail);
    const e = pt(c, c, deg - 90, half);
    return `${a.x},${a.y} ${b.x},${b.y} ${d.x},${d.y} ${e.x},${e.y}`;
  };
  const tip = pt(c, c, secDeg, R * 0.82);
  const tail = pt(c, c, secDeg + 180, R * 0.2);
  return (
    <svg
      aria-label={`Relógio: ${t.toLocaleTimeString("pt-BR")}`}
      className={cn("text-foreground", className)}
      height={size}
      viewBox={`0 0 ${size} ${size}`}
      width={size}
    >
      <defs>
        <radialGradient cx="35%" cy="28%" id={`g${uid}`} r="70%">
          <stop offset="0%" stopColor="currentColor" stopOpacity="0.06" />
          <stop offset="100%" stopColor="currentColor" stopOpacity="0.0" />
        </radialGradient>
      </defs>
      <circle cx={c} cy={c} fill="var(--background, transparent)" r={R} stroke="currentColor" strokeOpacity={0.25} strokeWidth={Math.max(1, size * 0.012)} />
      <circle cx={c} cy={c} fill={`url(#g${uid})`} r={R} />
      {marks.map((k, i) => (
        <line
          // biome-ignore lint/suspicious/noArrayIndexKey: fixed dial
          key={i}
          stroke="currentColor"
          strokeOpacity={k.quarter ? 0.85 : k.hour ? 0.5 : 0.2}
          strokeWidth={k.quarter ? size * 0.014 : k.hour ? size * 0.01 : size * 0.005}
          x1={k.a.x}
          x2={k.b.x}
          y1={k.a.y}
          y2={k.b.y}
        />
      ))}
      {size >= 100 ? (
        <text
          dominantBaseline="central"
          fill="currentColor"
          fillOpacity={0.55}
          fontFamily="ui-monospace, monospace"
          fontSize={size * 0.06}
          textAnchor="middle"
          x={c}
          y={c + R * 0.42}
        >
          {t.toLocaleDateString("pt-BR", { weekday: "short", day: "numeric" })}
        </text>
      ) : null}
      <polygon fill="currentColor" points={hand(hrDeg, R * 0.52, size * 0.022, size * 0.06)} />
      <polygon fill="currentColor" points={hand(minDeg, R * 0.76, size * 0.014, size * 0.07)} />
      <line stroke="#d97a3a" strokeLinecap="round" strokeWidth={Math.max(0.8, size * 0.008)} x1={tail.x} x2={tip.x} y1={tail.y} y2={tip.y} />
      <circle cx={c} cy={c} fill="currentColor" r={size * 0.035} />
      <circle cx={c} cy={c} fill="#d97a3a" r={size * 0.018} />
    </svg>
  );
}

/* ------------------------------- Sessions ------------------------------- */

interface Market {
  name: string;
  city: string;
  tz: string;
  /** Minutes after local midnight */
  open: number;
  close: number;
  /** Lunch break (Tokyo, Hong Kong) */
  lunch?: [number, number];
}

const MARKETS: Market[] = [
  // Americas
  { name: "B3", city: "São Paulo", tz: "America/Sao_Paulo", open: 10 * 60, close: 17 * 60 },
  { name: "NYSE · Nasdaq", city: "Nova York", tz: "America/New_York", open: 9 * 60 + 30, close: 16 * 60 },
  { name: "TSX", city: "Toronto", tz: "America/Toronto", open: 9 * 60 + 30, close: 16 * 60 },
  // Europe
  { name: "LSE", city: "Londres", tz: "Europe/London", open: 8 * 60, close: 16 * 60 + 30 },
  { name: "Xetra", city: "Frankfurt", tz: "Europe/Berlin", open: 9 * 60, close: 17 * 60 + 30 },
  { name: "Euronext", city: "Paris · Amsterdã", tz: "Europe/Paris", open: 9 * 60, close: 17 * 60 + 30 },
  { name: "SIX", city: "Zurique", tz: "Europe/Zurich", open: 9 * 60, close: 17 * 60 + 30 },
  // Asia-Pacific
  { name: "NSE · BSE", city: "Mumbai", tz: "Asia/Kolkata", open: 9 * 60 + 15, close: 15 * 60 + 30 },
  { name: "SSE · SZSE", city: "Xangai · Shenzhen", tz: "Asia/Shanghai", open: 9 * 60 + 30, close: 15 * 60, lunch: [11 * 60 + 30, 13 * 60] },
  { name: "HKEX", city: "Hong Kong", tz: "Asia/Hong_Kong", open: 9 * 60 + 30, close: 16 * 60, lunch: [12 * 60, 13 * 60] },
  { name: "TSE", city: "Tóquio", tz: "Asia/Tokyo", open: 9 * 60, close: 15 * 60 + 30, lunch: [11 * 60 + 30, 12 * 60 + 30] },
  { name: "ASX", city: "Sydney", tz: "Australia/Sydney", open: 10 * 60, close: 16 * 60 },
];

function sessionState(m: Market, now: Date) {
  const t = wall(now, m.tz);
  const day = t.getDay();
  const min = t.getHours() * 60 + t.getMinutes();
  const weekday = day >= 1 && day <= 5;
  const inLunch = m.lunch && min >= m.lunch[0] && min < m.lunch[1];
  const open = weekday && min >= m.open && min < m.close && !inLunch;
  let mins: number;
  if (open) {
    mins = (m.lunch && min < m.lunch[0] ? m.lunch[0] : m.close) - min;
  } else if (inLunch && m.lunch) {
    mins = m.lunch[1] - min;
  } else {
    // to the next weekday open
    let days = 0;
    let d = day;
    if (!(weekday && min < m.open)) {
      do {
        days++;
        d = (d + 1) % 7;
      } while (d === 0 || d === 6);
    }
    mins = days * 1440 + m.open - min;
  }
  return { open, lunch: !!inLunch, mins, local: t };
}

/** Forex: Sunday 17:00 to Friday 17:00, New York time. */
function forexOpen(now: Date) {
  const t = wall(now, "America/New_York");
  const d = t.getDay();
  const min = t.getHours() * 60 + t.getMinutes();
  if (d === 6) return false;
  if (d === 0) return min >= 17 * 60;
  if (d === 5) return min < 17 * 60;
  return true;
}

const dur = (mins: number) => {
  const d = Math.floor(mins / 1440);
  const h = Math.floor((mins % 1440) / 60);
  const m = mins % 60;
  return d > 0 ? `${d}d ${h}h` : h > 0 ? `${h}h ${String(m).padStart(2, "0")}m` : `${m}m`;
};

function Sessions({ timezone }: { timezone: string }) {
  const now = useNow(1000);
  const zone = zoneOf(timezone);
  const t = wall(now, zone);
  const fx = forexOpen(now);
  return (
    <div className="p-2">
      <div className="flex items-center gap-4 px-1 pb-3">
        <AnalogClock size={112} timezone={timezone} />
        <div className="min-w-0">
          <div className="font-semibold text-2xl tabular-nums leading-none">
            {t.toLocaleTimeString("pt-BR")}
          </div>
          <div className="mt-1 text-muted-foreground text-xs capitalize">
            {t.toLocaleDateString("pt-BR", { weekday: "long", day: "numeric", month: "long" })}
          </div>
          <div className="mt-0.5 truncate text-[11px] text-muted-foreground/80">{zone.replace(/_/g, " ")}</div>
          <div className={cn("mt-2 inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 font-medium text-[11px]", fx ? "bg-emerald-500/15 text-emerald-600 dark:text-emerald-400" : "bg-muted text-muted-foreground")}>
            <span className={cn("size-1.5 rounded-full", fx ? "bg-emerald-500" : "bg-muted-foreground/60")} />
            Forex {fx ? "aberto" : "fechado (fim de semana)"}
          </div>
        </div>
      </div>
      <div className="max-h-[60vh] overflow-y-auto border-t pt-2">
        <div className="px-1 pb-1 font-medium text-[11px] text-muted-foreground uppercase tracking-wide">
          Bolsas · {MARKETS.filter((m) => sessionState(m, now).open).length} abertas
        </div>
        {MARKETS.map((m) => {
          const s = sessionState(m, now);
          const pctDay = Math.min(1, Math.max(0, (s.local.getHours() * 60 + s.local.getMinutes() - m.open) / (m.close - m.open)));
          return (
            <div className="flex items-center gap-2.5 rounded-lg px-1 py-1.5" key={m.name}>
              <span className={cn("size-2 shrink-0 rounded-full", s.open ? "bg-emerald-500" : s.lunch ? "bg-amber-500" : "bg-muted-foreground/40")} />
              <div className="min-w-0 flex-1">
                <div className="flex items-baseline justify-between gap-2">
                  <span className="truncate font-medium text-[12.5px]">{m.name}</span>
                  <span className="shrink-0 text-[11px] text-muted-foreground tabular-nums">
                    {s.local.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })} · {m.city}
                  </span>
                </div>
                {s.open ? (
                  <div className="mt-1 h-1 overflow-hidden rounded-full bg-muted">
                    <div className="h-full rounded-full bg-emerald-500/70" style={{ width: `${pctDay * 100}%` }} />
                  </div>
                ) : null}
                <div className="text-[10.5px] text-muted-foreground">
                  {s.open ? `aberta · fecha em ${dur(s.mins)}` : s.lunch ? `intervalo · volta em ${dur(s.mins)}` : `fechada · abre em ${dur(s.mins)}`}
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

/** Top bar: small clock + time; click for the sessions panel. */
export function ChartClock({ timezone }: { timezone: string }) {
  const now = useNow(1000);
  const btn = useRef<HTMLButtonElement>(null);
  const [rect, setRect] = useState<DOMRect | null>(null);
  const t = wall(now, zoneOf(timezone));
  const offset = useMemo(() => {
    const part = new Intl.DateTimeFormat("en-US", { timeZone: zoneOf(timezone), timeZoneName: "shortOffset" })
      .formatToParts(now)
      .find((p) => p.type === "timeZoneName")?.value;
    return part?.replace("GMT", "UTC") ?? "";
    // biome-ignore lint/correctness/useExhaustiveDependencies: offset changes at most hourly
  }, [timezone, now.getHours()]);
  return (
    <>
      <button
        className="flex h-8 shrink-0 items-center gap-1.5 rounded-md px-1.5 text-[12px] text-foreground/80 tabular-nums transition-colors hover:bg-foreground/10 hover:text-foreground"
        onClick={() => setRect(rect ? null : (btn.current?.getBoundingClientRect() ?? null))}
        ref={btn}
        title="Relógio e sessões dos mercados"
        type="button"
      >
        <AnalogClock size={20} smooth={false} ticks={false} timezone={timezone} />
        <span className="hidden 2xl:inline">
          {t.toLocaleTimeString("pt-BR")} <span className="text-muted-foreground">{offset}</span>
        </span>
      </button>
      {rect ? (
        <FloatingMenu
          entries={[{ kind: "custom", node: <Sessions timezone={timezone} /> }]}
          onClose={() => setRect(null)}
          where={{ rect, align: "end" }}
          width={320}
        />
      ) : null}
    </>
  );
}
