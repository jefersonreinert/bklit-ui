"use client";

import { type ReactNode, useEffect, useState } from "react";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import {
  Sheet,
  SheetContent,
  SheetTitle,
  SheetTrigger,
} from "@/components/ui/sheet";
import { Icon, type IconName } from "@/lib/icons";
import {
  type Aggregate,
  type ChartKind,
  type ColumnType,
  type Database,
  type DbColumn,
  type DbView,
  DEFAULT_MAP,
  type MapSettings,
  newView,
  OPTION_TYPES,
  VIEW_LABEL,
  VIEW_TYPES,
  type ViewType,
  viewDefaults,
} from "@/lib/notes/database";
import { cn } from "@/lib/utils";
import { Pill, TOOL, TYPE_ICON, VIEW_ICON } from "./note-database-cells";

/**
 * Notion's view menu: layout picker (table, board, timeline, calendar,
 * list, gallery, chart, feed, map), property visibility, filter, sort,
 * group, the layout's own settings and display toggles.
 */

type Page =
  | "main"
  | "layout"
  | "properties"
  | "filter"
  | "sort"
  | "group"
  | "date"
  | "end"
  | "place"
  | "lat"
  | "lng"
  | "cover"
  | "chart"
  | "map"
  | "chart-x"
  | "chart-y";

const ROW =
  "flex w-full items-center gap-3 px-3.5 py-3 text-left text-[15px] transition-colors hover:bg-foreground/[0.04] active:bg-foreground/[0.07] md:py-2.5 md:text-sm";

/** A rounded group of rows on the theme's card color (Notion's sheet). */
function Group({ title, children }: { title?: string; children: ReactNode }) {
  return (
    <div className="mt-4 first:mt-0">
      {title ? (
        <p className="px-3.5 pb-1.5 text-muted-foreground text-xs">{title}</p>
      ) : null}
      <div className="overflow-hidden rounded-2xl border border-border/60 bg-card [&>*+*]:border-border/60 [&>*+*]:border-t">
        {children}
      </div>
    </div>
  );
}

function Row({
  icon,
  label,
  value,
  onClick,
}: {
  icon: IconName;
  label: string;
  value?: ReactNode;
  onClick: () => void;
}) {
  return (
    <button className={ROW} onClick={onClick} type="button">
      <Icon className="size-[18px] text-foreground/70" name={icon} />
      <span className="flex-1">{label}</span>
      {value ? (
        <span className="max-w-36 truncate text-[13px] text-muted-foreground">
          {value}
        </span>
      ) : null}
      <Icon
        className="size-3.5 text-muted-foreground"
        name="IconChevronRightSmall"
      />
    </button>
  );
}

function Toggle({
  label,
  on,
  onChange,
}: {
  label: string;
  on: boolean;
  onChange: (on: boolean) => void;
}) {
  return (
    <button
      aria-pressed={on}
      className={ROW}
      onClick={() => onChange(!on)}
      type="button"
    >
      <span className="flex-1">{label}</span>
      <span
        className={cn(
          "relative h-5 w-9 rounded-full transition-colors",
          on ? "bg-primary" : "bg-foreground/15"
        )}
      >
        <span
          className={cn(
            "absolute top-0.5 size-4 rounded-full bg-background shadow-sm transition-all",
            on ? "left-[18px]" : "left-0.5"
          )}
        />
      </span>
    </button>
  );
}

/** Sheet header: centered title, back arrow on sub-pages. */
function Header({ title, onBack }: { title: string; onBack?: () => void }) {
  return (
    <div className="relative mb-4 flex h-8 items-center justify-center">
      {onBack ? (
        <button
          aria-label="Voltar"
          className="absolute left-0 rounded-full p-1.5 hover:bg-foreground/[0.06]"
          onClick={onBack}
          type="button"
        >
          <Icon className="size-5" name="IconChevronLeft" />
        </button>
      ) : null}
      <span className="font-semibold text-[16px]">{title}</span>
    </div>
  );
}

const Back = Header;

/** The 3×3 layout grid of Notion. */
export function LayoutGrid({
  value,
  onPick,
}: {
  value?: ViewType;
  onPick: (t: ViewType) => void;
}) {
  return (
    <div className="grid grid-cols-3 gap-2.5 rounded-3xl border border-border/60 bg-card p-2.5 md:gap-2 md:p-2">
      {VIEW_TYPES.map((t) => (
        <button
          aria-pressed={value === t}
          className={cn(
            "flex flex-col items-center justify-center gap-1.5 rounded-2xl border bg-background px-1 py-4 text-[13px] transition-colors md:py-3 md:text-xs",
            value === t
              ? "border-primary text-foreground ring-1 ring-primary"
              : "border-border/70 text-muted-foreground hover:text-foreground"
          )}
          key={t}
          onClick={() => onPick(t)}
          type="button"
        >
          <Icon className="size-6 md:size-5" name={VIEW_ICON[t]} />
          {VIEW_LABEL[t]}
        </button>
      ))}
    </div>
  );
}

/** Round check mark on the right of a choice row. */
function Check({ on }: { on: boolean }) {
  return (
    <span
      className={cn(
        "flex size-5 shrink-0 items-center justify-center rounded-full border transition-colors",
        on
          ? "border-primary bg-primary text-primary-foreground"
          : "border-foreground/20"
      )}
    >
      {on ? <Icon className="size-3.5" name="IconCheckmark1Small" /> : null}
    </span>
  );
}

function ColumnList({
  columns,
  selected,
  onPick,
  none,
  title,
}: {
  columns: DbColumn[];
  selected?: string | null;
  onPick: (id: string | null) => void;
  none?: string;
  title?: string;
}) {
  const [q, setQ] = useState("");
  const list = columns.filter((c) =>
    c.name.toLowerCase().includes(q.toLowerCase())
  );
  return (
    <>
      {columns.length > 6 ? (
        <SearchField
          onChange={setQ}
          placeholder="Buscar propriedade…"
          value={q}
        />
      ) : null}
      {title ? <SectionTitle title={title} /> : null}
      <div className={cn(LIST, "max-h-[55vh] overflow-y-auto md:max-h-72")}>
        {none ? (
          <button className={ROW} onClick={() => onPick(null)} type="button">
            <span className="flex-1 text-muted-foreground">{none}</span>
            <Check on={!selected} />
          </button>
        ) : null}
        {list.map((c) => (
          <button
            className={ROW}
            key={c.id}
            onClick={() => onPick(c.id)}
            type="button"
          >
            <Icon
              className="size-[18px] text-foreground/70"
              name={TYPE_ICON[c.type]}
            />
            <span className="flex-1 truncate">{c.name}</span>
            <Check on={selected === c.id} />
          </button>
        ))}
        {list.length === 0 && !none ? (
          <p className="px-3.5 py-3 text-muted-foreground text-sm">
            Nenhuma propriedade deste tipo.
          </p>
        ) : null}
      </div>
    </>
  );
}

const of = (db: Database, types: ColumnType[]) =>
  db.columns.filter((c) => types.includes(c.type));
const nameOf = (db: Database, id?: string | null) =>
  db.columns.find((c) => c.id === id)?.name;

const CHART_KINDS: { kind: ChartKind; label: string; icon: IconName }[] = [
  { kind: "bar", label: "Barras", icon: "IconChart3" },
  {
    kind: "bar-horizontal",
    label: "Barras horizontais",
    icon: "IconListBullets",
  },
  { kind: "line", label: "Linha", icon: "IconLineChart2" },
  { kind: "donut", label: "Rosca", icon: "IconPieChart2" },
];

/** Search field at the top of a sheet page. */
function SearchField({
  value,
  onChange,
  placeholder,
}: {
  value: string;
  onChange: (v: string) => void;
  placeholder: string;
}) {
  return (
    <div className="mb-4 flex h-11 items-center gap-2 rounded-2xl border border-border/60 bg-card px-3.5 md:h-9 md:rounded-xl">
      <Icon
        className="size-4 shrink-0 text-muted-foreground"
        name="IconMagnifyingGlass"
      />
      <input
        className="h-full min-w-0 flex-1 bg-transparent text-[15px] outline-none placeholder:text-muted-foreground md:text-sm"
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        value={value}
      />
    </div>
  );
}

/** Section title with an action on the right ("Ocultar todas"). */
function SectionTitle({
  title,
  action,
  onAction,
}: {
  title: string;
  action?: string;
  onAction?: () => void;
}) {
  return (
    <div className="flex items-center justify-between px-3.5 pb-1.5">
      <span className="text-muted-foreground text-xs">{title}</span>
      {action && onAction ? (
        <button
          className="font-medium text-foreground/80 text-xs hover:text-foreground"
          onClick={onAction}
          type="button"
        >
          {action}
        </button>
      ) : null}
    </div>
  );
}

const CHECK_LABEL: Record<string, string> = {
  Yes: "Marcado",
  No: "Desmarcado",
};

const LIST =
  "overflow-hidden rounded-2xl border border-border/60 bg-card [&>*+*]:border-border/60 [&>*+*]:border-t";

function FilterPage({
  db,
  view,
  set,
}: {
  db: Database;
  view: DbView;
  set: (p: Partial<DbView>) => void;
}) {
  const [q, setQ] = useState("");
  const cols = db.columns.filter(
    (c) => OPTION_TYPES.has(c.type) || c.type === "checkbox"
  );
  const filters = view.filters ?? [];
  const setValues = (column: string, values: string[]) =>
    set({
      filters: [
        ...filters.filter((x) => x.column !== column),
        { column, values },
      ],
    });
  const toggle = (column: string, value: string) => {
    const now = filters.find((x) => x.column === column)?.values ?? [];
    setValues(
      column,
      now.includes(value) ? now.filter((v) => v !== value) : [...now, value]
    );
  };
  if (cols.length === 0) {
    return (
      <p className="px-3.5 py-3 text-muted-foreground text-sm">
        Filtros usam propriedades de seleção, status, relação ou caixa.
      </p>
    );
  }
  const active = filters.reduce((n, f) => n + f.values.length, 0);
  const term = q.trim().toLowerCase();
  return (
    <>
      <SearchField onChange={setQ} placeholder="Buscar valor…" value={q} />
      {active > 0 ? (
        <div className={cn(LIST, "mb-1")}>
          <button
            className={cn(ROW, "justify-between")}
            onClick={() => set({ filters: [] })}
            type="button"
          >
            <span>
              {active} filtro{active > 1 ? "s" : ""} ativo
              {active > 1 ? "s" : ""}
            </span>
            <span className="text-[13px] text-destructive">Limpar</span>
          </button>
        </div>
      ) : null}
      {cols.map((c) => {
        const values = (
          c.type === "checkbox"
            ? ["Yes", "No"]
            : (c.options ?? []).map((o) => o.name)
        ).filter((v) => !term || v.toLowerCase().includes(term));
        if (values.length === 0) {
          return null;
        }
        const chosen = filters.find((f) => f.column === c.id)?.values ?? [];
        return (
          <div className="mt-5" key={c.id}>
            <SectionTitle
              action={chosen.length > 0 ? "Limpar" : undefined}
              onAction={() => setValues(c.id, [])}
              title={c.name}
            />
            <div className={LIST}>
              {values.map((v) => {
                const on = chosen.includes(v);
                const label = c.type === "checkbox" ? (CHECK_LABEL[v] ?? v) : v;
                return (
                  <button
                    aria-pressed={on}
                    className={ROW}
                    key={v}
                    onClick={() => toggle(c.id, v)}
                    type="button"
                  >
                    <span className="flex min-w-0 flex-1">
                      <Pill
                        name={label}
                        option={c.options?.find((o) => o.name === v)}
                      />
                    </span>
                    <span
                      className={cn(
                        "flex size-5 shrink-0 items-center justify-center rounded-full border transition-colors",
                        on
                          ? "border-primary bg-primary text-primary-foreground"
                          : "border-foreground/20"
                      )}
                    >
                      {on ? (
                        <Icon className="size-3.5" name="IconCheckmark1Small" />
                      ) : null}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        );
      })}
    </>
  );
}

/** Notion's "Property visibility": shown / hidden sections, eye toggles. */
function PropertiesPage({
  db,
  view,
  set,
}: {
  db: Database;
  view: DbView;
  set: (p: Partial<DbView>) => void;
}) {
  const [q, setQ] = useState("");
  const hidden = new Set(view.hidden ?? []);
  const term = q.trim().toLowerCase();
  const match = (c: DbColumn) => !term || c.name.toLowerCase().includes(term);
  const shown = db.columns.filter((c) => !hidden.has(c.id) && match(c));
  const off = db.columns.filter((c) => hidden.has(c.id) && match(c));
  const flip = (id: string) =>
    set({
      hidden: hidden.has(id)
        ? [...hidden].filter((h) => h !== id)
        : [...hidden, id],
    });
  const row = (c: DbColumn) => {
    const isOff = hidden.has(c.id);
    const locked = c.type === "title";
    return (
      <button
        className={cn(ROW, locked && "cursor-default")}
        disabled={locked}
        key={c.id}
        onClick={() => flip(c.id)}
        type="button"
      >
        <Icon
          className={cn(
            "size-[18px]",
            isOff ? "text-muted-foreground/60" : "text-foreground/70"
          )}
          name={TYPE_ICON[c.type]}
        />
        <span
          className={cn("flex-1 truncate", isOff && "text-muted-foreground")}
        >
          {c.name}
        </span>
        {locked ? (
          <Icon className="size-4 text-muted-foreground/50" name="IconLock" />
        ) : (
          <Icon
            className={cn(
              "size-[18px]",
              isOff ? "text-muted-foreground/50" : "text-foreground"
            )}
            name={isOff ? "IconEyeClosed" : "IconEyeOpen"}
          />
        )}
      </button>
    );
  };
  const where = VIEW_LABEL[view.type].toLowerCase();
  return (
    <>
      <SearchField
        onChange={setQ}
        placeholder="Buscar propriedade…"
        value={q}
      />
      {shown.length > 0 ? (
        <div className="mt-1">
          <SectionTitle
            action={shown.length > 1 ? "Ocultar todas" : undefined}
            onAction={() =>
              set({
                hidden: db.columns
                  .filter((c) => c.type !== "title")
                  .map((c) => c.id),
              })
            }
            title={`Visíveis na ${where}`}
          />
          <div className={LIST}>{shown.map(row)}</div>
        </div>
      ) : null}
      {off.length > 0 ? (
        <div className="mt-5">
          <SectionTitle
            action="Mostrar todas"
            onAction={() => set({ hidden: [] })}
            title="Ocultas"
          />
          <div className={LIST}>{off.map(row)}</div>
        </div>
      ) : null}
    </>
  );
}

const AGGS: { v: Aggregate; label: string }[] = [
  { v: "count", label: "Contar" },
  { v: "sum", label: "Somar" },
  { v: "avg", label: "Média" },
];

/** The chart view's own page: type cards, data and calculation groups. */
function ChartPage({
  db,
  view,
  set,
  go,
}: {
  db: Database;
  view: DbView;
  set: (p: Partial<DbView>) => void;
  go: (p: Page) => void;
}) {
  const s = view.chart ?? viewDefaults(db, "chart").chart;
  if (!s) {
    return null;
  }
  const setChart = (p: Partial<typeof s>) => set({ chart: { ...s, ...p } });
  const xIsDate = db.columns.find((c) => c.id === s.x)?.type === "date";
  return (
    <>
      <SectionTitle title="Tipo" />
      <div className="grid grid-cols-2 gap-2.5 rounded-3xl border border-border/60 bg-card p-2.5 md:gap-2 md:p-2">
        {CHART_KINDS.map((k) => (
          <button
            aria-pressed={s.kind === k.kind}
            className={cn(
              "flex flex-col items-center justify-center gap-1.5 rounded-2xl border bg-background px-1 py-4 text-[13px] transition-colors md:py-3 md:text-xs",
              s.kind === k.kind
                ? "border-primary text-foreground ring-1 ring-primary"
                : "border-border/70 text-muted-foreground hover:text-foreground"
            )}
            key={k.kind}
            onClick={() => setChart({ kind: k.kind })}
            type="button"
          >
            <Icon className="size-6 md:size-5" name={k.icon} />
            {k.label}
          </button>
        ))}
      </div>
      <div className="mt-5">
        <SectionTitle title="Dados" />
        <div className={LIST}>
          <Row
            icon="IconLayoutColumn"
            label="Eixo X (agrupar por)"
            onClick={() => go("chart-x")}
            value={nameOf(db, s.x)}
          />
          <Row
            icon="IconCalculator"
            label="Valor"
            onClick={() => go("chart-y")}
            value={nameOf(db, s.y) ?? "Contagem"}
          />
        </div>
      </div>
      {s.y || xIsDate ? (
        <div className="mt-5">
          <SectionTitle title="Cálculo" />
          <div className={LIST}>
            {s.y ? (
              <div className="px-1.5 py-2">
                <Segmented
                  onPick={(agg) => setChart({ agg })}
                  options={AGGS}
                  value={s.agg}
                />
              </div>
            ) : null}
            {xIsDate ? (
              <Toggle
                label="Acumulado"
                on={Boolean(s.cumulative)}
                onChange={(on) => setChart({ cumulative: on })}
              />
            ) : null}
          </div>
        </div>
      ) : null}
    </>
  );
}

const MAP_STYLES: { v: MapSettings["style"]; label: string; icon: IconName }[] =
  [
    { v: "regions", label: "Regiões", icon: "IconMap" },
    { v: "dots", label: "Pontos", icon: "IconDotGrid1x3Horizontal" },
  ];
const MAP_CAMERAS: { v: MapSettings["camera"]; label: string }[] = [
  { v: "flat", label: "Plana" },
  { v: "pointer", label: "3D" },
  { v: "tilt", label: "Inclinada" },
];
const MAP_MARKERS: { v: MapSettings["marker"]; label: string }[] = [
  { v: "pin", label: "Pino" },
  { v: "circle", label: "Círculo" },
  { v: "diamond", label: "Losango" },
  { v: "square", label: "Quadrado" },
  { v: "triangle", label: "Triângulo" },
];

function Segmented<T extends string>({
  options,
  value,
  onPick,
}: {
  options: { v: T; label: string }[];
  value: T;
  onPick: (v: T) => void;
}) {
  return (
    <div className="flex gap-1 px-2 py-1">
      {options.map((o) => (
        <button
          className={cn(
            "flex-1 truncate rounded-md border px-1.5 py-1 text-xs",
            value === o.v
              ? "border-foreground/60 bg-foreground/[0.06] text-foreground"
              : "text-muted-foreground hover:bg-muted"
          )}
          key={o.v}
          onClick={() => onPick(o.v)}
          type="button"
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

/** Choice cards (like the layout grid) for a small set of options. */
function Cards<T extends string>({
  options,
  value,
  onPick,
  cols = 3,
}: {
  options: { v: T; label: string; preview: ReactNode }[];
  value: T;
  onPick: (v: T) => void;
  cols?: 2 | 3;
}) {
  return (
    <div
      className={cn(
        "grid gap-2.5 rounded-3xl border border-border/60 bg-card p-2.5 md:gap-2 md:p-2",
        cols === 2 ? "grid-cols-2" : "grid-cols-3"
      )}
    >
      {options.map((o) => (
        <button
          aria-pressed={value === o.v}
          className={cn(
            "flex flex-col items-center justify-center gap-1.5 rounded-2xl border bg-background px-1 py-3.5 text-[13px] transition-colors md:py-3 md:text-xs",
            value === o.v
              ? "border-primary text-foreground ring-1 ring-primary"
              : "border-border/70 text-muted-foreground hover:text-foreground"
          )}
          key={o.v}
          onClick={() => onPick(o.v)}
          type="button"
        >
          <span className="flex h-6 items-center justify-center">
            {o.preview}
          </span>
          {o.label}
        </button>
      ))}
    </div>
  );
}

/** Marker shapes drawn as in the map. */
const MARKER_PATH: Record<string, string> = {
  pin: "M12 2C8 2 5 5 5 9c0 5.2 7 13 7 13s7-7.8 7-13c0-4-3-7-7-7z",
  circle: "M12 5a7 7 0 1 0 0 14a7 7 0 1 0 0-14z",
  diamond: "M12 3l8 9-8 9-8-9z",
  square: "M5 5h14v14H5z",
  triangle: "M12 4l9 16H3z",
};
const shape = (k: string) => (
  <svg aria-hidden="true" className="size-6" viewBox="0 0 24 24">
    <path d={MARKER_PATH[k]} fill="currentColor" />
  </svg>
);

/** The map view's own page: data columns, style, camera, marker, extras. */
function MapPage({
  db,
  view,
  set,
  go,
}: {
  db: Database;
  view: DbView;
  set: (p: Partial<DbView>) => void;
  go: (p: Page) => void;
}) {
  const m = { ...DEFAULT_MAP, ...view.map };
  const setMap = (p: Partial<MapSettings>) => set({ map: { ...m, ...p } });
  return (
    <>
      <SectionTitle title="Dados" />
      <div className={LIST}>
        <Row
          icon="IconMapPin"
          label="Local"
          onClick={() => go("place")}
          value={nameOf(db, view.placeColumn) ?? "—"}
        />
        <Row
          icon="IconArrowsAllSides"
          label="Latitude"
          onClick={() => go("lat")}
          value={nameOf(db, view.latColumn) ?? "—"}
        />
        <Row
          icon="IconArrowsAllSides"
          label="Longitude"
          onClick={() => go("lng")}
          value={nameOf(db, view.lngColumn) ?? "—"}
        />
      </div>
      <div className="mt-5">
        <SectionTitle title="Estilo" />
        <Cards
          cols={2}
          onPick={(v) => setMap({ style: v })}
          options={MAP_STYLES.map((o) => ({
            ...o,
            preview: <Icon className="size-6 md:size-5" name={o.icon} />,
          }))}
          value={m.style}
        />
      </div>
      <div className="mt-5">
        <SectionTitle title="Câmera" />
        <Cards
          onPick={(v) => setMap({ camera: v })}
          options={MAP_CAMERAS.map((o) => ({
            ...o,
            preview: (
              <Icon
                className={cn(
                  "size-6 md:size-5",
                  o.v === "pointer" &&
                    "[transform:perspective(40px)_rotateY(18deg)]",
                  o.v === "tilt" &&
                    "[transform:perspective(40px)_rotateX(28deg)]"
                )}
                name="IconGlobe"
              />
            ),
          }))}
          value={m.camera}
        />
      </div>
      <div className="mt-5">
        <SectionTitle title="Marcador" />
        <Cards
          onPick={(v) => setMap({ marker: v })}
          options={MAP_MARKERS.slice(0, 3).map((o) => ({
            ...o,
            preview: shape(o.v),
          }))}
          value={m.marker}
        />
      </div>
      <Group title="Exibição">
        <Toggle
          label="Grade de latitude/longitude"
          on={m.graticule}
          onChange={(on) => setMap({ graticule: on })}
        />
        <Toggle
          label="Fundo com textura"
          on={m.background}
          onChange={(on) => setMap({ background: on })}
        />
      </Group>
    </>
  );
}

/** The view's display switches (also under the layout grid, like Notion). */
function DisplayToggles({
  view,
  set,
}: {
  view: DbView;
  set: (p: Partial<DbView>) => void;
}) {
  return (
    <Group title="Exibição">
      {view.type === "table" ? (
        <>
          <Toggle
            label="Linhas verticais"
            on={view.verticalLines !== false}
            onChange={(on) => set({ verticalLines: on })}
          />
          <Toggle
            label="Quebrar texto"
            on={Boolean(view.wrap)}
            onChange={(on) => set({ wrap: on })}
          />
        </>
      ) : null}
      <Toggle
        label="Mostrar ícone da página"
        on={view.showIcon !== false}
        onChange={(on) => set({ showIcon: on })}
      />
    </Group>
  );
}

const DIRECTIONS: { v: "asc" | "desc"; label: string }[] = [
  { v: "asc", label: "Crescente" },
  { v: "desc", label: "Decrescente" },
];

/** Notion's sort page: the current rule (direction, remove) and properties. */
function SortPage({
  db,
  view,
  set,
}: {
  db: Database;
  view: DbView;
  set: (p: Partial<DbView>) => void;
}) {
  const sort = view.sort;
  const col = sort ? db.columns.find((c) => c.id === sort.column) : undefined;
  return (
    <>
      {sort && col ? (
        <div className="mb-5">
          <SectionTitle title="Ordenado por" />
          <div className={LIST}>
            <div className={cn(ROW, "hover:bg-transparent")}>
              <Icon
                className="size-[18px] text-foreground/70"
                name={TYPE_ICON[col.type]}
              />
              <span className="flex-1 truncate">{col.name}</span>
              <Icon
                className="size-4 text-foreground/70"
                name={sort.dir === "asc" ? "IconArrowUp" : "IconArrowDown"}
              />
            </div>
            <div className="px-1.5 py-2">
              <Segmented
                onPick={(dir) => set({ sort: { ...sort, dir } })}
                options={DIRECTIONS}
                value={sort.dir}
              />
            </div>
            <button
              className={cn(ROW, "text-destructive")}
              onClick={() => set({ sort: null })}
              type="button"
            >
              <Icon className="size-[18px]" name="IconTrashCan" />
              Remover ordenação
            </button>
          </div>
        </div>
      ) : null}
      <ColumnList
        columns={db.columns}
        onPick={(id) =>
          id ? set({ sort: { column: id, dir: sort?.dir ?? "asc" } }) : null
        }
        selected={sort?.column}
        title={sort ? "Ordenar por outra propriedade" : "Ordenar por"}
      />
    </>
  );
}

const COMPACT = "(max-width: 767px)";

/** True on phones (the menus open as bottom sheets there). */
function useCompact() {
  const [compact, setCompact] = useState(false);
  useEffect(() => {
    const mq = window.matchMedia(COMPACT);
    const read = () => setCompact(mq.matches);
    read();
    mq.addEventListener("change", read);
    return () => mq.removeEventListener("change", read);
  }, []);
  return compact;
}

/**
 * The menu's container: a bottom sheet on phones (Notion-style, with a
 * grabber), a popover on larger screens. Both use the theme's solid
 * background so the database never shows through.
 */
function Panel({
  trigger,
  children,
  open,
  onOpenChange,
  align = "end",
}: {
  trigger: React.ReactElement;
  children: ReactNode;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  align?: "start" | "end";
}) {
  const compact = useCompact();
  if (compact) {
    return (
      <Sheet onOpenChange={onOpenChange} open={open}>
        <SheetTrigger render={trigger} />
        <SheetContent
          className="max-h-[88dvh] gap-0 overflow-y-auto rounded-t-[28px] border-border/60 bg-background px-4 pt-2 pb-[max(1.25rem,env(safe-area-inset-bottom))] shadow-2xl"
          showCloseButton={false}
          side="bottom"
        >
          <SheetTitle className="sr-only">Configurações da view</SheetTitle>
          <div className="mx-auto mb-3 h-1.5 w-10 shrink-0 rounded-full bg-foreground/15" />
          <div className="shrink-0">{children}</div>
        </SheetContent>
      </Sheet>
    );
  }
  return (
    <Popover onOpenChange={onOpenChange} open={open}>
      <PopoverTrigger render={trigger} />
      <PopoverContent
        align={align}
        className="max-h-[75vh] w-[340px] overflow-y-auto rounded-2xl border-border/60 bg-background p-3 shadow-xl"
      >
        {children}
      </PopoverContent>
    </Popover>
  );
}

// biome-ignore lint/complexity/noExcessiveCognitiveComplexity: one menu with a page per setting, like Notion's
export function ViewSettings({
  db,
  view,
  onChange,
}: {
  db: Database;
  view: DbView;
  onChange: (db: Database) => void;
}) {
  const [page, setPage] = useState<Page>("main");
  const set = (p: Partial<DbView>) =>
    onChange({
      ...db,
      views: db.views.map((v) => (v.id === view.id ? { ...v, ...p } : v)),
    });
  const hidden = new Set(view.hidden ?? []);
  const shown = db.columns.filter((c) => !hidden.has(c.id)).length;
  const back = () => setPage("main");
  const pickTo =
    (key: keyof DbView, then: Page = "main") =>
    (id: string | null) => {
      set({ [key]: id } as Partial<DbView>);
      setPage(then);
    };
  const toMap = () => setPage("map");
  let body: ReactNode = null;
  switch (page) {
    case "layout":
      body = (
        <>
          <Back onBack={back} title="Layout" />
          <LayoutGrid
            onPick={(t) => {
              // keep settings the view already has; fill in the missing ones
              const patch: Partial<DbView> = { type: t };
              for (const [k, v] of Object.entries(viewDefaults(db, t))) {
                const key = k as keyof DbView;
                if (view[key] == null) {
                  Object.assign(patch, { [key]: v });
                }
              }
              set(patch);
            }}
            value={view.type}
          />
          <DisplayToggles set={set} view={view} />
        </>
      );
      break;
    case "properties":
      body = (
        <>
          <Back onBack={back} title="Propriedades" />
          <PropertiesPage db={db} set={set} view={view} />
        </>
      );
      break;
    case "filter":
      body = (
        <>
          <Back onBack={back} title="Filtro" />
          <FilterPage db={db} set={set} view={view} />
        </>
      );
      break;
    case "sort":
      body = (
        <>
          <Back onBack={back} title="Ordenar" />
          <SortPage db={db} set={set} view={view} />
        </>
      );
      break;
    case "map":
      body = (
        <>
          <Back onBack={back} title="Mapa" />
          <MapPage db={db} go={setPage} set={set} view={view} />
        </>
      );
      break;
    case "chart":
      body = (
        <>
          <Back onBack={back} title="Gráfico" />
          <ChartPage db={db} go={setPage} set={set} view={view} />
        </>
      );
      break;
    case "group":
      body = (
        <>
          <Back onBack={back} title="Agrupar" />
          <ColumnList
            columns={db.columns.filter((c) => OPTION_TYPES.has(c.type))}
            none="Nenhum"
            onPick={pickTo("groupBy")}
            selected={view.groupBy}
            title="Agrupar por"
          />
          <p className="px-3.5 pt-3 text-muted-foreground text-xs">
            Cada opção vira uma coluna do quadro. Arraste os cartões entre
            colunas para mudar o valor.
          </p>
        </>
      );
      break;
    case "date":
    case "end":
      body = (
        <>
          <Back
            onBack={back}
            title={page === "date" ? "Data (início)" : "Data de fim"}
          />
          <ColumnList
            columns={of(db, ["date"])}
            none={page === "end" ? "Sem data de fim" : undefined}
            onPick={pickTo(page === "date" ? "dateColumn" : "endColumn")}
            selected={page === "date" ? view.dateColumn : view.endColumn}
          />
        </>
      );
      break;
    case "place":
      body = (
        <>
          <Back onBack={toMap} title="Local" />
          <ColumnList
            columns={of(db, ["place", "text"])}
            onPick={pickTo("placeColumn", "map")}
            selected={view.placeColumn}
            title="Endereço ou nome do lugar"
          />
        </>
      );
      break;
    case "lat":
    case "lng":
      body = (
        <>
          <Back
            onBack={toMap}
            title={page === "lat" ? "Latitude" : "Longitude"}
          />
          <ColumnList
            columns={of(db, ["number", "text"])}
            none="Nenhuma (usar o local)"
            onPick={pickTo(page === "lat" ? "latColumn" : "lngColumn", "map")}
            selected={page === "lat" ? view.latColumn : view.lngColumn}
            title="Coluna com números"
          />
        </>
      );
      break;
    case "cover":
      body = (
        <>
          <Back onBack={back} title="Imagem do card" />
          <ColumnList
            columns={of(db, ["files"])}
            none="Nenhuma"
            onPick={pickTo("coverColumn")}
            selected={view.coverColumn}
          />
        </>
      );
      break;
    case "chart-x":
    case "chart-y": {
      const s = view.chart ?? viewDefaults(db, "chart").chart;
      body = (
        <>
          <Back
            onBack={() => setPage("chart")}
            title={page === "chart-x" ? "Eixo X" : "Valor"}
          />
          <ColumnList
            columns={
              page === "chart-x"
                ? db.columns.filter(
                    (c) =>
                      OPTION_TYPES.has(c.type) ||
                      c.type === "date" ||
                      c.type === "checkbox"
                  )
                : of(db, ["number"])
            }
            none={page === "chart-y" ? "Contagem de itens" : undefined}
            onPick={(id) => {
              if (s) {
                set({
                  chart:
                    page === "chart-x"
                      ? { ...s, x: id ?? s.x }
                      : { ...s, y: id, agg: id ? "sum" : "count" },
                });
              }
              setPage("chart");
            }}
            selected={page === "chart-x" ? s?.x : s?.y}
            title={
              page === "chart-x"
                ? "Categorias (seleção, status, data…)"
                : "Somar uma propriedade numérica"
            }
          />
        </>
      );
      break;
    }
    default: {
      const remove = () => {
        const views = db.views.filter((v) => v.id !== view.id);
        onChange({ ...db, views, active: views[0]?.id ?? "" });
      };
      body = (
        <>
          <Header title="Configurações" />
          <Group>
            <div className="flex items-center gap-3 px-3.5 py-2">
              <Icon
                className="size-[18px] text-foreground/70"
                name={VIEW_ICON[view.type]}
              />
              <input
                aria-label="Nome da view"
                className="h-8 min-w-0 flex-1 bg-transparent font-medium text-[15px] outline-none md:text-sm"
                onChange={(e) => set({ name: e.target.value })}
                value={view.name}
              />
            </div>
          </Group>
          <Group>
            <Row
              icon={VIEW_ICON[view.type]}
              label="Layout"
              onClick={() => setPage("layout")}
              value={VIEW_LABEL[view.type]}
            />
            <Row
              icon="IconEyeOpen"
              label="Visibilidade de propriedades"
              onClick={() => setPage("properties")}
              value={String(shown)}
            />
            <Row
              icon="IconFilter2"
              label="Filtro"
              onClick={() => setPage("filter")}
              value={
                (view.filters ?? []).reduce((n, f) => n + f.values.length, 0) ||
                undefined
              }
            />
            <Row
              icon="IconArrowsRepeat"
              label="Ordenar"
              onClick={() => setPage("sort")}
              value={nameOf(db, view.sort?.column)}
            />
            {view.type === "board" ? (
              <Row
                icon="IconLayoutColumn"
                label="Agrupar por"
                onClick={() => setPage("group")}
                value={nameOf(db, view.groupBy)}
              />
            ) : null}
            {view.type === "calendar" || view.type === "timeline" ? (
              <Row
                icon="IconCalendar1"
                label={view.type === "calendar" ? "Mostrar por" : "Início"}
                onClick={() => setPage("date")}
                value={nameOf(db, view.dateColumn)}
              />
            ) : null}
            {view.type === "timeline" ? (
              <Row
                icon="IconCalendarCheck"
                label="Fim"
                onClick={() => setPage("end")}
                value={nameOf(db, view.endColumn)}
              />
            ) : null}
            {["gallery", "feed", "board"].includes(view.type) ? (
              <Row
                icon="IconImages1"
                label="Imagem do card"
                onClick={() => setPage("cover")}
                value={nameOf(db, view.coverColumn) ?? "Nenhuma"}
              />
            ) : null}
          </Group>
          {view.type === "map" ? (
            <Group title="Mapa">
              <Row
                icon="IconMap"
                label="Dados e aparência"
                onClick={() => setPage("map")}
                value={
                  MAP_STYLES.find(
                    (o) => o.v === { ...DEFAULT_MAP, ...view.map }.style
                  )?.label
                }
              />
            </Group>
          ) : null}
          {view.type === "chart" ? (
            <Group title="Gráfico">
              <Row
                icon="IconPieChart2"
                label="Tipo e dados"
                onClick={() => setPage("chart")}
                value={
                  CHART_KINDS.find(
                    (k) =>
                      k.kind ===
                      (view.chart ?? viewDefaults(db, "chart").chart)?.kind
                  )?.label
                }
              />
            </Group>
          ) : null}
          <DisplayToggles set={set} view={view} />
          <Group>
            <button
              className={ROW}
              onClick={() => {
                const copy = { ...newView(db, view.type), ...view };
                copy.id = newView(db, view.type).id;
                copy.name = `${view.name} (cópia)`;
                onChange({
                  ...db,
                  views: [...db.views, copy],
                  active: copy.id,
                });
              }}
              type="button"
            >
              <Icon
                className="size-[18px] text-foreground/70"
                name="IconSquareBehindSquare1"
              />
              Duplicar view
            </button>
            {db.views.length > 1 ? (
              <button
                className={cn(ROW, "text-destructive")}
                onClick={remove}
                type="button"
              >
                <Icon className="size-[18px]" name="IconTrashCan" />
                Apagar view
              </button>
            ) : null}
          </Group>
        </>
      );
    }
  }
  const trigger = (
    <button aria-label="Configurações da view" className={TOOL} type="button">
      <Icon className="size-4" name="IconSettingsSliderHor" />
    </button>
  );
  return (
    <Panel
      onOpenChange={(o) => {
        if (!o) {
          setPage("main");
        }
      }}
      trigger={trigger}
    >
      {body}
    </Panel>
  );
}

/** "+" next to the view tabs: Notion's layout picker for a new view. */
export function AddView({
  db,
  onChange,
}: {
  db: Database;
  onChange: (db: Database) => void;
}) {
  const [open, setOpen] = useState(false);
  return (
    <Panel
      align="start"
      onOpenChange={setOpen}
      open={open}
      trigger={
        <button
          aria-label="Nova view"
          className="inline-flex size-8 items-center justify-center rounded-lg text-muted-foreground hover:bg-muted hover:text-foreground"
          type="button"
        >
          <Icon className="size-4" name="IconPlusMedium" />
        </button>
      }
    >
      <Header title="Nova view" />
      <LayoutGrid
        onPick={(t) => {
          const v = newView(db, t);
          onChange({ ...db, views: [...db.views, v], active: v.id });
          setOpen(false);
        }}
      />
    </Panel>
  );
}
