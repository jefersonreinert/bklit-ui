"use client";

import { renderPatternPreset, useChartFillStyle } from "@bklitui/ui/charts";
import {
  ChoroplethBackground,
  ChoroplethChart,
  ChoroplethDotGrid,
  type ChoroplethFeature,
  ChoroplethFeatureComponent,
  ChoroplethGraticule,
  ChoroplethMarker,
  type ChoroplethPerspective,
  ChoroplethPoints,
  ChoroplethTooltip,
  countPointsByFeature,
  useChoroplethCamera,
  useWorldDataStandalone,
} from "@bklitui/ui/charts/geo";
import { useEffect, useMemo, useRef, useState } from "react";
import { Icon } from "@/lib/icons";
import {
  coordinates,
  type DbRow,
  DEFAULT_MAP,
  type MapSettings,
  numberValue,
} from "@/lib/notes/database";
import {
  RowTitle,
  rowColor,
  rowName,
  tone,
  type ViewProps,
} from "./note-database-cells";
import { Empty } from "./note-database-views";

/**
 * Map view: the bklit choropleth (world regions or a dot lattice) with a
 * marker per item. Regions are shaded by how many items they hold, in the
 * theme's chart scale, and take the app's chart texture when one is
 * chosen in Configurações → Gráficos. Markers zoom the camera on click.
 */

const GEO_CACHE = "cb:geo:v1";
/** Above this many items the map draws dots instead of markers. */
const MARKERS_MAX = 300;
/** Places listed under the map. */
const LIST_MAX = 12;
/** Chart scale steps for 1…n items (empty regions use --chart-scale-01). */
const SCALE = [2, 3, 4, 5].map((n) => `var(--chart-scale-0${n})`);

function readGeo(): Record<string, [number, number] | null> {
  try {
    return JSON.parse(localStorage.getItem(GEO_CACHE) ?? "{}");
  } catch {
    return {};
  }
}

/** Address → [lat, lon] (OpenStreetMap Nominatim, 1 request/s, cached). */
function useGeocode(places: string[]) {
  const [found, setFound] = useState(readGeo);
  const key = places.join("\n");
  useEffect(() => {
    let alive = true;
    const todo = key
      .split("\n")
      .filter((p) => p && !coordinates(p) && !(p in readGeo()));
    (async () => {
      for (const p of todo.slice(0, 25)) {
        const res = await fetch(
          `https://nominatim.openstreetmap.org/search?format=json&limit=1&q=${encodeURIComponent(p)}`
        ).catch(() => null);
        const list = res?.ok
          ? ((await res.json()) as { lat: string; lon: string }[])
          : [];
        const hit = list[0];
        const cache = readGeo();
        cache[p] = hit ? [Number(hit.lat), Number(hit.lon)] : null;
        localStorage.setItem(GEO_CACHE, JSON.stringify(cache));
        if (!alive) {
          return;
        }
        setFound(cache);
        await new Promise((r) => setTimeout(r, 1100));
      }
    })();
    return () => {
      alive = false;
    };
  }, [key]);
  return {
    locate: (p: string) => coordinates(p) ?? found[p] ?? null,
    /** Addresses not looked up yet. */
    pending: places.filter((p) => p && !coordinates(p) && !(p in found)).length,
  };
}

const PERSPECTIVE: Record<
  MapSettings["camera"],
  ChoroplethPerspective | undefined
> = {
  flat: undefined,
  pointer: {
    overview: { view: "pointer", yaw: 14, tilt: 18 },
    focus: { view: "auto", tilt: 28 },
  },
  tilt: {
    overview: { view: "flat", tilt: 30 },
    focus: { view: "auto", tilt: 34 },
  },
};

/**
 * Frames the items: the country holding most of them (its main landmass,
 * as the choropleth camera does), or the area when they sit close together.
 */
function FocusItems({
  points,
  counts,
  ready,
}: {
  points: [number, number][];
  counts: number[];
  /** Every address has been looked up. */
  ready: boolean;
}) {
  const camera = useChoroplethCamera();
  const cameraRef = useRef(camera);
  cameraRef.current = camera;
  const done = useRef(false);
  useEffect(() => {
    if (done.current || !ready || points.length === 0) {
      return;
    }
    let top = -1;
    counts.forEach((n, i) => {
      if (n > (counts[top] ?? 0)) {
        top = i;
      }
    });
    const share = top >= 0 ? (counts[top] ?? 0) / points.length : 0;
    // the bulk of the items (5th–95th percentile): far-off ones don't count
    const q = (values: number[]) => {
      const v = [...values].sort((x, y) => x - y);
      const at = (f: number) => v[Math.floor(f * (v.length - 1))] ?? 0;
      return [at(0.05), at(0.95)] as const;
    };
    const [lon0, lon1] = q(points.map((p) => p[0]));
    const [lat0, lat1] = q(points.map((p) => p[1]));
    const close = Math.max(lon1 - lon0, lat1 - lat0) <= 25;
    if (!(share >= 0.6 || close)) {
      return;
    }
    const t = setTimeout(() => {
      done.current = true;
      if (share >= 0.6) {
        cameraRef.current.focusFeature(top);
      } else {
        cameraRef.current.focusPoint(
          [(lon0 + lon1) / 2, (lat0 + lat1) / 2],
          "__items__"
        );
      }
    }, 900);
    return () => clearTimeout(t);
  }, [points, counts, ready]);
  return null;
}

export function MapView({ db, view, rows, actions }: ViewProps) {
  const settings = { ...DEFAULT_MAP, ...view.map };
  const col = db.columns.find((c) => c.id === view.placeColumn);
  const latCol = db.columns.find((c) => c.id === view.latColumn);
  const lngCol = db.columns.find((c) => c.id === view.lngColumn);
  /** Coordinates written in the row ([lat, lon]), when the base has them. */
  const direct = (r: DbRow): [number, number] | null => {
    if (!(latCol && lngCol)) {
      return null;
    }
    const lat = numberValue(r.cells[latCol.id] ?? "");
    const lon = numberValue(r.cells[lngCol.id] ?? "");
    return Number.isFinite(lat) && Number.isFinite(lon) ? [lat, lon] : null;
  };
  const places = rows.map((r) =>
    col && !direct(r) ? (r.cells[col.id] ?? "").trim() : ""
  );
  const { locate, pending } = useGeocode([...new Set(places.filter(Boolean))]);
  const { worldData } = useWorldDataStandalone();
  const fill = useChartFillStyle();
  const pins = rows
    .map((r, i) => ({
      r,
      at: direct(r) ?? (places[i] ? locate(places[i] ?? "") : null),
    }))
    .filter((p): p is { r: DbRow; at: [number, number] } => Boolean(p.at));
  // [lon, lat] of every item, stable while the coordinates don't change
  const coordsKey = pins.map((p) => `${p.at[1]},${p.at[0]}`).join("|");
  const points = useMemo(
    () =>
      coordsKey
        ? coordsKey
            .split("|")
            .map((c) => c.split(",").map(Number) as [number, number])
        : [],
    [coordsKey]
  );
  const counts = useMemo(
    () =>
      worldData
        ? countPointsByFeature(
            worldData.features as ChoroplethFeature[],
            points
          )
        : [],
    [worldData, points]
  );
  // by country (the map may draw features in another order than the data)
  const byName = useMemo(() => {
    const m = new Map<string, number>();
    worldData?.features.forEach((f, i) => {
      const name = String(f.properties?.name ?? i);
      m.set(name, (m.get(name) ?? 0) + (counts[i] ?? 0));
    });
    return m;
  }, [worldData, counts]);
  const countOf = (f: ChoroplethFeature) =>
    byName.get(String(f.properties?.name ?? "")) ?? 0;
  const max = Math.max(1, ...counts);
  const step = (n: number) =>
    Math.min(SCALE.length - 1, Math.floor(((n - 1) / max) * SCALE.length));
  const color = (f: ChoroplethFeature) => {
    const n = countOf(f);
    return n > 0 ? (SCALE[step(n)] ?? SCALE[0] ?? "") : "var(--chart-scale-01)";
  };
  const textured = fill.mode === "pattern";
  const patterns = textured
    ? SCALE.map((c, i) =>
        renderPatternPreset(fill.pattern, `db-map-tex-${i}`, {
          color: c,
          scale: fill.scale,
          opacity: fill.opacity,
          tileBackground: fill.tint
            ? `color-mix(in oklch, ${c} 22%, transparent)`
            : undefined,
        })
      )
    : null;

  if (!(col || (latCol && lngCol))) {
    return (
      <Empty>Escolha uma propriedade de local nas configurações da view.</Empty>
    );
  }
  if (!worldData) {
    return <Empty>Carregando o mapa…</Empty>;
  }
  // thousands of items: one light layer of dots instead of a marker each
  const many = pins.length > MARKERS_MAX;
  return (
    <div className="flex flex-col gap-2">
      <div className="overflow-hidden rounded-xl border bg-card/40">
        <ChoroplethChart
          aspectRatio="16 / 9"
          clickToZoom
          data={worldData}
          focusMaxZoom={40}
          key={settings.camera}
          perspective={PERSPECTIVE[settings.camera]}
          zoomEnabled
          zoomMax={40}
        >
          {settings.background ? (
            <ChoroplethBackground
              color="var(--chart-grid)"
              pattern={textured ? fill.pattern : "diagonal-up"}
            />
          ) : null}
          {settings.graticule ? (
            <ChoroplethGraticule stroke="var(--chart-grid)" />
          ) : null}
          {settings.style === "dots" ? (
            <ChoroplethDotGrid
              getFeatureColor={color}
              oceanColor="var(--chart-scale-01)"
            />
          ) : (
            <ChoroplethFeatureComponent
              getFeatureColor={color}
              getFeaturePattern={(f) => {
                const n = countOf(f);
                return textured && n > 0 ? `db-map-tex-${step(n)}` : null;
              }}
              patterns={patterns}
              stroke="var(--chart-grid)"
            />
          )}
          {many ? (
            <ChoroplethPoints
              colors={pins.map(({ r }) => tone(rowColor(db, r)))}
              points={points}
              radius={pins.length > 5000 ? 1.2 : 2}
            />
          ) : null}
          {(many ? [] : pins).map(({ r, at }) => (
            <ChoroplethMarker
              color={tone(rowColor(db, r))}
              coordinates={[at[1], at[0]]}
              key={r.id}
              label={rowName(db, r, actions)}
              pulse="hover"
              shape={settings.marker}
              size={settings.marker === "pin" ? 14 : 10}
              stroke="var(--background)"
            />
          ))}
          <FocusItems counts={counts} points={points} ready={pending === 0} />
          <ChoroplethTooltip
            getFeatureValue={(f) => countOf(f as ChoroplethFeature)}
            valueLabel="Itens"
          />
        </ChoroplethChart>
      </div>
      {pins.length > 0 ? (
        <div className="flex flex-wrap gap-1.5">
          {pins.slice(0, LIST_MAX).map(({ r, at }) => (
            <button
              className="flex max-w-56 items-center gap-1.5 rounded-lg border bg-card px-2 py-1 text-left text-[12.5px] hover:bg-muted"
              key={r.id}
              onClick={() => r.page && actions.open(r.page)}
              type="button"
            >
              <RowTitle actions={actions} db={db} row={r} size="sm" />
              <span className="truncate text-muted-foreground">
                ·{" "}
                {places[rows.indexOf(r)] ||
                  `${at[0].toFixed(2)}, ${at[1].toFixed(2)}`}
              </span>
            </button>
          ))}
        </div>
      ) : null}
      {pins.length > LIST_MAX ? (
        <p className="px-1 text-muted-foreground text-xs">
          {pins.length.toLocaleString()} itens no mapa — a lista mostra os{" "}
          {LIST_MAX} primeiros (use a busca ou os filtros).
        </p>
      ) : null}
      {pending > 0 ? (
        <p className="flex items-center gap-1.5 px-1 text-muted-foreground text-xs">
          <Icon className="size-3.5" name="IconMapPin" />
          Localizando {pending} endereço{pending > 1 ? "s" : ""}…
        </p>
      ) : null}
    </div>
  );
}
