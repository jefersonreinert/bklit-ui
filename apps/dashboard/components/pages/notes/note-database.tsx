"use client";

import {
  type DragEvent,
  type ReactNode,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { Icon, type IconName } from "@/lib/icons";
import {
  type ColumnType,
  type Database,
  type DbColumn,
  type DbOption,
  type DbRow,
  dateValue,
  groupRows,
  isChecked,
  listValues,
  type OptionColor,
  parseDatabase,
  titleColumn,
  type ViewType,
  visibleRows,
  withOption,
} from "@/lib/notes/database";
import { cn } from "@/lib/utils";
import { NoteIcon } from "./note-hero";

/**
 * A Notion-style database inside a note: table, board, gallery and list
 * views, search, filters, sort, grouping, hidden properties, inline cell
 * editing and new rows (each row is a sub-page). Every change is written
 * back into the note's ```database block.
 */

export interface DatabaseActions {
  /** Rewrites the block (lines start…end of the note) with new JSON. */
  save: (start: number, end: number, json: string) => void;
  /** Current title/icon of a row's page. */
  page: (id: string) => { title: string; icon?: string } | undefined;
  open: (id: string) => void;
  /** Creates the row's sub-page; returns its id. */
  createRow: (title: string) => string;
  renameRow: (id: string, title: string) => void;
  deleteRow: (id: string) => void;
}

const PILL: Record<OptionColor, string> = {
  gray: "bg-zinc-500/15 text-zinc-700 dark:text-zinc-300",
  brown: "bg-amber-900/15 text-amber-900 dark:text-amber-200",
  orange: "bg-orange-500/15 text-orange-700 dark:text-orange-300",
  yellow: "bg-yellow-500/20 text-yellow-800 dark:text-yellow-200",
  green: "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300",
  blue: "bg-sky-500/15 text-sky-700 dark:text-sky-300",
  purple: "bg-violet-500/15 text-violet-700 dark:text-violet-300",
  pink: "bg-pink-500/15 text-pink-700 dark:text-pink-300",
  red: "bg-red-500/15 text-red-700 dark:text-red-300",
};
const DOT: Record<OptionColor, string> = {
  gray: "bg-zinc-400",
  brown: "bg-amber-800",
  orange: "bg-orange-500",
  yellow: "bg-yellow-500",
  green: "bg-emerald-500",
  blue: "bg-sky-500",
  purple: "bg-violet-500",
  pink: "bg-pink-500",
  red: "bg-red-500",
};
const BAND: Record<OptionColor, string> = {
  gray: "from-zinc-400/30",
  brown: "from-amber-800/30",
  orange: "from-orange-400/35",
  yellow: "from-yellow-400/35",
  green: "from-emerald-400/35",
  blue: "from-sky-400/35",
  purple: "from-violet-400/35",
  pink: "from-pink-400/35",
  red: "from-red-400/35",
};

const TYPE_ICON: Record<ColumnType, IconName> = {
  title: "IconFileText",
  text: "IconNoteText",
  select: "IconChevronDownSmall",
  multi_select: "IconListBullets",
  status: "IconLoadingCircle",
  number: "IconCalculator",
  date: "IconCalendar1",
  url: "IconChainLink1",
  email: "IconEmail1",
  phone: "IconPhone",
  checkbox: "IconSquareCheck",
  secret: "IconKey1",
};
const TYPE_LABEL: Record<ColumnType, string> = {
  title: "Título",
  text: "Texto",
  select: "Seleção",
  multi_select: "Seleção múltipla",
  status: "Status",
  number: "Número",
  date: "Data",
  url: "Link",
  email: "E-mail",
  phone: "Telefone",
  checkbox: "Caixa de seleção",
  secret: "Credencial (oculta)",
};
const VIEWS: { type: ViewType; label: string; icon: IconName }[] = [
  { type: "table", label: "Tabela", icon: "IconTable" },
  { type: "board", label: "Quadro", icon: "IconLayoutColumn" },
  { type: "gallery", label: "Galeria", icon: "IconImages1" },
  { type: "list", label: "Lista", icon: "IconListBullets" },
];
const MIN_WIDTH: Partial<Record<ColumnType, number>> = {
  title: 220,
  text: 260,
  secret: 190,
};
const URL_SCHEME = /^https?:\/\/(www\.)?/;
const SELECTS = new Set<ColumnType>(["select", "status", "multi_select"]);
const TOOL =
  "inline-flex h-8 items-center gap-1.5 rounded-lg px-2.5 text-muted-foreground text-sm transition-colors hover:bg-muted hover:text-foreground";
const dateFmt = new Intl.DateTimeFormat(undefined, {
  day: "numeric",
  month: "short",
  year: "numeric",
});

/* --------------------------------- cells --------------------------------- */

function Pill({ option, name }: { option?: DbOption; name: string }) {
  return (
    <span
      className={cn(
        "inline-flex max-w-full items-center gap-1.5 truncate rounded-md px-2 py-0.5 font-medium text-[12.5px] leading-5",
        PILL[option?.color ?? "gray"]
      )}
    >
      {name}
    </span>
  );
}

function StatusPill({ option, name }: { option?: DbOption; name: string }) {
  const color = option?.color ?? "gray";
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 font-medium text-[12.5px] leading-5",
        PILL[color]
      )}
    >
      <span className={cn("size-1.5 rounded-full", DOT[color])} />
      {name}
    </span>
  );
}

function OptionPill({
  name,
  option,
  status,
}: {
  name: string;
  option?: DbOption;
  status: boolean;
}) {
  return status ? (
    <StatusPill name={name} option={option} />
  ) : (
    <Pill name={name} option={option} />
  );
}

function SecretCell({ value }: { value: string }) {
  const [shown, setShown] = useState(false);
  const [copied, setCopied] = useState(false);
  if (!value) {
    return null;
  }
  return (
    <span className="flex min-w-0 items-center gap-1">
      <span
        className={cn(
          "min-w-0 flex-1 truncate font-mono text-[12.5px]",
          !shown && "text-muted-foreground tracking-widest"
        )}
        title={shown ? value : undefined}
      >
        {shown ? value : "••••••••••"}
      </span>
      <button
        aria-label={shown ? "Ocultar" : "Mostrar"}
        className="rounded-md p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
        onClick={(e) => {
          e.stopPropagation();
          setShown((s) => !s);
        }}
        type="button"
      >
        <Icon
          className="size-3.5"
          name={shown ? "IconEyeClosed" : "IconEyeOpen"}
        />
      </button>
      <button
        aria-label="Copiar"
        className="rounded-md p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
        onClick={(e) => {
          e.stopPropagation();
          navigator.clipboard?.writeText(value).then(() => {
            setCopied(true);
            setTimeout(() => setCopied(false), 1200);
          });
        }}
        type="button"
      >
        <Icon
          className="size-3.5"
          name={copied ? "IconCheckmark1Small" : "IconSquareBehindSquare1"}
        />
      </button>
    </span>
  );
}

function CellView({ col, value }: { col: DbColumn; value: string }) {
  if (!value && col.type !== "checkbox") {
    return null;
  }
  const opt = (n: string) => col.options?.find((o) => o.name === n);
  switch (col.type) {
    case "select":
      return <Pill name={value} option={opt(value)} />;
    case "status":
      return <StatusPill name={value} option={opt(value)} />;
    case "multi_select":
      return (
        <span className="flex flex-wrap gap-1">
          {listValues(value).map((v) => (
            <Pill key={v} name={v} option={opt(v)} />
          ))}
        </span>
      );
    case "checkbox":
      return (
        <span
          className={cn(
            "inline-flex size-4 items-center justify-center rounded-[5px] border",
            isChecked(value)
              ? "border-sky-500 bg-sky-500 text-white"
              : "border-muted-foreground/40"
          )}
        >
          {isChecked(value) ? (
            <Icon className="size-3" name="IconCheckmark1Small" />
          ) : null}
        </span>
      );
    case "date": {
      const t = dateValue(value);
      return (
        <span className="truncate">
          {Number.isNaN(t) ? value : dateFmt.format(t)}
        </span>
      );
    }
    case "url":
      return (
        <a
          className="truncate text-foreground/80 underline decoration-muted-foreground/40 underline-offset-2 hover:text-foreground"
          href={value}
          onClick={(e) => e.stopPropagation()}
          rel="noopener noreferrer"
          target="_blank"
        >
          {value.replace(URL_SCHEME, "")}
        </a>
      );
    case "email":
      return (
        <a
          className="truncate underline decoration-muted-foreground/40 underline-offset-2"
          href={`mailto:${value}`}
          onClick={(e) => e.stopPropagation()}
        >
          {value}
        </a>
      );
    case "number":
      return <span className="block text-right tabular-nums">{value}</span>;
    case "secret":
      return <SecretCell value={value} />;
    default:
      return <span className="line-clamp-2 break-words">{value}</span>;
  }
}

/** Editor of one cell (in a popover). */
function CellEditor({
  col,
  value,
  onDone,
}: {
  col: DbColumn;
  value: string;
  onDone: (value: string, col?: DbColumn) => void;
}) {
  const [draft, setDraft] = useState(value);
  const [search, setSearch] = useState("");
  if (SELECTS.has(col.type)) {
    const multi = col.type === "multi_select";
    const chosen = multi ? listValues(draft) : [draft];
    const pick = (name: string) => {
      if (!multi) {
        onDone(name === draft ? "" : name, withOption(col, name));
        return;
      }
      const next = chosen.includes(name)
        ? chosen.filter((c) => c !== name)
        : [...chosen.filter(Boolean), name];
      setDraft(next.join(", "));
      onDone(next.join(", "), withOption(col, name));
    };
    const list = (col.options ?? []).filter((o) =>
      o.name.toLowerCase().includes(search.toLowerCase())
    );
    const exists = (col.options ?? []).some(
      (o) => o.name.toLowerCase() === search.trim().toLowerCase()
    );
    return (
      <div className="flex w-60 flex-col gap-1">
        <input
          autoFocus
          className="h-8 rounded-md bg-muted/60 px-2 text-sm outline-none"
          onChange={(e) => setSearch(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && search.trim()) {
              pick(list[0]?.name ?? search.trim());
              setSearch("");
            }
          }}
          placeholder="Buscar ou criar opção"
          value={search}
        />
        <div className="max-h-64 overflow-y-auto">
          {list.map((o) => (
            <button
              className="flex w-full items-center justify-between rounded-md px-1.5 py-1 hover:bg-muted"
              key={o.name}
              onClick={() => pick(o.name)}
              type="button"
            >
              {col.type === "status" ? (
                <StatusPill name={o.name} option={o} />
              ) : (
                <Pill name={o.name} option={o} />
              )}
              {chosen.includes(o.name) ? (
                <Icon className="size-3.5" name="IconCheckmark1Small" />
              ) : null}
            </button>
          ))}
          {search.trim() && !exists ? (
            <button
              className="flex w-full items-center gap-2 rounded-md px-1.5 py-1.5 text-sm hover:bg-muted"
              onClick={() => {
                pick(search.trim());
                setSearch("");
              }}
              type="button"
            >
              <span className="text-muted-foreground">Criar</span>
              <Pill name={search.trim()} />
            </button>
          ) : null}
        </div>
      </div>
    );
  }
  const long = col.type === "text" || col.type === "secret";
  const commit = () => onDone(draft.trim());
  return (
    <div className="flex w-72 flex-col gap-2">
      {long ? (
        <textarea
          autoFocus
          className="min-h-24 rounded-md bg-muted/60 p-2 text-sm outline-none"
          onBlur={commit}
          onChange={(e) => setDraft(e.target.value)}
          value={draft}
        />
      ) : (
        <input
          autoFocus
          className="h-9 rounded-md bg-muted/60 px-2 text-sm outline-none"
          inputMode={col.type === "number" ? "decimal" : undefined}
          onBlur={commit}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              commit();
            }
          }}
          placeholder={col.type === "date" ? "2026-12-07" : col.name}
          type={col.type === "date" ? "date" : "text"}
          value={
            col.type === "date" && draft && !Number.isNaN(dateValue(draft))
              ? new Date(dateValue(draft)).toISOString().slice(0, 10)
              : draft
          }
        />
      )}
    </div>
  );
}

/* ------------------------------ menus / bars ----------------------------- */

function ColumnMenu({
  db,
  col,
  onChange,
  children,
}: {
  db: Database;
  col: DbColumn;
  onChange: (db: Database) => void;
  children: ReactNode;
}) {
  const setView = (view: Database["view"]) => onChange({ ...db, view });
  const setCol = (next: Partial<DbColumn>) =>
    onChange({
      ...db,
      columns: db.columns.map((c) => (c.id === col.id ? { ...c, ...next } : c)),
    });
  return (
    <DropdownMenu>
      <DropdownMenuTrigger render={children as React.ReactElement} />
      <DropdownMenuContent align="start" className="w-56">
        <DropdownMenuLabel>{col.name}</DropdownMenuLabel>
        <DropdownMenuItem
          onClick={() =>
            setView({ ...db.view, sort: { column: col.id, dir: "asc" } })
          }
        >
          <Icon className="size-4" name="IconArrowUp" /> Ordenar crescente
        </DropdownMenuItem>
        <DropdownMenuItem
          onClick={() =>
            setView({ ...db.view, sort: { column: col.id, dir: "desc" } })
          }
        >
          <Icon className="size-4" name="IconArrowDown" /> Ordenar decrescente
        </DropdownMenuItem>
        {SELECTS.has(col.type) ? (
          <DropdownMenuItem
            onClick={() => setView({ ...db.view, groupBy: col.id })}
          >
            <Icon className="size-4" name="IconLayoutColumn" /> Agrupar por{" "}
            {col.name}
          </DropdownMenuItem>
        ) : null}
        {col.type === "title" ? null : (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuLabel className="text-xs">Tipo</DropdownMenuLabel>
            {(
              [
                "text",
                "select",
                "status",
                "multi_select",
                "number",
                "date",
                "url",
                "email",
                "checkbox",
                "secret",
              ] as ColumnType[]
            ).map((t) => (
              <DropdownMenuItem
                key={t}
                onClick={() => {
                  const next: DbColumn = { ...col, type: t };
                  if (SELECTS.has(t)) {
                    let withOpts: DbColumn = {
                      ...next,
                      options: col.options ?? [],
                    };
                    for (const r of db.rows) {
                      withOpts = withOption(withOpts, r.cells[col.id] ?? "");
                    }
                    setCol(withOpts);
                  } else {
                    setCol(next);
                  }
                }}
              >
                <Icon className="size-4" name={TYPE_ICON[t]} />
                {TYPE_LABEL[t]}
                {t === col.type ? (
                  <Icon
                    className="ml-auto size-3.5"
                    name="IconCheckmark1Small"
                  />
                ) : null}
              </DropdownMenuItem>
            ))}
            <DropdownMenuSeparator />
            <DropdownMenuItem onClick={() => setCol({ hidden: true })}>
              <Icon className="size-4" name="IconEyeClosed" /> Ocultar
              propriedade
            </DropdownMenuItem>
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function FilterMenu({
  db,
  onChange,
}: {
  db: Database;
  onChange: (db: Database) => void;
}) {
  const cols = db.columns.filter(
    (c) => SELECTS.has(c.type) || c.type === "checkbox"
  );
  const active = (db.view.filters ?? []).reduce(
    (n, f) => n + f.values.length,
    0
  );
  if (cols.length === 0) {
    return null;
  }
  const toggle = (column: string, value: string) => {
    const filters = [...(db.view.filters ?? [])];
    const f = filters.find((x) => x.column === column) ?? {
      column,
      values: [],
    };
    const values = f.values.includes(value)
      ? f.values.filter((v) => v !== value)
      : [...f.values, value];
    onChange({
      ...db,
      view: {
        ...db.view,
        filters: [
          ...filters.filter((x) => x.column !== column),
          { column, values },
        ],
      },
    });
  };
  return (
    <Popover>
      <PopoverTrigger
        render={
          <button
            className={cn(TOOL, active > 0 && "text-sky-600")}
            type="button"
          >
            <Icon className="size-4" name="IconFilter2" />
            <span className="hidden sm:inline">Filtro</span>
            {active > 0 ? (
              <span className="rounded-full bg-sky-500/15 px-1.5 text-xs">
                {active}
              </span>
            ) : null}
          </button>
        }
      />
      <PopoverContent align="end" className="max-h-96 w-64 overflow-y-auto p-2">
        {cols.map((c) => {
          const values =
            c.type === "checkbox"
              ? ["Yes", "No"]
              : (c.options ?? []).map((o) => o.name);
          const chosen =
            db.view.filters?.find((f) => f.column === c.id)?.values ?? [];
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
                        ? "border-sky-500 bg-sky-500 text-white"
                        : "border-muted-foreground/40"
                    )}
                  >
                    {chosen.includes(v) ? (
                      <Icon className="size-3" name="IconCheckmark1Small" />
                    ) : null}
                  </span>
                  <Pill
                    name={v}
                    option={c.options?.find((o) => o.name === v)}
                  />
                </button>
              ))}
            </div>
          );
        })}
        {active > 0 ? (
          <button
            className="w-full rounded-md px-1.5 py-1.5 text-left text-muted-foreground text-sm hover:bg-muted"
            onClick={() =>
              onChange({ ...db, view: { ...db.view, filters: [] } })
            }
            type="button"
          >
            Limpar filtros
          </button>
        ) : null}
      </PopoverContent>
    </Popover>
  );
}

function SortMenu({
  db,
  onChange,
}: {
  db: Database;
  onChange: (db: Database) => void;
}) {
  const sort = db.view.sort;
  const set = (s: Database["view"]["sort"]) =>
    onChange({ ...db, view: { ...db.view, sort: s } });
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <button className={cn(TOOL, sort && "text-sky-600")} type="button">
            <Icon
              className="size-4"
              name={sort?.dir === "desc" ? "IconArrowDown" : "IconArrowUp"}
            />
            <span className="hidden sm:inline">Ordenar</span>
          </button>
        }
      />
      <DropdownMenuContent align="end" className="max-h-96 w-56">
        {db.columns.map((c) => (
          <DropdownMenuItem
            key={c.id}
            onClick={() =>
              set({
                column: c.id,
                dir:
                  sort?.column === c.id && sort.dir === "asc" ? "desc" : "asc",
              })
            }
          >
            <Icon className="size-4" name={TYPE_ICON[c.type]} />
            {c.name}
            {sort?.column === c.id ? (
              <Icon
                className="ml-auto size-3.5"
                name={sort.dir === "asc" ? "IconArrowUp" : "IconArrowDown"}
              />
            ) : null}
          </DropdownMenuItem>
        ))}
        {sort ? (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuItem onClick={() => set(null)}>
              Remover ordenação
            </DropdownMenuItem>
          </>
        ) : null}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function PropertiesMenu({
  db,
  onChange,
}: {
  db: Database;
  onChange: (db: Database) => void;
}) {
  const groupable = db.columns.filter((c) => SELECTS.has(c.type));
  return (
    <Popover>
      <PopoverTrigger
        render={
          <button aria-label="Propriedades" className={TOOL} type="button">
            <Icon className="size-4" name="IconSettingsSliderHor" />
          </button>
        }
      />
      <PopoverContent align="end" className="w-64 p-2">
        <p className="px-1.5 pb-1 font-medium text-muted-foreground text-xs">
          Propriedades visíveis
        </p>
        {db.columns.map((c) => (
          <button
            className="flex w-full items-center gap-2 rounded-md px-1.5 py-1.5 text-sm hover:bg-muted disabled:opacity-60"
            disabled={c.type === "title"}
            key={c.id}
            onClick={() =>
              onChange({
                ...db,
                columns: db.columns.map((x) =>
                  x.id === c.id ? { ...x, hidden: !x.hidden } : x
                ),
              })
            }
            type="button"
          >
            <Icon
              className="size-4 text-muted-foreground"
              name={TYPE_ICON[c.type]}
            />
            <span className="flex-1 truncate text-left">{c.name}</span>
            <Icon
              className={cn("size-4", c.hidden && "text-muted-foreground/50")}
              name={c.hidden ? "IconEyeClosed" : "IconEyeOpen"}
            />
          </button>
        ))}
        {groupable.length > 0 ? (
          <>
            <p className="mt-2 px-1.5 pb-1 font-medium text-muted-foreground text-xs">
              Agrupar quadro por
            </p>
            <div className="flex flex-wrap gap-1 px-1.5">
              {groupable.map((c) => (
                <button
                  className={cn(
                    "rounded-md border px-2 py-1 text-xs",
                    db.view.groupBy === c.id && "border-foreground"
                  )}
                  key={c.id}
                  onClick={() =>
                    onChange({ ...db, view: { ...db.view, groupBy: c.id } })
                  }
                  type="button"
                >
                  {c.name}
                </button>
              ))}
            </div>
          </>
        ) : null}
      </PopoverContent>
    </Popover>
  );
}

/* --------------------------------- views --------------------------------- */

interface ViewProps {
  db: Database;
  rows: DbRow[];
  columns: DbColumn[];
  actions: DatabaseActions;
  onChange: (db: Database) => void;
  setCell: (row: DbRow, col: DbColumn, value: string, next?: DbColumn) => void;
}

function RowTitle({
  row,
  db,
  actions,
  size = "md",
}: {
  row: DbRow;
  db: Database;
  actions: DatabaseActions;
  size?: "md" | "lg";
}) {
  const title = titleColumn(db);
  const info = row.page ? actions.page(row.page) : undefined;
  const name =
    info?.title || (title ? row.cells[title.id] : "") || "Sem título";
  return (
    <span className="flex min-w-0 items-center gap-2">
      <span
        className={cn(
          "flex shrink-0 items-center justify-center",
          size === "lg" ? "text-[28px]" : "text-[17px]"
        )}
      >
        {info?.icon ? (
          <NoteIcon icon={info.icon} />
        ) : (
          <span
            className={cn(
              "inline-flex items-center justify-center rounded-md bg-muted font-semibold text-muted-foreground",
              size === "lg" ? "size-7 text-sm" : "size-[1.05em] text-[10px]"
            )}
          >
            {name.slice(0, 1).toUpperCase()}
          </span>
        )}
      </span>
      <span
        className={cn(
          "truncate font-medium",
          size === "lg" ? "text-[15px]" : "text-[14px]"
        )}
      >
        {name}
      </span>
    </span>
  );
}

function EditableCell({
  row,
  col,
  setCell,
}: {
  row: DbRow;
  col: DbColumn;
  setCell: ViewProps["setCell"];
}) {
  const [open, setOpen] = useState(false);
  const value = row.cells[col.id] ?? "";
  if (col.type === "checkbox") {
    return (
      <button
        className="flex h-full w-full items-center px-3"
        onClick={() => setCell(row, col, isChecked(value) ? "No" : "Yes")}
        type="button"
      >
        <CellView col={col} value={value} />
      </button>
    );
  }
  return (
    <Popover onOpenChange={setOpen} open={open}>
      <PopoverTrigger
        render={
          <button
            className="flex h-full min-h-10 w-full cursor-text items-center px-3 py-1.5 text-left text-[13.5px]"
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
            if (col.type !== "multi_select") {
              setOpen(false);
            }
          }}
          value={value}
        />
      </PopoverContent>
    </Popover>
  );
}

function TableView({
  db,
  rows,
  columns,
  actions,
  onChange,
  setCell,
}: ViewProps) {
  const title = titleColumn(db);
  return (
    <div className="overflow-x-auto rounded-xl border bg-background">
      <table className="w-full min-w-max border-collapse text-left">
        <thead>
          <tr className="border-b bg-muted/40">
            {columns.map((c) => (
              <th
                className={cn(
                  "h-9 border-r px-0 font-normal text-[12.5px] text-muted-foreground last:border-r-0",
                  c.type === "title" &&
                    "sticky left-0 z-10 bg-muted/90 backdrop-blur"
                )}
                key={c.id}
                style={{
                  minWidth: c.width ?? MIN_WIDTH[c.type] ?? 140,
                }}
              >
                <ColumnMenu col={c} db={db} onChange={onChange}>
                  <button
                    className="flex h-9 w-full items-center gap-1.5 px-3 hover:bg-muted"
                    type="button"
                  >
                    <Icon className="size-3.5" name={TYPE_ICON[c.type]} />
                    <span className="truncate">{c.name}</span>
                    {db.view.sort?.column === c.id ? (
                      <Icon
                        className="size-3 text-sky-600"
                        name={
                          db.view.sort.dir === "asc"
                            ? "IconArrowUp"
                            : "IconArrowDown"
                        }
                      />
                    ) : null}
                  </button>
                </ColumnMenu>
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
                    className="sticky left-0 z-[1] border-r bg-background p-0 group-hover:bg-muted/30"
                    key={c.id}
                  >
                    <div className="flex items-center gap-1 px-3 py-2">
                      <button
                        className="min-w-0 flex-1 text-left"
                        onClick={() => r.page && actions.open(r.page)}
                        type="button"
                      >
                        <RowTitle actions={actions} db={db} row={r} />
                      </button>
                      {r.page ? (
                        <button
                          className="shrink-0 rounded-md border bg-background px-1.5 py-0.5 text-[11px] text-muted-foreground opacity-0 shadow-sm transition-opacity hover:text-foreground group-hover:opacity-100"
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
                    className="max-w-[360px] border-r p-0 align-middle last:border-r-0"
                    key={c.id}
                  >
                    <EditableCell col={c} row={r} setCell={setCell} />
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

function Properties({
  row,
  columns,
  max = 3,
}: {
  row: DbRow;
  columns: DbColumn[];
  max?: number;
}) {
  const shown = columns
    .filter((c) => c.type !== "title" && c.type !== "secret" && row.cells[c.id])
    .slice(0, max);
  return (
    <div className="flex flex-col gap-1.5">
      {shown.map((c) => (
        <div className="min-w-0 text-[12.5px] text-muted-foreground" key={c.id}>
          <CellView col={c} value={row.cells[c.id] ?? ""} />
        </div>
      ))}
    </div>
  );
}

function BoardView({
  db,
  rows,
  columns,
  actions,
  setCell,
  onChange,
}: ViewProps) {
  const group =
    db.columns.find((c) => c.id === db.view.groupBy && SELECTS.has(c.type)) ??
    db.columns.find((c) => SELECTS.has(c.type));
  const [over, setOver] = useState<string | null>(null);
  if (!group) {
    return (
      <p className="rounded-xl border p-6 text-center text-muted-foreground text-sm">
        Para o quadro, a base precisa de uma propriedade de seleção ou status.
      </p>
    );
  }
  const groups = groupRows(db, rows, group.id);
  const drop = (e: DragEvent, key: string) => {
    e.preventDefault();
    setOver(null);
    const row = db.rows.find(
      (r) => r.id === e.dataTransfer.getData("text/row")
    );
    if (row && group.type !== "multi_select") {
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
            over === g.key ? "bg-sky-500/10" : "bg-muted/40"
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
          {g.rows.map((r) => (
            <button
              className="flex flex-col gap-2 rounded-lg border bg-background p-3 text-left shadow-sm transition-shadow hover:shadow-md"
              draggable
              key={r.id}
              onClick={() => r.page && actions.open(r.page)}
              onDragStart={(e) => e.dataTransfer.setData("text/row", r.id)}
              type="button"
            >
              <RowTitle actions={actions} db={db} row={r} />
              <Properties
                columns={columns.filter((c) => c.id !== group.id)}
                row={r}
              />
            </button>
          ))}
          <NewRowButton
            actions={actions}
            db={db}
            onChange={onChange}
            preset={{ [group.id]: g.key }}
          />
        </section>
      ))}
    </div>
  );
}

function GalleryView({ db, rows, columns, actions }: ViewProps) {
  const tint = db.columns.find(
    (c) => c.type === "status" || c.type === "select"
  );
  return (
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
      {rows.map((r) => {
        const opt = tint?.options?.find((o) => o.name === r.cells[tint.id]);
        const info = r.page ? actions.page(r.page) : undefined;
        return (
          <button
            className="group flex flex-col overflow-hidden rounded-xl border bg-background text-left shadow-sm transition-all hover:-translate-y-0.5 hover:shadow-md"
            key={r.id}
            onClick={() => r.page && actions.open(r.page)}
            type="button"
          >
            <div
              className={cn(
                "flex h-24 items-center justify-center bg-gradient-to-br to-transparent",
                BAND[opt?.color ?? "gray"]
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
            <div className="flex flex-col gap-2 p-3">
              <span className="truncate font-medium text-[14.5px]">
                {info?.title ||
                  r.cells[titleColumn(db)?.id ?? ""] ||
                  "Sem título"}
              </span>
              <Properties columns={columns} max={4} row={r} />
            </div>
          </button>
        );
      })}
    </div>
  );
}

function ListView({ db, rows, columns, actions }: ViewProps) {
  const pills = columns.filter((c) => SELECTS.has(c.type));
  return (
    <div className="divide-y rounded-xl border bg-background">
      {rows.map((r) => (
        <button
          className="flex w-full items-center gap-3 px-3 py-2.5 text-left hover:bg-muted/40"
          key={r.id}
          onClick={() => r.page && actions.open(r.page)}
          type="button"
        >
          <span className="min-w-0 flex-1">
            <RowTitle actions={actions} db={db} row={r} />
          </span>
          <span className="flex shrink-0 items-center gap-1.5">
            {pills.map((c) =>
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

function NewRowButton({
  db,
  actions,
  onChange,
  preset = {},
  wide = false,
}: {
  db: Database;
  actions: DatabaseActions;
  onChange: (db: Database) => void;
  preset?: Record<string, string>;
  wide?: boolean;
}) {
  return (
    <button
      className={cn(
        "flex items-center gap-1.5 rounded-lg px-2 py-1.5 text-muted-foreground text-sm hover:bg-muted hover:text-foreground",
        wide && "w-full"
      )}
      onClick={() => {
        const title = titleColumn(db);
        const page = actions.createRow("Sem título");
        const cells: Record<string, string> = {};
        for (const c of db.columns) {
          cells[c.id] = preset[c.id] ?? "";
        }
        if (title) {
          cells[title.id] = "Sem título";
        }
        onChange({ ...db, rows: [...db.rows, { id: page, page, cells }] });
        actions.open(page);
      }}
      type="button"
    >
      <Icon className="size-4" name="IconPlusMedium" />
      Novo
    </button>
  );
}

/* --------------------------------- block --------------------------------- */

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
  const noop: DatabaseActions = {
    save: () => undefined,
    page: () => undefined,
    open: () => undefined,
    createRow: () => "",
    renameRow: () => undefined,
    deleteRow: () => undefined,
  };
  const act = actions ?? noop;
  const change = (next: Database) => {
    setDb(next);
    act.save(pos.current.start, pos.current.end, JSON.stringify(next));
  };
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
  const rows = visibleRows(db, query);
  const columns = db.columns.filter((c) => !c.hidden);
  const view = db.view.type;
  const props: ViewProps = {
    db,
    rows,
    columns,
    actions: act,
    onChange: change,
    setCell,
  };
  return (
    <div className="not-prose my-5 flex flex-col gap-2">
      <div className="flex flex-wrap items-center gap-1 border-b pb-1.5">
        <div className="flex items-center gap-0.5">
          {VIEWS.map((v) => (
            <button
              aria-label={v.label}
              aria-pressed={view === v.type}
              className={cn(
                "inline-flex h-8 items-center gap-1.5 rounded-lg px-2.5 text-sm transition-colors",
                view === v.type
                  ? "bg-muted font-medium text-foreground"
                  : "text-muted-foreground hover:bg-muted/60 hover:text-foreground"
              )}
              key={v.type}
              onClick={() =>
                change({ ...db, view: { ...db.view, type: v.type } })
              }
              type="button"
            >
              <Icon className="size-4" name={v.icon} />
              <span className={cn(view !== v.type && "hidden sm:inline")}>
                {v.label}
              </span>
            </button>
          ))}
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
          <FilterMenu db={db} onChange={change} />
          <SortMenu db={db} onChange={change} />
          <PropertiesMenu db={db} onChange={change} />
          {actions ? (
            <NewRowButton actions={act} db={db} onChange={change} />
          ) : null}
        </div>
      </div>
      {view === "board" ? <BoardView {...props} /> : null}
      {view === "gallery" ? <GalleryView {...props} /> : null}
      {view === "list" ? <ListView {...props} /> : null}
      {view === "table" ? <TableView {...props} /> : null}
      <div className="flex items-center justify-between px-1 text-muted-foreground text-xs">
        <span>
          {rows.length === db.rows.length
            ? `${db.rows.length} registros`
            : `${rows.length} de ${db.rows.length} registros`}
        </span>
        {view === "table" && actions ? (
          <NewRowButton actions={act} db={db} onChange={change} />
        ) : null}
      </div>
    </div>
  );
}
