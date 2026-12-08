"use client";

import {
  type DragEvent,
  type PointerEvent as ReactPointerEvent,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { AiChart } from "@/components/pages/ai/ai-chart";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { appLocale } from "@/lib/i18n/locale";
import { Icon } from "@/lib/icons";
import {
  type ColumnType,
  chartData,
  coordinates,
  type DbColumn,
  type DbRow,
  groupRows,
  isChecked,
  OPTION_TYPES,
  rowSpan,
  titleColumn,
} from "@/lib/notes/database";
import { cn } from "@/lib/utils";
import {
  BAND,
  BarPaint,
  CellEditor,
  CellView,
  chartColor,
  FileImage,
  OptionPill,
  Properties,
  RowTitle,
  rowColor,
  rowCover,
  rowName,
  TYPE_ICON,
  tone,
  type ViewProps,
} from "./note-database-cells";
import { NoteIcon } from "./note-hero";

const DAY = 86_400_000;
const MIN_WIDTH: Partial<Record<ColumnType, number>> = {
  title: 220,
  text: 260,
  secret: 190,
  relation: 180,
};

/* ---------------------------------- table --------------------------------- */

function EditableCell({
  row,
  col,
  setCell,
  wrap,
}: {
  row: DbRow;
  col: DbColumn;
  setCell: ViewProps["setCell"];
  wrap?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const value = row.cells[col.id] ?? "";
  if (col.type === "checkbox") {
    return (
      <button
        className="flex h-full min-h-10 w-full items-center px-3"
        onClick={() => setCell(row, col, isChecked(value) ? "No" : "Yes")}
        type="button"
      >
        <CellView col={col} value={value} />
      </button>
    );
  }
  if (col.type === "files") {
    return (
      <div className="flex min-h-10 items-center px-3">
        <CellView col={col} value={value} />
      </div>
    );
  }
  return (
    <Popover onOpenChange={setOpen} open={open}>
      <PopoverTrigger
        render={
          <button
            className={cn(
              "flex h-full min-h-10 w-full cursor-text items-center px-3 py-1.5 text-left text-[13.5px]",
              wrap && "[&_*]:whitespace-normal"
            )}
            type="button"
          >
            <CellView col={col} value={value} />
          </button>
        }
      />
      <PopoverContent align="start" className="w-auto p-2" side="bottom">
        <CellEditor
          col={col}
          onDone={(v, next) => {
            setCell(row, col, v, next);
            if (!OPTION_TYPES.has(col.type) || col.type === "select") {
              setOpen(false);
            }
          }}
          value={value}
        />
      </PopoverContent>
    </Popover>
  );
}

export function TableView({
  db,
  view,
  rows,
  columns,
  actions,
  setCell,
}: ViewProps) {
  const title = titleColumn(db);
  const lines = view.verticalLines !== false;
  return (
    <div className="overflow-x-auto rounded-xl border bg-card/40">
      <table className="w-full min-w-max border-collapse text-left">
        <thead>
          <tr className="border-b bg-muted/40">
            {columns.map((c) => (
              <th
                className={cn(
                  "h-9 px-3 font-normal text-[12.5px] text-muted-foreground",
                  lines && "border-r last:border-r-0",
                  c.id === title?.id &&
                    "sticky left-0 z-10 bg-muted/90 backdrop-blur"
                )}
                key={c.id}
                style={{ minWidth: c.width ?? MIN_WIDTH[c.type] ?? 140 }}
              >
                <span className="flex items-center gap-1.5">
                  <Icon className="size-3.5" name={TYPE_ICON[c.type]} />
                  <span className="truncate">{c.name}</span>
                  {view.sort?.column === c.id ? (
                    <Icon
                      className="size-3 text-foreground"
                      name={
                        view.sort.dir === "asc"
                          ? "IconArrowUp"
                          : "IconArrowDown"
                      }
                    />
                  ) : null}
                </span>
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr
              className="group border-b transition-colors last:border-b-0 hover:bg-muted/30"
              key={r.id}
            >
              {columns.map((c) =>
                c.id === title?.id ? (
                  <td
                    className={cn(
                      "sticky left-0 z-[1] bg-[color-mix(in_oklch,var(--background)_98%,var(--foreground))] p-0 group-hover:bg-muted/30",
                      lines && "border-r"
                    )}
                    key={c.id}
                  >
                    <div className="flex items-center gap-1 px-3 py-2">
                      <button
                        className="min-w-0 flex-1 text-left"
                        onClick={() => r.page && actions.open(r.page)}
                        type="button"
                      >
                        <RowTitle
                          actions={actions}
                          db={db}
                          row={r}
                          showIcon={view.showIcon !== false}
                        />
                      </button>
                      {r.page ? (
                        <button
                          className="shrink-0 rounded-md border bg-card px-1.5 py-0.5 text-[11px] text-muted-foreground opacity-0 shadow-sm transition-opacity hover:text-foreground group-hover:opacity-100"
                          onClick={() => r.page && actions.open(r.page)}
                          type="button"
                        >
                          Abrir
                        </button>
                      ) : null}
                    </div>
                  </td>
                ) : (
                  <td
                    className={cn(
                      "max-w-[360px] p-0 align-middle",
                      lines && "border-r last:border-r-0"
                    )}
                    key={c.id}
                  >
                    <EditableCell
                      col={c}
                      row={r}
                      setCell={setCell}
                      wrap={view.wrap}
                    />
                  </td>
                )
              )}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/* ---------------------------------- board --------------------------------- */

export function BoardView({
  db,
  view,
  rows,
  columns,
  actions,
  setCell,
  addRow,
}: ViewProps) {
  const group =
    db.columns.find((c) => c.id === view.groupBy && OPTION_TYPES.has(c.type)) ??
    db.columns.find((c) => OPTION_TYPES.has(c.type));
  const [over, setOver] = useState<string | null>(null);
  if (!group) {
    return (
      <Empty>
        Para o quadro, a base precisa de uma propriedade de seleção ou status.
      </Empty>
    );
  }
  const groups = groupRows(db, rows, group.id);
  const drop = (e: DragEvent, key: string) => {
    e.preventDefault();
    setOver(null);
    const row = db.rows.find(
      (r) => r.id === e.dataTransfer.getData("text/row")
    );
    if (row && (group.type === "select" || group.type === "status")) {
      setCell(row, group, key);
    }
  };
  return (
    <div className="-mx-1 flex gap-3 overflow-x-auto px-1 pb-2">
      {groups.map((g) => (
        // biome-ignore lint/a11y/noNoninteractiveElementInteractions: drop target of the board (cards are buttons)
        <section
          aria-label={g.key || `Sem ${group.name}`}
          className={cn(
            "flex w-64 shrink-0 flex-col gap-2 rounded-xl p-2 transition-colors",
            over === g.key ? "bg-foreground/10" : "bg-foreground/[0.03]"
          )}
          key={g.key || "_none"}
          onDragLeave={() => setOver(null)}
          onDragOver={(e) => {
            e.preventDefault();
            setOver(g.key);
          }}
          onDrop={(e) => drop(e, g.key)}
        >
          <div className="flex items-center gap-2 px-1 pt-1">
            {g.key ? (
              <OptionPill
                name={g.key}
                option={g.option ?? undefined}
                status={group.type === "status"}
              />
            ) : (
              <span className="text-muted-foreground text-sm">
                Sem {group.name}
              </span>
            )}
            <span className="text-muted-foreground text-xs">
              {g.rows.length}
            </span>
          </div>
          {g.rows.map((r) => {
            const cover = rowCover(r, view.coverColumn);
            return (
              <button
                className="flex flex-col gap-2 overflow-hidden rounded-lg border bg-card text-left shadow-xs transition-shadow hover:shadow-md"
                draggable
                key={r.id}
                onClick={() => r.page && actions.open(r.page)}
                onDragStart={(e) => e.dataTransfer.setData("text/row", r.id)}
                type="button"
              >
                {cover ? (
                  <FileImage className="h-28 w-full" src={cover} />
                ) : null}
                <div className="flex flex-col gap-2 p-3 pt-1 first:pt-3">
                  <RowTitle
                    actions={actions}
                    db={db}
                    row={r}
                    showIcon={view.showIcon !== false}
                  />
                  <Properties columns={columns} row={r} skip={group.id} />
                </div>
              </button>
            );
          })}
          <NewButton onClick={() => addRow({ [group.id]: g.key })} />
        </section>
      ))}
    </div>
  );
}

/* --------------------------------- gallery -------------------------------- */

export function GalleryView({ db, view, rows, columns, actions }: ViewProps) {
  return (
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
      {rows.map((r) => {
        const info = r.page ? actions.page(r.page) : undefined;
        const cover = rowCover(r, view.coverColumn);
        return (
          <button
            className="group flex flex-col overflow-hidden rounded-xl border bg-card text-left shadow-xs transition-all hover:-translate-y-0.5 hover:shadow-md"
            key={r.id}
            onClick={() => r.page && actions.open(r.page)}
            type="button"
          >
            {cover ? (
              <FileImage className="aspect-[16/10] w-full" src={cover} />
            ) : (
              <div
                className={cn(
                  "flex h-24 items-center justify-center bg-gradient-to-br to-transparent",
                  BAND[rowColor(db, r) ?? "gray"]
                )}
              >
                <span className="text-[40px] drop-shadow-sm">
                  {info?.icon ? (
                    <NoteIcon icon={info.icon} />
                  ) : (
                    <Icon
                      className="size-9 text-muted-foreground/60"
                      name="IconFileText"
                    />
                  )}
                </span>
              </div>
            )}
            <div className="flex flex-col gap-2 p-3">
              <RowTitle
                actions={actions}
                db={db}
                row={r}
                showIcon={Boolean(cover) && view.showIcon !== false}
              />
              <Properties columns={columns} max={4} row={r} />
            </div>
          </button>
        );
      })}
    </div>
  );
}

/* ---------------------------------- list ---------------------------------- */

export function ListView({ db, view, rows, columns, actions }: ViewProps) {
  const right = columns.filter(
    (c) => OPTION_TYPES.has(c.type) || c.type === "date" || c.type === "number"
  );
  return (
    <div className="divide-y rounded-xl border bg-card/40">
      {rows.map((r) => (
        <button
          className="flex w-full items-center gap-3 px-3 py-2.5 text-left hover:bg-muted/40"
          key={r.id}
          onClick={() => r.page && actions.open(r.page)}
          type="button"
        >
          <span className="min-w-0 flex-1">
            <RowTitle
              actions={actions}
              db={db}
              row={r}
              showIcon={view.showIcon !== false}
            />
          </span>
          <span className="hidden shrink-0 items-center gap-2 text-[12.5px] text-muted-foreground sm:flex">
            {right
              .slice(0, 4)
              .map((c) =>
                r.cells[c.id] ? (
                  <CellView col={c} key={c.id} value={r.cells[c.id] ?? ""} />
                ) : null
              )}
          </span>
        </button>
      ))}
    </div>
  );
}

/* ---------------------------------- feed ---------------------------------- */

const MD_NOISE = /(!?\[[^\]]*\]\([^)]*\)|[#>*_`~|]|<[^>]+>)/g;
const SPACES = /\s+/g;

export function FeedView({ db, view, rows, columns, actions }: ViewProps) {
  return (
    <div className="mx-auto flex max-w-2xl flex-col gap-4">
      {rows.map((r) => {
        const info = r.page ? actions.page(r.page) : undefined;
        const cover = rowCover(r, view.coverColumn);
        const text = (info?.content ?? "")
          .split("\n")
          .filter((l) => !l.startsWith("**"))
          .join(" ")
          .replace(MD_NOISE, " ")
          .replace(SPACES, " ")
          .trim()
          .slice(0, 320);
        return (
          <button
            className="flex flex-col gap-3 rounded-2xl border bg-card p-4 text-left shadow-xs transition-shadow hover:shadow-md"
            key={r.id}
            onClick={() => r.page && actions.open(r.page)}
            type="button"
          >
            <RowTitle actions={actions} db={db} row={r} size="lg" />
            <div className="flex flex-wrap gap-x-3 gap-y-1 text-[12.5px] text-muted-foreground">
              {columns
                .filter(
                  (c) =>
                    c.type !== "title" &&
                    c.type !== "secret" &&
                    c.type !== "files" &&
                    r.cells[c.id]
                )
                .slice(0, 5)
                .map((c) => (
                  <CellView col={c} key={c.id} value={r.cells[c.id] ?? ""} />
                ))}
            </div>
            {cover ? (
              <FileImage className="max-h-80 w-full rounded-xl" src={cover} />
            ) : null}
            {text ? (
              <p className="line-clamp-4 text-[14px] text-foreground/80 leading-relaxed">
                {text}
              </p>
            ) : null}
          </button>
        );
      })}
    </div>
  );
}

/* -------------------------------- calendar -------------------------------- */

const WEEKDAYS = ["dom", "seg", "ter", "qua", "qui", "sex", "sáb"];
const monthFmt = new Intl.DateTimeFormat(appLocale(), {
  month: "long",
  year: "numeric",
});
const dayStart = (t: number) => {
  const d = new Date(t);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
};
const isoDay = (t: number) => {
  const d = new Date(t);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};

/** Month to open on: today's, or the latest one with items. */
function startMonth(spans: number[]) {
  const now = new Date();
  const thisMonth = new Date(now.getFullYear(), now.getMonth(), 1).getTime();
  const nextMonth = new Date(
    now.getFullYear(),
    now.getMonth() + 1,
    1
  ).getTime();
  if (
    spans.length === 0 ||
    spans.some((s) => s >= thisMonth && s < nextMonth)
  ) {
    return thisMonth;
  }
  const latest = new Date(Math.max(...spans));
  return new Date(latest.getFullYear(), latest.getMonth(), 1).getTime();
}

export function CalendarView({ db, view, rows, actions, addRow }: ViewProps) {
  const col = db.columns.find((c) => c.id === view.dateColumn);
  const spans = useMemo(
    () =>
      rows
        .map((r) => ({ r, span: rowSpan(r, view.dateColumn, view.endColumn) }))
        .filter((x): x is { r: DbRow; span: NonNullable<typeof x.span> } =>
          Boolean(x.span)
        ),
    [rows, view.dateColumn, view.endColumn]
  );
  const [month, setMonth] = useState(() =>
    startMonth(spans.map((s) => s.span.start))
  );
  if (!col) {
    return (
      <Empty>Escolha uma propriedade de data nas configurações da view.</Empty>
    );
  }
  const first = new Date(month);
  const gridStart = new Date(first);
  gridStart.setDate(1 - first.getDay());
  const cells = Array.from({ length: 42 }, (_, i) => {
    const d = new Date(gridStart);
    d.setDate(gridStart.getDate() + i);
    return d.getTime();
  });
  const today = dayStart(Date.now());
  const move = (n: number) =>
    setMonth(new Date(first.getFullYear(), first.getMonth() + n, 1).getTime());
  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-center gap-2">
        <h4 className="font-semibold text-[15px] capitalize">
          {monthFmt.format(month)}
        </h4>
        <span className="text-muted-foreground text-xs">{col.name}</span>
        <div className="ml-auto flex items-center gap-1">
          <button
            aria-label="Mês anterior"
            className="rounded-md p-1.5 hover:bg-muted"
            onClick={() => move(-1)}
            type="button"
          >
            <Icon className="size-4" name="IconChevronLeft" />
          </button>
          <button
            className="rounded-md px-2 py-1 text-sm hover:bg-muted"
            onClick={() => setMonth(startMonth([]))}
            type="button"
          >
            Hoje
          </button>
          <button
            aria-label="Próximo mês"
            className="rounded-md p-1.5 hover:bg-muted"
            onClick={() => move(1)}
            type="button"
          >
            <Icon className="size-4" name="IconChevronRight" />
          </button>
        </div>
      </div>
      <div className="overflow-x-auto rounded-xl border bg-card/40">
        <div className="grid min-w-[640px] grid-cols-7">
          {WEEKDAYS.map((w) => (
            <div
              className="border-b px-2 py-1.5 text-muted-foreground text-xs"
              key={w}
            >
              {w}
            </div>
          ))}
          {cells.map((t) => {
            const inMonth = new Date(t).getMonth() === first.getMonth();
            const items = spans.filter(
              (s) => dayStart(s.span.start) <= t && dayStart(s.span.end) >= t
            );
            return (
              <div
                className={cn(
                  "group relative flex min-h-24 flex-col gap-1 border-r border-b p-1 last:border-r-0 [&:nth-child(7n)]:border-r-0",
                  !inMonth && "bg-muted/30"
                )}
                key={t}
              >
                <div className="flex items-center justify-between">
                  <span
                    className={cn(
                      "flex size-6 items-center justify-center rounded-full text-xs",
                      t === today &&
                        "bg-primary font-semibold text-primary-foreground",
                      !inMonth && "text-muted-foreground/60"
                    )}
                  >
                    {new Date(t).getDate()}
                  </span>
                  <button
                    aria-label="Novo neste dia"
                    className="rounded p-0.5 text-muted-foreground opacity-0 hover:bg-muted group-hover:opacity-100"
                    onClick={() => addRow({ [col.id]: isoDay(t) })}
                    type="button"
                  >
                    <Icon className="size-3.5" name="IconPlusSmall" />
                  </button>
                </div>
                {items.slice(0, 3).map(({ r }) => {
                  const color = rowColor(db, r);
                  return (
                    <button
                      className={cn(
                        "truncate rounded-md border bg-card px-1.5 py-0.5 text-left text-[12px] shadow-xs hover:bg-muted",
                        color && "border-l-[3px]"
                      )}
                      key={r.id}
                      onClick={() => r.page && actions.open(r.page)}
                      style={
                        color ? { borderLeftColor: tone(color) } : undefined
                      }
                      type="button"
                    >
                      <RowTitle
                        actions={actions}
                        db={db}
                        row={r}
                        showIcon={view.showIcon !== false}
                        size="sm"
                      />
                    </button>
                  );
                })}
                {items.length > 3 ? (
                  <span className="px-1 text-[11px] text-muted-foreground">
                    +{items.length - 3}
                  </span>
                ) : null}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}

/* -------------------------------- timeline -------------------------------- */

const shortFmt = new Intl.DateTimeFormat(appLocale(), {
  day: "numeric",
  month: "short",
});

export function TimelineView({ db, view, rows, actions }: ViewProps) {
  const items = rows
    .map((r) => ({ r, span: rowSpan(r, view.dateColumn, view.endColumn) }))
    .filter((x): x is { r: DbRow; span: NonNullable<typeof x.span> } =>
      Boolean(x.span)
    )
    .sort((a, b) => a.span.start - b.span.start);
  if (!view.dateColumn) {
    return (
      <Empty>Escolha uma propriedade de data nas configurações da view.</Empty>
    );
  }
  if (items.length === 0) {
    return <Empty>Nenhum item com data.</Empty>;
  }
  const from = dayStart(Math.min(...items.map((i) => i.span.start))) - 2 * DAY;
  const to = dayStart(Math.max(...items.map((i) => i.span.end))) + 3 * DAY;
  const days = Math.round((to - from) / DAY) + 1;
  let dayW = 36;
  if (days > 400) {
    dayW = 4;
  } else if (days > 120) {
    dayW = 8;
  } else if (days > 45) {
    dayW = 18;
  }
  const tickEvery = Math.max(1, Math.round(56 / dayW));
  const ticks = Array.from(
    { length: Math.ceil(days / tickEvery) },
    (_, i) => from + i * tickEvery * DAY
  );
  const today = dayStart(Date.now());
  return (
    <div className="overflow-x-auto rounded-xl border bg-card/40">
      <div className="relative" style={{ width: 220 + days * dayW }}>
        <div className="sticky top-0 z-10 flex border-b bg-muted/40 text-[11px] text-muted-foreground">
          <div className="sticky left-0 z-10 w-[220px] shrink-0 border-r bg-muted/90 px-3 py-2 backdrop-blur">
            {rows.length} itens
          </div>
          <div className="relative h-8 flex-1">
            {ticks.map((t) => (
              <span
                className="absolute top-2 whitespace-nowrap"
                key={t}
                style={{ left: ((t - from) / DAY) * dayW + 2 }}
              >
                {shortFmt.format(t)}
              </span>
            ))}
          </div>
        </div>
        {today >= from && today <= to ? (
          <div
            className="pointer-events-none absolute top-0 bottom-0 w-px bg-foreground/40"
            style={{ left: 220 + ((today - from) / DAY) * dayW + dayW / 2 }}
          />
        ) : null}
        {items.map(({ r, span }) => {
          const color = rowColor(db, r);
          return (
            <div className="flex h-10 border-b last:border-b-0" key={r.id}>
              <button
                className="sticky left-0 z-[1] w-[220px] shrink-0 border-r bg-[color-mix(in_oklch,var(--background)_98%,var(--foreground))] px-3 text-left hover:bg-muted/40"
                onClick={() => r.page && actions.open(r.page)}
                type="button"
              >
                <RowTitle
                  actions={actions}
                  db={db}
                  row={r}
                  showIcon={view.showIcon !== false}
                  size="sm"
                />
              </button>
              <div className="relative flex-1">
                <button
                  className="absolute top-1.5 flex h-7 items-center overflow-hidden rounded-md px-2 text-left text-[12px] text-primary-foreground shadow-xs hover:brightness-110"
                  onClick={() => r.page && actions.open(r.page)}
                  style={{
                    left: ((dayStart(span.start) - from) / DAY) * dayW,
                    width: Math.max(span.days * dayW, 24),
                  }}
                  title={rowName(db, r, actions)}
                  type="button"
                >
                  <BarPaint color={tone(color)} />
                  <span className="relative truncate">
                    {span.days * dayW > 70 ? rowName(db, r, actions) : ""}
                  </span>
                </button>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

/* ---------------------------------- chart --------------------------------- */

const valueFmt = new Intl.NumberFormat(undefined, { maximumFractionDigits: 2 });
const compactFmt = new Intl.NumberFormat(undefined, {
  notation: "compact",
  maximumFractionDigits: 1,
});

/** Bars that also go below zero (P&L), colored like their option. */
function Bars({
  points,
  colors,
  horizontal,
}: {
  points: { label: string; value: number }[];
  colors: string[];
  horizontal: boolean;
}) {
  const max = Math.max(0, ...points.map((p) => p.value));
  const min = Math.min(0, ...points.map((p) => p.value));
  const range = max - min || 1;
  if (horizontal) {
    return (
      <div className="flex flex-col gap-2 px-2 py-3">
        {points.map((p, i) => (
          <div className="flex items-center gap-3 text-[12.5px]" key={p.label}>
            <span className="w-28 shrink-0 truncate text-right text-muted-foreground">
              {p.label}
            </span>
            <div className="relative h-6 flex-1">
              <div
                className="absolute inset-y-0 w-px bg-border"
                style={{ left: `${(-min / range) * 100}%` }}
              />
              <div
                className="absolute inset-y-0.5 overflow-hidden rounded-md transition-all"
                style={{
                  left: `${((Math.min(0, p.value) - min) / range) * 100}%`,
                  width: `${(Math.abs(p.value) / range) * 100}%`,
                }}
              >
                <BarPaint color={colors[i] ?? chartColor(0)} />
              </div>
            </div>
            <span className="w-20 shrink-0 tabular-nums">
              {valueFmt.format(p.value)}
            </span>
          </div>
        ))}
      </div>
    );
  }
  const zero = (max / range) * 100;
  return (
    <div className="flex h-72 gap-2 px-2 pt-6 pb-2">
      <div className="relative w-12 shrink-0 text-[11px] text-muted-foreground">
        <span className="absolute top-0 right-1 -translate-y-1/2">
          {compactFmt.format(max)}
        </span>
        {min < 0 ? (
          <span className="absolute right-1 bottom-6 translate-y-1/2">
            {compactFmt.format(min)}
          </span>
        ) : null}
      </div>
      <div className="flex flex-1 items-stretch gap-3">
        {points.map((p, i) => (
          <div className="flex min-w-0 flex-1 flex-col" key={p.label}>
            <div className="relative flex-1">
              <div
                className="absolute inset-x-0 h-px bg-border"
                style={{ top: `${zero}%` }}
              />
              <div
                className="absolute inset-x-[12%] overflow-hidden rounded-md transition-all"
                style={{
                  top: `${((max - Math.max(0, p.value)) / range) * 100}%`,
                  height: `${Math.max((Math.abs(p.value) / range) * 100, 0.6)}%`,
                }}
                title={`${p.label}: ${valueFmt.format(p.value)}`}
              >
                <BarPaint
                  color={colors[i] ?? chartColor(0)}
                  down={p.value < 0}
                />
              </div>
              <span
                className="absolute inset-x-0 text-center text-[11px] tabular-nums"
                style={
                  p.value >= 0
                    ? {
                        bottom: `${100 - ((max - p.value) / range) * 100}%`,
                        transform: "translateY(-2px)",
                      }
                    : {
                        top: `calc(${((max - p.value) / range) * 100}% - 18px)`,
                        color: "var(--foreground)",
                      }
                }
              >
                {compactFmt.format(p.value)}
              </span>
            </div>
            <span className="mt-1 h-5 truncate text-center text-[12px] text-muted-foreground">
              {p.label}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}

export function ChartView({ db, view, rows }: ViewProps) {
  const s = view.chart;
  const x = db.columns.find((c) => c.id === s?.x);
  const y = s?.y ? db.columns.find((c) => c.id === s.y) : undefined;
  const points = useMemo(
    () => (s ? chartData(db, rows, s) : []),
    [db, rows, s]
  );
  if (!(s && x)) {
    return <Empty>Escolha o eixo do gráfico nas configurações da view.</Empty>;
  }
  if (points.length === 0) {
    return <Empty>Sem dados para o gráfico.</Empty>;
  }
  const label = y
    ? `${s.agg === "avg" ? "Média de" : "Soma de"} ${y.name}`
    : "Quantidade";
  const total = points.reduce((n, p) => n + p.value, 0);
  const header = (
    <div className="px-3 pt-3">
      <p className="font-semibold text-[15px]">{label}</p>
      <p className="text-muted-foreground text-xs">
        por {x.name} · total {valueFmt.format(total)}
      </p>
    </div>
  );
  if (s.kind === "bar" || s.kind === "bar-horizontal") {
    // the app's chart ramp; losses take a lighter shade below zero
    const colors = points.map((p, i) =>
      p.value < 0 ? chartColor(3) : chartColor(i === 0 ? 0 : i)
    );
    return (
      <div className="rounded-xl border bg-card/40">
        {header}
        <Bars
          colors={colors}
          horizontal={s.kind === "bar-horizontal"}
          points={points}
        />
      </div>
    );
  }
  const positive = points.filter((p) => s.kind !== "donut" || p.value > 0);
  const spec =
    s.kind === "donut"
      ? {
          type: "donut",
          title: label,
          description: `por ${x.name}`,
          slices: positive.map((p) => ({ label: p.label, value: p.value })),
        }
      : {
          type: "line",
          title: label,
          description: `por ${x.name} · total ${valueFmt.format(total)}`,
          x: "label",
          series: [{ key: "value", label }],
          data: positive.map((p) => ({
            label: p.label,
            value: Math.round(p.value * 100) / 100,
          })),
        };
  return (
    <div className="rounded-xl border bg-card/40 p-2">
      <AiChart complete source={JSON.stringify(spec)} />
    </div>
  );
}

/* ----------------------------------- map ---------------------------------- */

const GEO_CACHE = "cb:geo:v1";
const TILE = 256;
const MAX_ZOOM = 17;

function readGeo(): Record<string, [number, number] | null> {
  try {
    return JSON.parse(localStorage.getItem(GEO_CACHE) ?? "{}");
  } catch {
    return {};
  }
}

/** Address → coordinates (OpenStreetMap Nominatim, 1 request/s, cached). */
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
  return (p: string) => coordinates(p) ?? found[p] ?? null;
}

const project = (lat: number, lon: number, z: number) => {
  const s = TILE * 2 ** z;
  const sin = Math.sin((lat * Math.PI) / 180);
  return {
    x: ((lon + 180) / 360) * s,
    y: (0.5 - Math.log((1 + sin) / (1 - sin)) / (4 * Math.PI)) * s,
  };
};

export function MapView({ db, view, rows, actions }: ViewProps) {
  const col = db.columns.find((c) => c.id === view.placeColumn);
  const places = rows.map((r) => (col ? (r.cells[col.id] ?? "").trim() : ""));
  const locate = useGeocode([...new Set(places.filter(Boolean))]);
  const box = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ w: 640, h: 420 });
  const [zoom, setZoom] = useState<number | null>(null);
  const [offset, setOffset] = useState({ x: 0, y: 0 });
  const drag = useRef<{ x: number; y: number } | null>(null);
  const pins = rows
    .map((r, i) => ({ r, at: places[i] ? locate(places[i] ?? "") : null }))
    .filter((p): p is { r: DbRow; at: [number, number] } => Boolean(p.at));
  const ready = pins.length > 0;
  // measure once the map is on screen (not while it shows a message)
  useEffect(() => {
    const el = box.current;
    if (!(ready && el)) {
      return;
    }
    const measure = () => setSize({ w: el.clientWidth, h: el.clientHeight });
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [ready]);
  if (!col) {
    return (
      <Empty>Escolha uma propriedade de local nas configurações da view.</Empty>
    );
  }
  if (pins.length === 0) {
    return (
      <Empty>
        {places.some(Boolean)
          ? "Localizando os endereços…"
          : `Nenhum item com ${col.name} preenchido.`}
      </Empty>
    );
  }
  const lats = pins.map((p) => p.at[0]);
  const lons = pins.map((p) => p.at[1]);
  // zoom that fits every pin
  let fit = MAX_ZOOM;
  while (fit > 1) {
    const a = project(Math.max(...lats), Math.min(...lons), fit);
    const b = project(Math.min(...lats), Math.max(...lons), fit);
    if (b.x - a.x < size.w * 0.8 && b.y - a.y < size.h * 0.8) {
      break;
    }
    fit--;
  }
  const z = Math.min(MAX_ZOOM, Math.max(1, zoom ?? Math.min(fit, 14)));
  const c = project(
    (Math.max(...lats) + Math.min(...lats)) / 2,
    (Math.max(...lons) + Math.min(...lons)) / 2,
    z
  );
  const left = c.x - size.w / 2 - offset.x;
  const top = c.y - size.h / 2 - offset.y;
  const n = 2 ** z;
  const tiles: { x: number; y: number; key: string }[] = [];
  for (
    let tx = Math.floor(left / TILE);
    tx <= Math.floor((left + size.w) / TILE);
    tx++
  ) {
    for (
      let ty = Math.floor(top / TILE);
      ty <= Math.floor((top + size.h) / TILE);
      ty++
    ) {
      if (ty >= 0 && ty < n) {
        tiles.push({ x: tx, y: ty, key: `${z}/${tx}/${ty}` });
      }
    }
  }
  const onDown = (e: ReactPointerEvent) => {
    drag.current = { x: e.clientX - offset.x, y: e.clientY - offset.y };
    (e.target as Element).setPointerCapture?.(e.pointerId);
  };
  const onMove = (e: ReactPointerEvent) => {
    if (drag.current) {
      setOffset({
        x: e.clientX - drag.current.x,
        y: e.clientY - drag.current.y,
      });
    }
  };
  const setZ = (next: number) => {
    setZoom(Math.min(MAX_ZOOM, Math.max(1, next)));
    setOffset({ x: offset.x * 2 ** (next - z), y: offset.y * 2 ** (next - z) });
  };
  return (
    <div
      className="relative h-[420px] touch-none select-none overflow-hidden rounded-xl border bg-muted"
      onPointerDown={onDown}
      onPointerLeave={() => {
        drag.current = null;
      }}
      onPointerMove={onMove}
      onPointerUp={() => {
        drag.current = null;
      }}
      ref={box}
    >
      {tiles.map((t) => (
        // biome-ignore lint/performance/noImgElement: OpenStreetMap tiles
        <img
          alt=""
          className="pointer-events-none absolute"
          draggable={false}
          height={TILE}
          key={t.key}
          src={`https://tile.openstreetmap.org/${z}/${((t.x % n) + n) % n}/${t.y}.png`}
          style={{ left: t.x * TILE - left, top: t.y * TILE - top }}
          width={TILE}
        />
      ))}
      {pins.map(({ r, at }) => {
        const p = project(at[0], at[1], z);
        const color = tone(rowColor(db, r));
        return (
          <button
            className="group absolute -translate-x-1/2 -translate-y-full"
            key={r.id}
            onClick={() => r.page && actions.open(r.page)}
            onPointerDown={(e) => e.stopPropagation()}
            style={{ left: p.x - left, top: p.y - top }}
            type="button"
          >
            <span className="mb-1 hidden max-w-48 truncate rounded-md bg-popover px-2 py-1 text-[12px] shadow-md group-hover:block">
              {rowName(db, r, actions)}
            </span>
            <svg
              aria-hidden="true"
              className="mx-auto drop-shadow"
              height="30"
              viewBox="0 0 24 30"
              width="24"
            >
              <path
                d="M12 0C5.4 0 0 5.3 0 11.8 0 20.6 12 30 12 30s12-9.4 12-18.2C24 5.3 18.6 0 12 0z"
                style={{ fill: color }}
              />
              <circle cx="12" cy="11.5" fill="white" r="4.5" />
            </svg>
          </button>
        );
      })}
      <div className="absolute top-2 right-2 flex flex-col overflow-hidden rounded-lg border bg-popover shadow">
        <button
          aria-label="Aproximar"
          className="p-1.5 hover:bg-muted"
          onClick={() => setZ(z + 1)}
          onPointerDown={(e) => e.stopPropagation()}
          type="button"
        >
          <Icon className="size-4" name="IconPlusSmall" />
        </button>
        <button
          aria-label="Afastar"
          className="border-t p-1.5 hover:bg-muted"
          onClick={() => setZ(z - 1)}
          onPointerDown={(e) => e.stopPropagation()}
          type="button"
        >
          <Icon className="size-4" name="IconMinusSmall" />
        </button>
      </div>
      <span className="absolute right-1 bottom-1 rounded bg-popover/80 px-1 text-[10px] text-muted-foreground">
        © OpenStreetMap
      </span>
    </div>
  );
}

/* --------------------------------- shared --------------------------------- */

function Empty({ children }: { children: React.ReactNode }) {
  return (
    <p className="rounded-xl border p-6 text-center text-muted-foreground text-sm">
      {children}
    </p>
  );
}

export function NewButton({ onClick }: { onClick: () => void }) {
  return (
    <button
      className="flex items-center gap-1.5 rounded-lg px-2 py-1.5 text-muted-foreground text-sm hover:bg-muted hover:text-foreground"
      onClick={onClick}
      type="button"
    >
      <Icon className="size-4" name="IconPlusMedium" />
      Novo
    </button>
  );
}
