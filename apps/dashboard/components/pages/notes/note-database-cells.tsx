"use client";

import { renderPatternPreset, useChartFillStyle } from "@bklitui/ui/charts";
import { useId, useState } from "react";
import { Icon, type IconName } from "@/lib/icons";
import {
  type ColumnType,
  cellValues,
  type Database,
  type DbColumn,
  type DbOption,
  type DbRow,
  type DbView,
  dateValue,
  isChecked,
  listValues,
  MULTI_TYPES,
  numberValue,
  OPTION_TYPES,
  type OptionColor,
  titleColumn,
  type ViewType,
  withOption,
} from "@/lib/notes/database";
import { cn } from "@/lib/utils";
import { useResolved } from "./note-embeds";
import { NoteIcon } from "./note-hero";

/** Cells, pills and shared pieces of the Notion-style database views. */

export interface DatabaseActions {
  /** Rewrites the block (lines start…end of the note) with new JSON. */
  save: (start: number, end: number, json: string) => void;
  /** Current title/icon (and text, for the feed) of a row's page. */
  page: (
    id: string
  ) => { title: string; icon?: string; content?: string } | undefined;
  open: (id: string) => void;
  /** Creates the row's sub-page; returns its id. */
  createRow: (title: string) => string;
  renameRow: (id: string, title: string) => void;
  deleteRow: (id: string) => void;
}

export interface ViewProps {
  db: Database;
  view: DbView;
  rows: DbRow[];
  /** Columns shown in this view, in order. */
  columns: DbColumn[];
  actions: DatabaseActions;
  onChange: (db: Database) => void;
  setCell: (row: DbRow, col: DbColumn, value: string, next?: DbColumn) => void;
  /** Creates a row with these cells and opens it. */
  addRow: (cells?: Record<string, string>) => void;
}

/*
 * Colors follow the app's themes (dark, beige, light): neutral surfaces
 * from the theme tokens, and only a small dot carries an option's meaning.
 */
const NEUTRAL_PILL = "bg-foreground/[0.06] text-foreground/80";
export const PILL: Record<OptionColor, string> = {
  gray: NEUTRAL_PILL,
  brown: NEUTRAL_PILL,
  orange: NEUTRAL_PILL,
  yellow: NEUTRAL_PILL,
  green: NEUTRAL_PILL,
  blue: NEUTRAL_PILL,
  purple: NEUTRAL_PILL,
  pink: NEUTRAL_PILL,
  red: NEUTRAL_PILL,
};
export const DOT: Record<OptionColor, string> = {
  gray: "bg-foreground/30",
  brown: "bg-foreground/45",
  orange: "bg-[#c8813f]/80",
  yellow: "bg-[#c9a227]/80",
  green: "bg-[#5f8f6b]",
  blue: "bg-foreground/55",
  purple: "bg-foreground/55",
  pink: "bg-foreground/55",
  red: "bg-destructive",
};
export const BAND: Record<OptionColor, string> = {
  gray: "from-foreground/[0.05]",
  brown: "from-foreground/[0.07]",
  orange: "from-foreground/[0.07]",
  yellow: "from-foreground/[0.07]",
  green: "from-foreground/[0.07]",
  blue: "from-foreground/[0.07]",
  purple: "from-foreground/[0.07]",
  pink: "from-foreground/[0.07]",
  red: "from-foreground/[0.07]",
};
/** The app's chart ramp (follows the theme), as in the assistant's charts. */
export const chartColor = (i: number) =>
  `var(--ai-chart-${(i % 5) + 1}, var(--chart-${(i % 5) + 1}))`;
const TONE_INDEX: Record<OptionColor, number> = {
  gray: 3,
  brown: 1,
  orange: 2,
  yellow: 3,
  green: 0,
  blue: 1,
  purple: 2,
  pink: 3,
  red: 4,
};
/** Bars, timeline and pins: a shade of the theme's chart ramp per option. */
export const tone = (c: OptionColor | undefined) =>
  chartColor(c ? TONE_INDEX[c] : 0);
/** The app's bar texture: the color fading downwards. */
export const barFill = (color: string, down = false) =>
  `linear-gradient(${down ? "0deg" : "180deg"}, ${color}, color-mix(in oklch, ${color} 55%, transparent))`;

export const TYPE_ICON: Record<ColumnType, IconName> = {
  title: "IconFileText",
  text: "IconNoteText",
  select: "IconChevronDownSmall",
  multi_select: "IconListBullets",
  status: "IconLoadingCircle",
  relation: "IconArrowUpRight",
  number: "IconCalculator",
  date: "IconCalendar1",
  url: "IconChainLink1",
  email: "IconEmail1",
  phone: "IconPhone",
  checkbox: "IconSquareCheck",
  files: "IconPaperclip1",
  place: "IconMapPin",
  secret: "IconKey1",
  formula: "IconCalculator",
};
export const TYPE_LABEL: Record<ColumnType, string> = {
  title: "Título",
  text: "Texto",
  select: "Seleção",
  multi_select: "Seleção múltipla",
  status: "Status",
  relation: "Relação",
  number: "Número",
  date: "Data",
  url: "Link",
  email: "E-mail",
  phone: "Telefone",
  checkbox: "Caixa de seleção",
  files: "Arquivos e mídia",
  place: "Local",
  secret: "Credencial (oculta)",
  formula: "Fórmula",
};
export const VIEW_ICON: Record<ViewType, IconName> = {
  table: "IconTable",
  board: "IconLayoutColumn",
  timeline: "IconLayoutAlignLeft",
  calendar: "IconCalendar1",
  list: "IconListBullets",
  gallery: "IconImages1",
  chart: "IconPieChart2",
  feed: "IconNewspaper",
  map: "IconMap",
  custom: "IconApps",
};

const URL_SCHEME = /^https?:\/\/(www\.)?/;
export const TOOL =
  "inline-flex h-8 items-center gap-1.5 rounded-lg px-2.5 text-muted-foreground text-sm transition-colors hover:bg-muted hover:text-foreground";
export const dateFmt = new Intl.DateTimeFormat(undefined, {
  day: "numeric",
  month: "short",
  year: "numeric",
});
const dateTimeFmt = new Intl.DateTimeFormat(undefined, {
  day: "numeric",
  month: "short",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
});
const HAS_TIME = /\d:\d{2}/;

/* --------------------------------- pills --------------------------------- */

const SEMANTIC = new Set<OptionColor>(["green", "red", "orange", "yellow"]);

export function Pill({ option, name }: { option?: DbOption; name: string }) {
  return (
    <span
      className={cn(
        "inline-flex max-w-full items-center gap-1.5 truncate rounded-md px-2 py-0.5 text-[12.5px] leading-5",
        PILL[option?.color ?? "gray"]
      )}
    >
      {option && SEMANTIC.has(option.color) ? (
        <span
          className={cn("size-1.5 shrink-0 rounded-full", DOT[option.color])}
        />
      ) : null}
      {name}
    </span>
  );
}

export function StatusPill({
  option,
  name,
}: {
  option?: DbOption;
  name: string;
}) {
  const color = option?.color ?? "gray";
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-[12.5px] leading-5",
        PILL[color]
      )}
    >
      <span className={cn("size-1.5 rounded-full", DOT[color])} />
      {name}
    </span>
  );
}

export function OptionPill({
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

function RelationChip({ name }: { name: string }) {
  return (
    <span className="inline-flex max-w-full items-center gap-1 truncate rounded-md px-1 py-0.5 text-[13px] underline decoration-muted-foreground/30 underline-offset-[3px]">
      <Icon
        className="size-3 shrink-0 text-muted-foreground"
        name="IconArrowUpRight"
      />
      {name}
    </span>
  );
}

/* --------------------------------- cells --------------------------------- */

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

/** An uploaded file of a files cell (att:<id>) as an image. */
export function FileImage({
  src,
  className,
}: {
  src: string;
  className?: string;
}) {
  const { url } = useResolved(src);
  if (!url) {
    return <span className={cn("block bg-muted", className)} />;
  }
  return (
    // biome-ignore lint/performance/noImgElement: blob URL of an imported file
    <img
      alt=""
      className={cn("block object-cover", className)}
      height={120}
      loading="lazy"
      src={url}
      width={160}
    />
  );
}

export function formatDate(value: string) {
  const t = dateValue(value);
  if (Number.isNaN(t)) {
    return value;
  }
  return (HAS_TIME.test(value) ? dateTimeFmt : dateFmt).format(t);
}

const NUMBER_STYLE: Record<string, Intl.NumberFormat> = {
  dollar: new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
  }),
  euro: new Intl.NumberFormat(undefined, {
    style: "currency",
    currency: "EUR",
  }),
  real: new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" }),
};

/** A number as its column shows it; negatives in red. */
function NumberCell({ col, value }: { col: DbColumn; value: string }) {
  const n = numberValue(value);
  const fmt = col.format ? NUMBER_STYLE[col.format] : undefined;
  const text = fmt && !Number.isNaN(n) ? fmt.format(n) : value;
  return (
    <span
      className={cn(
        "block text-right tabular-nums",
        n < 0 && col.format !== "percent" && "text-destructive"
      )}
    >
      {text}
    </span>
  );
}

export function CellView({ col, value }: { col: DbColumn; value: string }) {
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
    case "relation":
      return (
        <span className="flex flex-wrap gap-x-1">
          {listValues(value).map((v) => (
            <RelationChip key={v} name={v} />
          ))}
        </span>
      );
    case "files":
      return (
        <span className="flex gap-1">
          {listValues(value)
            .slice(0, 3)
            .map((v) => (
              <FileImage className="size-7 rounded" key={v} src={v} />
            ))}
        </span>
      );
    case "checkbox":
      return (
        <span
          className={cn(
            "inline-flex size-4 items-center justify-center rounded-[5px] border",
            isChecked(value)
              ? "border-primary bg-primary text-primary-foreground"
              : "border-muted-foreground/40"
          )}
        >
          {isChecked(value) ? (
            <Icon className="size-3" name="IconCheckmark1Small" />
          ) : null}
        </span>
      );
    case "date":
      return <span className="truncate">{formatDate(value)}</span>;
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
    case "place":
      return (
        <span className="flex min-w-0 items-center gap-1 truncate">
          <Icon
            className="size-3.5 shrink-0 text-muted-foreground"
            name="IconMapPin"
          />
          {value}
        </span>
      );
    case "number":
      return <NumberCell col={col} value={value} />;
    case "secret":
      return <SecretCell value={value} />;
    case "formula":
      return value.startsWith("⚠") ? (
        <span className="truncate text-destructive text-xs" title={value}>
          {value}
        </span>
      ) : Number.isNaN(Number(value)) ? (
        <span className="line-clamp-2 break-words">{value}</span>
      ) : (
        <NumberCell col={col} value={value} />
      );
    default:
      return <span className="line-clamp-2 break-words">{value}</span>;
  }
}

/** Editor of one cell (in a popover). */
export function CellEditor({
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
  if (col.type === "formula") {
    return (
      <div className="flex w-64 flex-col gap-1.5 p-1 text-sm">
        <span className="text-muted-foreground text-xs">Calculado pela fórmula</span>
        <code className="break-words rounded-md bg-muted/60 px-2 py-1 font-mono text-xs">
          {col.formula || "(sem fórmula)"}
        </code>
        <span className="text-muted-foreground text-xs">
          Peça à IA da página para mudar a fórmula.
        </span>
      </div>
    );
  }
  if (OPTION_TYPES.has(col.type)) {
    const multi = MULTI_TYPES.has(col.type);
    const chosen = cellValues(col, draft);
    const pick = (name: string) => {
      if (!multi) {
        onDone(name === draft ? "" : name, withOption(col, name));
        return;
      }
      const next = chosen.includes(name)
        ? chosen.filter((c) => c !== name)
        : [...chosen, name];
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
              <OptionPill
                name={o.name}
                option={o}
                status={col.type === "status"}
              />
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
  const isDate = col.type === "date";
  const dateInput =
    isDate && draft && !Number.isNaN(dateValue(draft))
      ? new Date(dateValue(draft)).toISOString().slice(0, 10)
      : draft;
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
          placeholder={isDate ? "2026-12-07" : col.name}
          type={isDate ? "date" : "text"}
          value={isDate ? dateInput : draft}
        />
      )}
    </div>
  );
}

/* ---------------------------------- rows --------------------------------- */

export function rowName(db: Database, row: DbRow, actions: DatabaseActions) {
  const title = titleColumn(db);
  const info = row.page ? actions.page(row.page) : undefined;
  return info?.title || (title ? row.cells[title.id] : "") || "Sem título";
}

export function RowTitle({
  row,
  db,
  actions,
  size = "md",
  showIcon = true,
}: {
  row: DbRow;
  db: Database;
  actions: DatabaseActions;
  size?: "sm" | "md" | "lg";
  showIcon?: boolean;
}) {
  const info = row.page ? actions.page(row.page) : undefined;
  const name = rowName(db, row, actions);
  return (
    <span className="flex min-w-0 items-center gap-2">
      {showIcon ? (
        <span
          className={cn(
            "flex shrink-0 items-center justify-center",
            size === "lg" && "text-[28px]",
            size === "md" && "text-[17px]",
            size === "sm" && "text-[13px]"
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
      ) : null}
      <span
        className={cn(
          "truncate font-medium",
          size === "lg" && "text-[15px]",
          size === "md" && "text-[14px]",
          size === "sm" && "text-[12px]"
        )}
      >
        {name}
      </span>
    </span>
  );
}

/** A few properties of a row (cards, list). */
export function Properties({
  row,
  columns,
  max = 3,
  skip,
}: {
  row: DbRow;
  columns: DbColumn[];
  max?: number;
  skip?: string | null;
}) {
  const shown = columns
    .filter(
      (c) =>
        c.type !== "title" &&
        c.type !== "secret" &&
        c.type !== "files" &&
        c.id !== skip &&
        row.cells[c.id] &&
        !(c.type === "text" && (row.cells[c.id] ?? "").length > 60)
    )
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

/** First image of a row's files column (gallery/feed cover). */
export function rowCover(row: DbRow, column: string | null | undefined) {
  return column ? listValues(row.cells[column] ?? "")[0] : undefined;
}

/** Color of a row: its first status/select option. */
export function rowColor(db: Database, row: DbRow): OptionColor | undefined {
  const col = db.columns.find(
    (c) => (c.type === "status" || c.type === "select") && row.cells[c.id]
  );
  return col?.options?.find((o) => o.name === row.cells[col.id])?.color;
}

/**
 * A bar's paint under the app-wide chart fill (Configurações → Gráficos):
 * original (fading gradient), gradient, solid or one of the textures, in
 * the bar's color. Fills its (relative, rounded, overflow-hidden) parent.
 */
export function BarPaint({
  color,
  down = false,
}: {
  color: string;
  down?: boolean;
}) {
  const style = useChartFillStyle();
  const id = `db-bar-${useId().replace(/:/g, "")}`;
  if (style.mode === "default") {
    return (
      <span
        aria-hidden="true"
        className="absolute inset-0"
        style={{ background: barFill(color, down) }}
      />
    );
  }
  if (style.mode === "solid") {
    return (
      <span
        aria-hidden="true"
        className="absolute inset-0"
        style={{ background: color }}
      />
    );
  }
  let defs: React.ReactNode;
  if (style.mode === "gradient") {
    defs = (
      <defs>
        <linearGradient
          id={id}
          x1="0"
          x2="0"
          y1={down ? "1" : "0"}
          y2={down ? "0" : "1"}
        >
          <stop offset="0%" stopColor={color} stopOpacity={1} />
          <stop offset="100%" stopColor={color} stopOpacity={0.35} />
        </linearGradient>
      </defs>
    );
  } else {
    defs = renderPatternPreset(style.pattern, id, {
      color,
      scale: style.scale,
      opacity: style.opacity,
      tileBackground: style.tint
        ? `color-mix(in oklch, ${color} 22%, transparent)`
        : undefined,
    });
  }
  return (
    <svg aria-hidden="true" className="absolute inset-0 size-full">
      {defs}
      <rect fill={`url(#${id})`} height="100%" width="100%" />
    </svg>
  );
}
