"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Icon } from "@/lib/icons";
import {
  activeView,
  type Database,
  type DbView,
  parseDatabase,
  titleColumn,
  viewColumns,
  visibleRows,
} from "@/lib/notes/database";
import { cn } from "@/lib/utils";
import {
  type DatabaseActions,
  TOOL,
  VIEW_ICON,
  type ViewProps,
} from "./note-database-cells";
import { MapView } from "./note-database-map";
import { AddView, ViewSettings } from "./note-database-settings";
import {
  BoardView,
  CalendarView,
  ChartView,
  FeedView,
  GalleryView,
  ListView,
  NewButton,
  TableView,
  TimelineView,
} from "./note-database-views";

export type { DatabaseActions } from "./note-database-cells";

/**
 * A Notion-style database inside a note: several saved views (table,
 * board, timeline, calendar, list, gallery, chart, feed, map), each with
 * its own filters, sort, grouping and visible properties. Every change is
 * written back into the note's ```database block.
 */

const RENDER: Record<DbView["type"], (p: ViewProps) => React.ReactNode> = {
  table: TableView,
  board: BoardView,
  timeline: TimelineView,
  calendar: CalendarView,
  list: ListView,
  gallery: GalleryView,
  chart: ChartView,
  feed: FeedView,
  map: MapView,
};

const NOOP: DatabaseActions = {
  save: () => undefined,
  page: () => undefined,
  open: () => undefined,
  createRow: () => "",
  renameRow: () => undefined,
  deleteRow: () => undefined,
};

export function DatabaseBlock({
  source,
  start,
  end,
  actions,
}: {
  source: string;
  start: number;
  end: number;
  actions?: DatabaseActions;
}) {
  const parsed = useMemo(() => parseDatabase(source), [source]);
  const [db, setDb] = useState(parsed);
  const [query, setQuery] = useState("");
  const [searching, setSearching] = useState(false);
  const pos = useRef({ start, end });
  pos.current = { start, end };
  useEffect(() => setDb(parsed), [parsed]);

  if (!db) {
    return (
      <pre className="my-3 overflow-x-auto rounded-2xl border bg-muted/60 p-4 font-mono text-xs">
        {source}
      </pre>
    );
  }
  const act = actions ?? NOOP;
  const change = (next: Database) => {
    setDb(next);
    act.save(pos.current.start, pos.current.end, JSON.stringify(next));
  };
  const view = activeView(db);
  const setCell: ViewProps["setCell"] = (row, col, value, nextCol) => {
    if (col.type === "title" && row.page) {
      act.renameRow(row.page, value);
    }
    change({
      ...db,
      columns: nextCol
        ? db.columns.map((c) => (c.id === col.id ? nextCol : c))
        : db.columns,
      rows: db.rows.map((r) =>
        r.id === row.id ? { ...r, cells: { ...r.cells, [col.id]: value } } : r
      ),
    });
  };
  const addRow = (preset: Record<string, string> = {}) => {
    if (!actions) {
      return;
    }
    const title = titleColumn(db);
    const page = act.createRow("Sem título");
    const cells: Record<string, string> = {};
    for (const c of db.columns) {
      cells[c.id] = preset[c.id] ?? "";
    }
    if (title) {
      cells[title.id] = "Sem título";
    }
    change({ ...db, rows: [...db.rows, { id: page, page, cells }] });
    act.open(page);
  };
  const rows = visibleRows(db, query, view);
  const columns = viewColumns(db, view);
  const props: ViewProps = {
    db,
    view,
    rows,
    columns,
    actions: act,
    onChange: change,
    setCell,
    addRow,
  };
  const Render = RENDER[view.type] ?? TableView;
  const filtered = (view.filters ?? []).reduce(
    (n, f) => n + f.values.length,
    0
  );
  return (
    <div className="not-prose my-5 flex flex-col gap-2">
      <div className="flex flex-wrap items-center gap-1 border-b pb-1.5">
        <div className="-mx-1 flex min-w-0 max-w-full items-center gap-0.5 overflow-x-auto px-1">
          {db.views.map((v) => (
            <button
              aria-label={v.name}
              aria-pressed={v.id === view.id}
              className={cn(
                "inline-flex h-8 shrink-0 items-center gap-1.5 rounded-lg px-2.5 text-sm transition-colors",
                v.id === view.id
                  ? "bg-muted font-medium text-foreground"
                  : "text-muted-foreground hover:bg-muted/60 hover:text-foreground"
              )}
              key={v.id}
              onClick={() => change({ ...db, active: v.id })}
              type="button"
            >
              <Icon className="size-4" name={VIEW_ICON[v.type]} />
              <span>{v.name}</span>
            </button>
          ))}
          {actions ? <AddView db={db} onChange={change} /> : null}
        </div>
        <div className="ml-auto flex items-center gap-0.5">
          {searching ? (
            <input
              autoFocus
              className="h-8 w-36 rounded-lg bg-muted/60 px-2.5 text-sm outline-none sm:w-48"
              onBlur={() => !query && setSearching(false)}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Buscar…"
              value={query}
            />
          ) : (
            <button
              aria-label="Buscar"
              className={TOOL}
              onClick={() => setSearching(true)}
              type="button"
            >
              <Icon className="size-4" name="IconMagnifyingGlass" />
            </button>
          )}
          {filtered > 0 ? (
            <button
              className={cn(TOOL, "text-foreground")}
              onClick={() =>
                change({
                  ...db,
                  views: db.views.map((v) =>
                    v.id === view.id ? { ...v, filters: [] } : v
                  ),
                })
              }
              title="Limpar filtros"
              type="button"
            >
              <Icon className="size-4" name="IconFilter2" />
              <span className="rounded-full bg-foreground/10 px-1.5 text-xs">
                {filtered}
              </span>
            </button>
          ) : null}
          <ViewSettings db={db} onChange={change} view={view} />
          {actions ? <NewButton onClick={() => addRow()} /> : null}
        </div>
      </div>
      <Render {...props} />
      <div className="px-1 text-muted-foreground text-xs">
        {rows.length === db.rows.length
          ? `${db.rows.length} registros`
          : `${rows.length} de ${db.rows.length} registros`}
      </div>
    </div>
  );
}
