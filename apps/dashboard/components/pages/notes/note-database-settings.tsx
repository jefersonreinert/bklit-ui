"use client";

import { type ReactNode, useState } from "react";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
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
  | "chart-x"
  | "chart-y";

const ROW =
  "flex w-full items-center gap-2.5 rounded-lg px-2 py-2 text-left text-sm hover:bg-muted";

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
      <Icon className="size-4 text-muted-foreground" name={icon} />
      <span className="flex-1">{label}</span>
      {value ? (
        <span className="max-w-32 truncate text-muted-foreground text-xs">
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

function Back({ title, onBack }: { title: string; onBack: () => void }) {
  return (
    <div className="mb-1 flex items-center gap-1 border-b pb-1.5">
      <button
        aria-label="Voltar"
        className="rounded-md p-1 hover:bg-muted"
        onClick={onBack}
        type="button"
      >
        <Icon className="size-4" name="IconChevronLeft" />
      </button>
      <span className="font-medium text-sm">{title}</span>
    </div>
  );
}

/** The 3×3 layout grid of Notion. */
export function LayoutGrid({
  value,
  onPick,
}: {
  value?: ViewType;
  onPick: (t: ViewType) => void;
}) {
  return (
    <div className="grid grid-cols-3 gap-1.5">
      {VIEW_TYPES.map((t) => (
        <button
          className={cn(
            "flex flex-col items-center gap-1 rounded-xl border px-1 py-2.5 text-xs transition-colors hover:bg-muted",
            value === t
              ? "border-foreground/60 bg-foreground/[0.06] text-foreground"
              : "text-muted-foreground"
          )}
          key={t}
          onClick={() => onPick(t)}
          type="button"
        >
          <Icon className="size-5" name={VIEW_ICON[t]} />
          {VIEW_LABEL[t]}
        </button>
      ))}
    </div>
  );
}

function ColumnList({
  columns,
  selected,
  onPick,
  none,
}: {
  columns: DbColumn[];
  selected?: string | null;
  onPick: (id: string | null) => void;
  none?: string;
}) {
  const [q, setQ] = useState("");
  const list = columns.filter((c) =>
    c.name.toLowerCase().includes(q.toLowerCase())
  );
  return (
    <div className="flex flex-col">
      <input
        className="mb-1 h-8 rounded-md bg-muted/60 px-2 text-sm outline-none"
        onChange={(e) => setQ(e.target.value)}
        placeholder="Buscar propriedade…"
        value={q}
      />
      <div className="max-h-72 overflow-y-auto">
        {none ? (
          <button className={ROW} onClick={() => onPick(null)} type="button">
            <span className="flex-1">{none}</span>
            {selected ? null : (
              <Icon className="size-3.5" name="IconCheckmark1Small" />
            )}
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
              className="size-4 text-muted-foreground"
              name={TYPE_ICON[c.type]}
            />
            <span className="flex-1 truncate">{c.name}</span>
            {selected === c.id ? (
              <Icon className="size-3.5" name="IconCheckmark1Small" />
            ) : null}
          </button>
        ))}
        {list.length === 0 && !none ? (
          <p className="px-2 py-3 text-muted-foreground text-xs">
            Nenhuma propriedade deste tipo.
          </p>
        ) : null}
      </div>
    </div>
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

function FilterPage({
  db,
  view,
  set,
}: {
  db: Database;
  view: DbView;
  set: (p: Partial<DbView>) => void;
}) {
  const cols = db.columns.filter(
    (c) => OPTION_TYPES.has(c.type) || c.type === "checkbox"
  );
  const toggle = (column: string, value: string) => {
    const filters = [...(view.filters ?? [])];
    const f = filters.find((x) => x.column === column) ?? {
      column,
      values: [],
    };
    const values = f.values.includes(value)
      ? f.values.filter((v) => v !== value)
      : [...f.values, value];
    set({
      filters: [
        ...filters.filter((x) => x.column !== column),
        { column, values },
      ],
    });
  };
  if (cols.length === 0) {
    return (
      <p className="px-2 py-3 text-muted-foreground text-xs">
        Filtros usam propriedades de seleção, status, relação ou caixa.
      </p>
    );
  }
  return (
    <div className="max-h-80 overflow-y-auto">
      {cols.map((c) => {
        const values =
          c.type === "checkbox"
            ? ["Yes", "No"]
            : (c.options ?? []).map((o) => o.name);
        const chosen =
          view.filters?.find((f) => f.column === c.id)?.values ?? [];
        return (
          <div className="mb-2" key={c.id}>
            <p className="px-1.5 pb-1 font-medium text-muted-foreground text-xs">
              {c.name}
            </p>
            {values.map((v) => (
              <button
                className="flex w-full items-center gap-2 rounded-md px-1.5 py-1 text-sm hover:bg-muted"
                key={v}
                onClick={() => toggle(c.id, v)}
                type="button"
              >
                <span
                  className={cn(
                    "inline-flex size-4 items-center justify-center rounded-[5px] border",
                    chosen.includes(v)
                      ? "border-primary bg-primary text-primary-foreground"
                      : "border-muted-foreground/40"
                  )}
                >
                  {chosen.includes(v) ? (
                    <Icon className="size-3" name="IconCheckmark1Small" />
                  ) : null}
                </span>
                <Pill name={v} option={c.options?.find((o) => o.name === v)} />
              </button>
            ))}
          </div>
        );
      })}
      {(view.filters ?? []).some((f) => f.values.length > 0) ? (
        <button
          className={cn(ROW, "text-muted-foreground")}
          onClick={() => set({ filters: [] })}
          type="button"
        >
          Limpar filtros
        </button>
      ) : null}
    </div>
  );
}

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
  const aggs: { a: Aggregate; label: string }[] = [
    { a: "count", label: "Contar" },
    { a: "sum", label: "Somar" },
    { a: "avg", label: "Média" },
  ];
  return (
    <>
      <div className="grid grid-cols-4 gap-1 pb-1">
        {CHART_KINDS.map((k) => (
          <button
            aria-label={k.label}
            className={cn(
              "flex flex-col items-center gap-1 rounded-lg border p-1.5 text-[10px]",
              s.kind === k.kind
                ? "border-foreground/60 bg-foreground/[0.06] text-foreground"
                : "text-muted-foreground hover:bg-muted"
            )}
            key={k.kind}
            onClick={() => setChart({ kind: k.kind })}
            type="button"
          >
            <Icon className="size-4" name={k.icon} />
            {k.label.split(" ")[0]}
          </button>
        ))}
      </div>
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
      {s.y ? (
        <div className="flex gap-1 px-2 py-1">
          {aggs.map((a) => (
            <button
              className={cn(
                "flex-1 rounded-md border px-2 py-1 text-xs",
                s.agg === a.a ? "border-foreground" : "text-muted-foreground"
              )}
              key={a.a}
              onClick={() => setChart({ agg: a.a })}
              type="button"
            >
              {a.label}
            </button>
          ))}
        </div>
      ) : null}
      {db.columns.find((c) => c.id === s.x)?.type === "date" ? (
        <Toggle
          label="Acumulado"
          on={Boolean(s.cumulative)}
          onChange={(on) => setChart({ cumulative: on })}
        />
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

function MapPage({
  view,
  set,
}: {
  view: DbView;
  set: (p: Partial<DbView>) => void;
}) {
  const m = { ...DEFAULT_MAP, ...view.map };
  const setMap = (p: Partial<MapSettings>) => set({ map: { ...m, ...p } });
  return (
    <>
      <p className="px-2 pt-1 text-muted-foreground text-xs">Estilo</p>
      <Segmented
        onPick={(v) => setMap({ style: v })}
        options={MAP_STYLES}
        value={m.style}
      />
      <p className="px-2 pt-1 text-muted-foreground text-xs">Câmera</p>
      <Segmented
        onPick={(v) => setMap({ camera: v })}
        options={MAP_CAMERAS}
        value={m.camera}
      />
      <p className="px-2 pt-1 text-muted-foreground text-xs">Marcador</p>
      <Segmented
        onPick={(v) => setMap({ marker: v })}
        options={MAP_MARKERS.slice(0, 3)}
        value={m.marker}
      />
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
    </>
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
  const pickTo = (key: keyof DbView) => (id: string | null) => {
    set({ [key]: id } as Partial<DbView>);
    back();
  };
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
              back();
            }}
            value={view.type}
          />
        </>
      );
      break;
    case "properties":
      body = (
        <>
          <Back onBack={back} title="Visibilidade de propriedades" />
          <div className="flex justify-end px-1 pb-1">
            <button
              className="text-muted-foreground text-xs underline-offset-2 hover:text-foreground hover:underline"
              onClick={() =>
                set({
                  hidden:
                    hidden.size > 0
                      ? []
                      : db.columns
                          .filter((c) => c.type !== "title")
                          .map((c) => c.id),
                })
              }
              type="button"
            >
              {hidden.size > 0 ? "Mostrar todas" : "Ocultar todas"}
            </button>
          </div>
          <div className="max-h-80 overflow-y-auto">
            {db.columns.map((c) => (
              <button
                className={cn(ROW, "disabled:opacity-60")}
                disabled={c.type === "title"}
                key={c.id}
                onClick={() =>
                  set({
                    hidden: hidden.has(c.id)
                      ? [...hidden].filter((h) => h !== c.id)
                      : [...hidden, c.id],
                  })
                }
                type="button"
              >
                <Icon
                  className="size-4 text-muted-foreground"
                  name={TYPE_ICON[c.type]}
                />
                <span className="flex-1 truncate">{c.name}</span>
                <Icon
                  className={cn(
                    "size-4",
                    hidden.has(c.id) && "text-muted-foreground/50"
                  )}
                  name={hidden.has(c.id) ? "IconEyeClosed" : "IconEyeOpen"}
                />
              </button>
            ))}
          </div>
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
          <ColumnList
            columns={db.columns}
            none="Sem ordenação"
            onPick={(id) =>
              set({
                sort: id
                  ? {
                      column: id,
                      dir:
                        view.sort?.column === id && view.sort.dir === "asc"
                          ? "desc"
                          : "asc",
                    }
                  : null,
              })
            }
            selected={view.sort?.column}
          />
          {view.sort ? (
            <p className="px-2 pt-1 text-muted-foreground text-xs">
              {view.sort.dir === "asc" ? "Crescente" : "Decrescente"} · toque de
              novo para inverter
            </p>
          ) : null}
        </>
      );
      break;
    case "group":
      body = (
        <>
          <Back onBack={back} title="Agrupar por" />
          <ColumnList
            columns={db.columns.filter((c) => OPTION_TYPES.has(c.type))}
            none="Nenhum"
            onPick={pickTo("groupBy")}
            selected={view.groupBy}
          />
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
          <Back onBack={back} title="Local" />
          <ColumnList
            columns={of(db, ["place", "text"])}
            onPick={pickTo("placeColumn")}
            selected={view.placeColumn}
          />
        </>
      );
      break;
    case "lat":
    case "lng":
      body = (
        <>
          <Back
            onBack={back}
            title={page === "lat" ? "Latitude" : "Longitude"}
          />
          <ColumnList
            columns={of(db, ["number", "text"])}
            none="Nenhuma (usar o local)"
            onPick={pickTo(page === "lat" ? "latColumn" : "lngColumn")}
            selected={page === "lat" ? view.latColumn : view.lngColumn}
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
            onBack={() => setPage("main")}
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
              back();
            }}
            selected={page === "chart-x" ? s?.x : s?.y}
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
          <input
            aria-label="Nome da view"
            className="mb-1 h-9 w-full rounded-lg bg-muted/60 px-2.5 font-medium text-sm outline-none"
            onChange={(e) => set({ name: e.target.value })}
            value={view.name}
          />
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
          {view.type === "map" ? (
            <>
              <Row
                icon="IconMapPin"
                label="Local"
                onClick={() => setPage("place")}
                value={nameOf(db, view.placeColumn)}
              />
              <Row
                icon="IconArrowsAllSides"
                label="Latitude"
                onClick={() => setPage("lat")}
                value={nameOf(db, view.latColumn) ?? "—"}
              />
              <Row
                icon="IconArrowsAllSides"
                label="Longitude"
                onClick={() => setPage("lng")}
                value={nameOf(db, view.lngColumn) ?? "—"}
              />
              <MapPage set={set} view={view} />
            </>
          ) : null}
          {["gallery", "feed", "board"].includes(view.type) ? (
            <Row
              icon="IconImages1"
              label="Imagem do card"
              onClick={() => setPage("cover")}
              value={nameOf(db, view.coverColumn) ?? "Nenhuma"}
            />
          ) : null}
          {view.type === "chart" ? (
            <ChartPage db={db} go={setPage} set={set} view={view} />
          ) : null}
          <div className="my-1 border-t" />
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
          <div className="my-1 border-t" />
          <button
            className={ROW}
            onClick={() => {
              const copy = { ...newView(db, view.type), ...view };
              copy.id = newView(db, view.type).id;
              copy.name = `${view.name} (cópia)`;
              onChange({ ...db, views: [...db.views, copy], active: copy.id });
            }}
            type="button"
          >
            <Icon
              className="size-4 text-muted-foreground"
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
              <Icon className="size-4" name="IconTrashCan" />
              Apagar view
            </button>
          ) : null}
        </>
      );
    }
  }
  return (
    <Popover onOpenChange={(o) => !o && setPage("main")}>
      <PopoverTrigger
        render={
          <button
            aria-label="Configurações da view"
            className={TOOL}
            type="button"
          >
            <Icon className="size-4" name="IconSettingsSliderHor" />
          </button>
        }
      />
      <PopoverContent align="end" className="w-[300px] p-2">
        {body}
      </PopoverContent>
    </Popover>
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
    <Popover onOpenChange={setOpen} open={open}>
      <PopoverTrigger
        render={
          <button
            aria-label="Nova view"
            className="inline-flex size-8 items-center justify-center rounded-lg text-muted-foreground hover:bg-muted hover:text-foreground"
            type="button"
          >
            <Icon className="size-4" name="IconPlusMedium" />
          </button>
        }
      />
      <PopoverContent align="start" className="w-[300px] p-2">
        <p className="px-1 pb-2 font-medium text-sm">Nova view</p>
        <LayoutGrid
          onPick={(t) => {
            const v = newView(db, t);
            onChange({ ...db, views: [...db.views, v], active: v.id });
            setOpen(false);
          }}
        />
      </PopoverContent>
    </Popover>
  );
}
