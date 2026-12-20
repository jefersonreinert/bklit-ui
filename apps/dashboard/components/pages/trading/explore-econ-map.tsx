"use client";

import { renderPatternPreset, useChartFillStyle } from "@bklitui/ui/charts";
import {
  ChoroplethChart,
  type ChoroplethFeature,
  ChoroplethFeatureComponent,
  ChoroplethGraticule,
  ChoroplethMarker,
  ChoroplethTooltip,
  useChoropleth,
  useChoroplethCamera,
  useChoroplethZoom,
  useWorldDataStandalone,
} from "@bklitui/ui/charts/geo";
import { useEffect, useMemo, useRef, useState } from "react";
import { Spinner } from "@/components/ui/spinner";
import {
  addDays,
  type EconEvent,
  IMPACT_LABEL,
  useCalendar,
  weekStart,
} from "@/lib/markets/calendar";
import { cn } from "@/lib/utils";
import { CENTERS } from "../markets/econ-globe";
import { RegionIcon } from "./symbol-icon";

/**
 * Explore → Calendário econômico, under the event list: the bklit
 * choropleth with every country shaded by how much its currency moves the
 * calendar (events weighted by impact), a marker on each financial center,
 * a tooltip with the country's next releases, and currency chips that fly
 * the camera there and list its events.
 */

/** Countries on the map (world-countries topojson names) per currency. */
const COUNTRIES: Record<string, string[]> = {
  USD: ["United States of America"],
  EUR: [
    "Germany",
    "France",
    "Italy",
    "Spain",
    "Netherlands",
    "Belgium",
    "Austria",
    "Portugal",
    "Ireland",
    "Finland",
    "Greece",
    "Slovakia",
    "Slovenia",
    "Estonia",
    "Latvia",
    "Lithuania",
    "Luxembourg",
    "Cyprus",
    "Malta",
    "Croatia",
  ],
  GBP: ["United Kingdom"],
  JPY: ["Japan"],
  CNY: ["China"],
  BRL: ["Brazil"],
  CAD: ["Canada"],
  AUD: ["Australia"],
  NZD: ["New Zealand"],
  CHF: ["Switzerland"],
  MXN: ["Mexico"],
  INR: ["India"],
  KRW: ["South Korea"],
  ZAR: ["South Africa"],
  RUB: ["Russia"],
  TRY: ["Turkey"],
  SEK: ["Sweden"],
  NOK: ["Norway"],
  ARS: ["Argentina"],
  MYR: ["Malaysia"],
  IDR: ["Indonesia"],
  CZK: ["Czech Republic"],
  PLN: ["Poland"],
  DKK: ["Denmark"],
  PEN: ["Peru"],
  RON: ["Romania"],
  THB: ["Thailand"],
  HUF: ["Hungary"],
  COP: ["Colombia"],
  ILS: ["Israel"],
  SAR: ["Saudi Arabia"],
  BWP: ["Botswana"],
  NGN: ["Nigeria"],
  TWD: ["Taiwan"],
  EGP: ["Egypt"],
  MWK: ["Malawi"],
  CLP: ["Chile"],
  GHS: ["Ghana"],
  OMR: ["Oman"],
  PHP: ["Philippines"],
  AOA: ["Angola"],
  UAH: ["Ukraine"],
  AED: ["United Arab Emirates"],
  KES: ["Kenya"],
  PKR: ["Pakistan"],
  VND: ["Vietnam"],
};

/** Financial centers [lat, lng]: the calendar globe's, plus more markets. */
const CITY: Record<string, { city: string; at: [number, number] }> = {
  ...CENTERS,
  ARS: { city: "Buenos Aires", at: [-34.6, -58.38] },
  MYR: { city: "Kuala Lumpur", at: [3.14, 101.69] },
  IDR: { city: "Jacarta", at: [-6.2, 106.85] },
  CZK: { city: "Praga", at: [50.08, 14.44] },
  PLN: { city: "Varsóvia", at: [52.23, 21.01] },
  DKK: { city: "Copenhague", at: [55.68, 12.57] },
  PEN: { city: "Lima", at: [-12.05, -77.04] },
  RON: { city: "Bucareste", at: [44.43, 26.1] },
  THB: { city: "Bangkok", at: [13.76, 100.5] },
  HUF: { city: "Budapeste", at: [47.5, 19.04] },
  COP: { city: "Bogotá", at: [4.71, -74.07] },
  ILS: { city: "Tel Aviv", at: [32.09, 34.78] },
  SAR: { city: "Riad", at: [24.71, 46.68] },
  BWP: { city: "Gaborone", at: [-24.63, 25.92] },
  NGN: { city: "Lagos", at: [6.52, 3.38] },
  TWD: { city: "Taipé", at: [25.03, 121.57] },
  EGP: { city: "Cairo", at: [30.04, 31.24] },
  MWK: { city: "Lilongwe", at: [-13.96, 33.79] },
  CLP: { city: "Santiago", at: [-33.45, -70.67] },
  GHS: { city: "Acra", at: [5.6, -0.19] },
  OMR: { city: "Mascate", at: [23.59, 58.41] },
  PHP: { city: "Manila", at: [14.6, 120.98] },
  AOA: { city: "Luanda", at: [-8.84, 13.23] },
  UAH: { city: "Kiev", at: [50.45, 30.52] },
  AED: { city: "Dubai", at: [25.2, 55.27] },
  KES: { city: "Nairóbi", at: [-1.29, 36.82] },
  PKR: { city: "Karachi", at: [24.86, 67.0] },
  VND: { city: "Hanói", at: [21.03, 105.85] },
};

const CURRENCY_OF = new Map(
  Object.entries(COUNTRIES).flatMap(([cur, names]) =>
    names.map((n) => [n, cur] as const)
  )
);

const WEIGHT: Record<string, number> = { high: 3, medium: 2, low: 1 };
/** Empty regions, then four steps of the theme's chart scale. */
const EMPTY = "var(--chart-scale-01)";
const SCALE = [2, 3, 4, 5].map((n) => `var(--chart-scale-0${n})`);

type Range = "today" | "week";

/** Releases listed under the map for the picked currency. */
const LIST_MAX = 12;
const BASE = process.env.NEXT_PUBLIC_BASE_PATH ?? "";

interface CurrencyStats {
  currency: string;
  score: number;
  high: number;
  medium: number;
  low: number;
  events: EconEvent[];
}

const hhmm = (e: EconEvent) =>
  e.allDay
    ? "Dia"
    : new Date(e.time).toLocaleTimeString("pt-BR", {
        hour: "2-digit",
        minute: "2-digit",
      });

const day = (e: EconEvent) =>
  new Date(e.time).toLocaleDateString("pt-BR", {
    weekday: "short",
    day: "2-digit",
  });

/** Lets the chips outside the chart move its camera. */
function CameraBridge({
  onReady,
}: {
  onReady: (camera: ReturnType<typeof useChoroplethCamera>) => void;
}) {
  const camera = useChoroplethCamera();
  useEffect(() => onReady(camera), [camera, onReady]);
  return null;
}

const CARD_W = 104;
const CARD_H = 26;

/**
 * A card pinned on the map: round flag (or ticker logo), code and count,
 * with a stem to the spot. Keeps its on-screen size while the map zooms,
 * like ChoroplethMarker; a click flies the camera there.
 */
interface MapCardItem {
  key: string;
  /** [longitude, latitude] */
  at: [number, number];
  currency?: string;
  symbol?: string;
  value: string;
  label: string;
  active: boolean;
  onPick: () => void;
}

/** On-screen width of a card's pill (icon, code, value). */
const pillWidth = (it: MapCardItem) =>
  30 + 7 * ((it.currency ?? it.symbol ?? "").length + it.value.length);

/**
 * Every card pinned on the map, laid out so they don't cover each other:
 * in rank order each goes above its spot, or is pushed up/down a row
 * until it is clear, and kept inside the map's edges; a stem joins it to
 * the spot. Cards keep their on-screen size while the map zooms.
 */
function MapCards({ items }: { items: MapCardItem[] }) {
  const { projectPoint, width, height } = useChoropleth();
  const { zoom } = useChoroplethZoom();
  const zoomScale = zoom?.transformMatrix.scaleX ?? 1;
  const placed: { x: number; y: number; w: number }[] = [];
  const layout = items.flatMap((it) => {
    const p = projectPoint(it.at);
    if (!p) {
      return [];
    }
    const w = pillWidth(it);
    // screen offsets (px) from the spot; the map scales by zoomScale
    const sx = p[0] * zoomScale;
    const sy = p[1] * zoomScale;
    const clear = (dy: number, dx: number) =>
      placed.every(
        (b) =>
          Math.abs(sx + dx - b.x) > (w + b.w) / 2 + 4 ||
          Math.abs(sy + dy - b.y) > CARD_H - 2
      );
    // keep the pill inside the map horizontally (unzoomed view only)
    const dx =
      zoomScale === 1
        ? Math.max(w / 2 + 6 - sx, Math.min(width - w / 2 - 6 - sx, 0))
        : 0;
    const rows = [-1, -2, 1, -3, 2, -4, 3].map((r) => r * (CARD_H - 2) - (r < 0 ? 6 : -6));
    const dy =
      rows.find((d) => clear(d, dx) && sy + d > 4 && sy + d < height - 4) ??
      rows[0] ??
      -CARD_H;
    placed.push({ x: sx + dx, y: sy + dy, w });
    return [{ it, p, dx, dy, w }];
  });
  // most important last, so it is drawn on top
  return (
    <g>
      {layout.reverse().map(({ it, p, dx, dy, w }) => (
        <MapCard dx={dx} dy={dy} item={it} key={it.key} point={p} w={w} zoomScale={zoomScale} />
      ))}
    </g>
  );
}
// ChoroplethChart puts children in its SVG by displayName: the cards are
// a marker layer (drawn with the markers, zoomed and tilted with the map)
MapCards.displayName = "ChoroplethMarker";

function MapCard({
  item: { currency, symbol, value, label, active, onPick },
  point,
  dx,
  dy,
  w,
  zoomScale,
}: {
  item: MapCardItem;
  point: [number, number];
  /** Card centre, in screen px from the spot. */
  dx: number;
  dy: number;
  w: number;
  zoomScale: number;
}) {
  return (
    <g transform={`translate(${point[0]} ${point[1]})`}>
      <g
        style={{
          transform: `scale(calc(1 / (var(--choropleth-camera-k, 1) * ${zoomScale})))`,
        }}
      >
        <line
          stroke="var(--foreground)"
          strokeOpacity={0.45}
          x1={0}
          x2={dx}
          y1={0}
          y2={dy + (dy < 0 ? CARD_H / 2 - 2 : -CARD_H / 2 + 2)}
        />
        <circle fill="var(--foreground)" r={2.5} stroke="var(--background)" />
        <foreignObject
          height={CARD_H}
          width={Math.max(w + 8, CARD_W)}
          x={dx - Math.max(w + 8, CARD_W) / 2}
          y={dy - CARD_H / 2}
        >
          <div className="flex size-full items-center justify-center">
            <button
              aria-pressed={active}
              className={cn(
                "flex h-[22px] items-center gap-1 rounded-full border py-0 pr-2 pl-0.5 font-semibold text-[11px] shadow-sm tabular-nums transition-colors",
                active
                  ? "border-foreground bg-foreground text-background"
                  : "border-border bg-background/95 text-foreground hover:bg-muted"
              )}
              onClick={(e) => {
                e.stopPropagation();
                onPick();
              }}
              title={label}
              type="button"
            >
              <RegionIcon
                className="size-[18px]"
                currency={currency}
                symbol={symbol}
              />
              {currency ?? symbol}
              <span className="font-normal opacity-60">{value}</span>
            </button>
          </div>
        </foreignObject>
      </g>
    </g>
  );
}

/** Currencies that get a card on the map (the rest keep a dot). */
const MAP_CARDS = 10;
/** Currency cards under the map before "show all". */
const GRID_MAX = 8;

function nextImportant(events: EconEvent[]) {
  const soon = Date.now() - 60 * 60_000;
  return events.find(
    (e) =>
      (e.impact === "high" || e.impact === "medium") &&
      new Date(e.time).getTime() >= soon
  );
}

/** One currency under the map: flag, city, counts and its next release. */
function CurrencyCard({
  stats,
  active,
  onPick,
}: {
  stats: CurrencyStats;
  active: boolean;
  onPick: () => void;
}) {
  const city = CITY[stats.currency]?.city;
  const next = nextImportant(stats.events);
  return (
    <button
      aria-pressed={active}
      className={cn(
        "flex min-w-0 flex-col gap-2 rounded-xl border p-3 text-left transition-colors",
        active ? "border-foreground bg-muted/70" : "bg-card/40 hover:bg-muted/50"
      )}
      onClick={onPick}
      type="button"
    >
      <span className="flex items-center gap-2.5">
        <RegionIcon className="size-8" currency={stats.currency} />
        <span className="min-w-0 flex-1">
          <span className="block font-semibold text-[14px]">
            {stats.currency}
          </span>
          <span className="block truncate text-muted-foreground text-xs">
            {city ?? "—"}
          </span>
        </span>
        <span className="text-right tabular-nums">
          <span className="block font-semibold text-[15px]">
            {stats.events.length}
          </span>
          <span className="block text-[10.5px] text-muted-foreground">
            eventos
          </span>
        </span>
      </span>
      <span className="flex items-center gap-3 text-[11.5px] text-muted-foreground tabular-nums">
        <span className="flex items-center gap-1">
          <Dots n={3} /> {stats.high} alto
        </span>
        <span className="flex items-center gap-1">
          <Dots n={2} /> {stats.medium} médio
        </span>
      </span>
      <span className="truncate border-t pt-2 text-[12px]">
        {next ? (
          <>
            <span className="text-muted-foreground tabular-nums">
              {day(next)} {hhmm(next)} ·{" "}
            </span>
            {next.title}
          </>
        ) : (
          <span className="text-muted-foreground">
            Sem eventos importantes à frente
          </span>
        )}
      </span>
    </button>
  );
}

function Dots({ n }: { n: number }) {
  return (
    <span aria-hidden="true" className="flex gap-0.5">
      {[1, 2, 3].map((i) => (
        <span
          className={cn(
            "size-1.5 rounded-full",
            i <= n ? "bg-foreground" : "bg-foreground/15"
          )}
          key={i}
        />
      ))}
    </span>
  );
}

function TooltipBody({ stats, name }: { stats?: CurrencyStats; name: string }) {
  if (!stats) {
    return (
      <div className="min-w-40 px-1 py-0.5 text-[12px]">
        <p className="font-semibold">{name}</p>
        <p className="text-muted-foreground">Sem eventos no período</p>
      </div>
    );
  }
  const important = stats.events.filter(
    (e) => e.impact === "high" || e.impact === "medium"
  );
  const soon = Date.now() - 60 * 60_000;
  const upcoming = important.filter((e) => new Date(e.time).getTime() >= soon);
  // the next releases; the week's last ones once it is over
  const next = (upcoming.length ? upcoming : important.slice(-4)).slice(0, 4);
  return (
    <div className="flex min-w-56 max-w-72 flex-col gap-1.5 px-1 py-0.5 text-[12px]">
      <p className="flex items-center gap-1.5 font-semibold">
        <RegionIcon className="size-4" currency={stats.currency} />
        {name} · {stats.currency}
      </p>
      <p className="text-muted-foreground tabular-nums">
        {stats.events.length} eventos · {stats.high} alto · {stats.medium} médio
      </p>
      {next.map((e) => (
        <p className="flex items-center gap-2" key={e.id}>
          <span className="w-[5.5rem] shrink-0 whitespace-nowrap text-muted-foreground tabular-nums">
            {day(e)} {hhmm(e)}
          </span>
          <span className="min-w-0 flex-1 truncate">{e.title}</span>
          <Dots n={WEIGHT[e.impact] ?? 0} />
        </p>
      ))}
    </div>
  );
}

export function EconMap() {
  const [range, setRange] = useState<Range>("week");
  const [picked, setPicked] = useState<string | null>(null);
  const [showAll, setShowAll] = useState(false);
  const span = useMemo(() => {
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    return range === "today"
      ? { from: today, to: today }
      : { from: weekStart(today), to: addDays(weekStart(today), 6) };
  }, [range]);
  const { events, loading } = useCalendar(span.from, span.to);
  const { worldData } = useWorldDataStandalone();
  const fill = useChartFillStyle();
  const camera = useRef<ReturnType<typeof useChoroplethCamera> | null>(null);
  // The wheel scrolls the page; Ctrl + wheel (or a pinch) zooms the map
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = box.current;
    if (!el) {
      return;
    }
    const onWheel = (e: WheelEvent) => {
      if (!(e.ctrlKey || e.metaKey)) {
        e.stopPropagation();
      }
    };
    el.addEventListener("wheel", onWheel, { capture: true });
    return () => el.removeEventListener("wheel", onWheel, { capture: true });
  }, []);

  const stats = useMemo(() => {
    const from = span.from.getTime();
    const to = addDays(span.to, 1).getTime();
    const map = new Map<string, CurrencyStats>();
    for (const e of events ?? []) {
      const t = new Date(e.time).getTime();
      if (e.impact === "holiday" || t < from || t >= to || !e.currency) {
        continue;
      }
      const s = map.get(e.currency) ?? {
        currency: e.currency,
        score: 0,
        high: 0,
        medium: 0,
        low: 0,
        events: [],
      };
      s.score += WEIGHT[e.impact] ?? 0;
      s[e.impact] += 1;
      s.events.push(e);
      map.set(e.currency, s);
    }
    for (const s of map.values()) {
      s.events.sort((a, b) => a.time.localeCompare(b.time));
    }
    return map;
  }, [events, span]);

  const ranked = useMemo(
    () => [...stats.values()].sort((a, b) => b.score - a.score),
    [stats]
  );
  const max = Math.max(1, ...ranked.map((s) => s.score));
  // square root: USD and EUR don't flatten every other country to one tone
  const step = (score: number) =>
    Math.min(
      SCALE.length - 1,
      Math.floor(Math.sqrt(score / max) * SCALE.length)
    );
  const statsOf = (f: ChoroplethFeature) => {
    const cur = CURRENCY_OF.get(String(f.properties?.name ?? ""));
    return cur ? stats.get(cur) : undefined;
  };
  const color = (f: ChoroplethFeature) => {
    const s = statsOf(f);
    return s && s.score > 0 ? (SCALE[step(s.score)] ?? EMPTY) : EMPTY;
  };
  const textured = fill.mode === "pattern";
  const patterns = textured
    ? SCALE.map((c, i) =>
        renderPatternPreset(fill.pattern, `econ-map-tex-${i}`, {
          color: c,
          scale: fill.scale,
          opacity: fill.opacity,
          tileBackground: fill.tint
            ? `color-mix(in oklch, ${c} 22%, transparent)`
            : undefined,
        })
      )
    : null;

  const pick = (cur: string) => {
    const next = picked === cur ? null : cur;
    setPicked(next);
    const center = next ? CITY[next] : null;
    if (center) {
      camera.current?.focusPoint([center.at[1], center.at[0]], `cur:${next}`);
    } else {
      camera.current?.reset();
    }
  };
  // the currency's medium/high releases, upcoming first, at most 12
  const list = useMemo(() => {
    const all = (picked ? (stats.get(picked)?.events ?? []) : []).filter(
      (e) => e.impact !== "low"
    );
    const soon = Date.now() - 60 * 60_000;
    const ahead = all.filter((e) => new Date(e.time).getTime() >= soon);
    return (ahead.length ? ahead : all.slice(-LIST_MAX)).slice(0, LIST_MAX);
  }, [picked, stats]);

  return (
    <div className="flex scroll-mt-4 flex-col gap-3 pt-6" id="mercados-mapa">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h4 className="font-semibold text-[15px]">Mapa de impacto</h4>
        <div className="flex gap-1 rounded-full bg-muted/60 p-0.5">
          {(
            [
              ["today", "Hoje"],
              ["week", "Esta semana"],
            ] as const
          ).map(([id, label]) => (
            <button
              aria-pressed={range === id}
              className={cn(
                "rounded-full px-3 py-1 font-medium text-[12.5px] transition-colors",
                range === id ? "bg-foreground text-background" : "hover:bg-muted"
              )}
              key={id}
              onClick={() => {
                setRange(id);
                setPicked(null);
                camera.current?.reset();
              }}
              type="button"
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      <div
        className="relative overflow-hidden rounded-xl border bg-card/40"
        ref={box}
      >
        {worldData ? (
          <ChoroplethChart
            aspectRatio="2 / 1"
            clickToZoom
            data={worldData}
            focusMaxZoom={5}
            perspective={{ focus: { view: "auto", tilt: 24 } }}
            zoomEnabled
            zoomMax={8}
          >
            <ChoroplethGraticule stroke="var(--chart-grid)" />
            <ChoroplethFeatureComponent
              getFeatureColor={color}
              getFeaturePattern={(f) => {
                const s = statsOf(f);
                return textured && s && s.score > 0
                  ? `econ-map-tex-${step(s.score)}`
                  : null;
              }}
              patterns={patterns}
              stroke="var(--chart-grid)"
            />
            {ranked.map((s, i) => {
              const c = CITY[s.currency];
              if (!c) {
                return null;
              }
              const where: [number, number] = [c.at[1], c.at[0]];
              const label = `${c.city} · ${s.currency} · ${s.events.length} eventos (${s.high} alto, ${s.medium} médio)`;
              // the busiest currencies (and the picked one) get a card
              if (i < MAP_CARDS || s.currency === picked) {
                return null;
              }
              return (
                <ChoroplethMarker
                  color="var(--foreground)"
                  coordinates={where}
                  key={s.currency}
                  label={label}
                  size={7 + Math.min(6, s.high)}
                  stroke="var(--background)"
                />
              );
            })}
            {/* cards after the dots, so they sit on top */}
            <MapCards
              items={ranked
                .filter((s, i) => i < MAP_CARDS || s.currency === picked)
                .flatMap((s) => {
                  const c = CITY[s.currency];
                  return c
                    ? [
                        {
                          key: s.currency,
                          active: s.currency === picked,
                          at: [c.at[1], c.at[0]] as [number, number],
                          currency: s.currency,
                          label: `${c.city} · ${s.events.length} eventos (${s.high} alto, ${s.medium} médio)`,
                          onPick: () => pick(s.currency),
                          value: String(s.events.length),
                        },
                      ]
                    : [];
                })}
            />
            <ChoroplethTooltip
              content={({ feature }) => (
                <TooltipBody
                  name={String(feature.properties?.name ?? "")}
                  stats={statsOf(feature)}
                />
              )}
            />
            <CameraBridge
              onReady={(c) => {
                camera.current = c;
              }}
            />
          </ChoroplethChart>
        ) : (
          <div className="flex aspect-[2/1] items-center justify-center text-muted-foreground text-sm">
            Carregando o mapa…
          </div>
        )}
        {loading && !events ? (
          <div className="absolute top-3 right-3">
            <Spinner />
          </div>
        ) : null}
        <div className="pointer-events-none absolute bottom-3 left-3 flex items-center gap-2 rounded-md bg-background/80 px-2 py-1 text-[11px] text-muted-foreground backdrop-blur">
          Menos
          <span className="flex">
            {[EMPTY, ...SCALE].map((c) => (
              <span className="h-2.5 w-5" key={c} style={{ background: c }} />
            ))}
          </span>
          Mais impacto
        </div>
        <div className="pointer-events-none absolute right-3 bottom-3 hidden rounded-md bg-background/80 px-2 py-1 text-[11px] text-muted-foreground backdrop-blur sm:block">
          Clique num país para aproximar · Ctrl + roda para zoom
        </div>
      </div>

      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 xl:grid-cols-4">
        {(showAll ? ranked : ranked.slice(0, GRID_MAX)).map((s) => (
          <CurrencyCard
            active={picked === s.currency}
            key={s.currency}
            onPick={() => pick(s.currency)}
            stats={s}
          />
        ))}
      </div>
      {ranked.length > GRID_MAX ? (
        <button
          className="self-start text-muted-foreground text-xs hover:text-foreground"
          onClick={() => setShowAll((v) => !v)}
          type="button"
        >
          {showAll
            ? "Mostrar menos"
            : `Mostrar todas as ${ranked.length} moedas`}
        </button>
      ) : null}

      {picked ? (
        <div className="flex flex-col">
          {list.map((e) => (
            <a
              className="-mx-2 flex items-center gap-3 rounded-lg px-2 py-1.5 text-[13px] transition-colors hover:bg-muted/60"
              href={e.url}
              key={e.id}
              rel="noreferrer"
              target="_blank"
            >
              <span className="w-20 shrink-0 text-muted-foreground text-xs tabular-nums">
                {day(e)} {hhmm(e)}
              </span>
              <span className="min-w-0 flex-1 truncate">{e.title}</span>
              <span className="sr-only">Impacto {IMPACT_LABEL[e.impact]}</span>
              <Dots n={WEIGHT[e.impact] ?? 0} />
              <span className="hidden w-24 shrink-0 text-right text-muted-foreground text-xs tabular-nums sm:block">
                {e.actual ?? e.forecast ?? e.previous ?? ""}
              </span>
            </a>
          ))}
          {list.length === 0 ? (
            <p className="py-2 text-muted-foreground text-sm">
              Nenhum evento de impacto médio ou alto para {picked}.
            </p>
          ) : null}
          <a
            className="self-start pt-2 text-muted-foreground text-xs hover:text-foreground"
            href={`${BASE}/calendario/`}
          >
            Ver todos os eventos no calendário →
          </a>
        </div>
      ) : null}
    </div>
  );
}
