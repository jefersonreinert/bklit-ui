/**
 * Notion-style databases inside a note: a ```database fenced block whose
 * body is JSON (columns with types, rows linked to their sub-pages, the
 * saved view). Imported Notion CSVs become one; the reader shows it as an
 * interactive table / board / gallery / list.
 */

export type ColumnType =
  | "title"
  | "text"
  | "select"
  | "multi_select"
  | "status"
  | "number"
  | "date"
  | "url"
  | "email"
  | "phone"
  | "checkbox"
  | "secret";

export const OPTION_COLORS = [
  "gray",
  "brown",
  "orange",
  "yellow",
  "green",
  "blue",
  "purple",
  "pink",
  "red",
] as const;
export type OptionColor = (typeof OPTION_COLORS)[number];

export interface DbOption {
  name: string;
  color: OptionColor;
}

export interface DbColumn {
  id: string;
  name: string;
  type: ColumnType;
  options?: DbOption[];
  hidden?: boolean;
  width?: number;
}

export interface DbRow {
  id: string;
  /** The row's sub-page (note id). */
  page?: string;
  /** column id → value (multi_select: values joined by ", "). */
  cells: Record<string, string>;
}

export type ViewType = "table" | "board" | "gallery" | "list";

export interface DbFilter {
  column: string;
  /** Matches any of these values (select-like) or contains the text. */
  values: string[];
}

export interface DbView {
  type: ViewType;
  sort?: { column: string; dir: "asc" | "desc" } | null;
  groupBy?: string | null;
  filters?: DbFilter[];
}

export interface Database {
  v: 1;
  columns: DbColumn[];
  rows: DbRow[];
  view: DbView;
}

export const DATABASE_LANG = "database";

const SECRET_NAME =
  /(credencia|credential|senha|password|passwd|secret|segredo|token|api[ _-]?key|chave|\bkey\b|pin\b)/i;
const URL_RE = /^https?:\/\/\S+$/i;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PHONE_RE = /^\+?[\d\s().-]{7,}$/;
const NUMBER_RE = /^-?[\d.,]+%?$/;
const CHECK_VALUES = new Set([
  "yes",
  "no",
  "sim",
  "não",
  "nao",
  "true",
  "false",
]);
const STATUS_NAME = /^(status|estado|situação|situacao|stage|etapa)$/i;
const NOTION_DATE =
  /^(January|February|March|April|May|June|July|August|September|October|November|December) \d{1,2}, \d{4}/;
const ISO_DATE = /^\d{4}-\d{2}-\d{2}/;
const LIST_SPLIT = /\s*,\s*/;

export const isDateLike = (v: string) =>
  NOTION_DATE.test(v) || ISO_DATE.test(v);

/** Colors in Notion's order, stable per option name. */
function colorFor(name: string, index: number): OptionColor {
  const known: Record<string, OptionColor> = {
    ativo: "green",
    active: "green",
    done: "green",
    concluído: "green",
    pago: "green",
    config: "yellow",
    "in progress": "blue",
    "em andamento": "blue",
    dev: "blue",
    pausado: "orange",
    paused: "orange",
    vazio: "gray",
    "not started": "gray",
    erro: "red",
    error: "red",
    bloqueado: "red",
  };
  return (
    known[name.toLowerCase()] ??
    (OPTION_COLORS[(index % (OPTION_COLORS.length - 1)) + 1] as OptionColor)
  );
}

const options = (values: string[]): DbOption[] =>
  [...new Set(values)].map((name, i) => ({ name, color: colorFor(name, i) }));

function inferType(name: string, values: string[], first: boolean): ColumnType {
  if (first) {
    return "title";
  }
  const filled = values.filter((v) => v.trim() !== "");
  if (SECRET_NAME.test(name)) {
    return "secret";
  }
  if (filled.length === 0) {
    return "text";
  }
  const all = (re: RegExp) => filled.every((v) => re.test(v.trim()));
  if (filled.every((v) => CHECK_VALUES.has(v.trim().toLowerCase()))) {
    return "checkbox";
  }
  if (all(URL_RE)) {
    return "url";
  }
  if (all(EMAIL_RE)) {
    return "email";
  }
  if (filled.every((v) => isDateLike(v.trim()))) {
    return "date";
  }
  if (all(NUMBER_RE)) {
    return "number";
  }
  if (all(PHONE_RE)) {
    return "phone";
  }
  const distinct = new Set(filled);
  const short = filled.every((v) => v.length <= 40);
  const parts = filled.flatMap((v) => v.split(LIST_SPLIT));
  const distinctParts = new Set(parts);
  const repeats = distinct.size < filled.length || filled.length <= 3;
  if (
    short &&
    filled.some((v) => v.includes(",")) &&
    distinctParts.size < parts.length &&
    distinctParts.size <= 30
  ) {
    return "multi_select";
  }
  if (short && repeats && distinct.size <= Math.max(12, filled.length / 2)) {
    return STATUS_NAME.test(name) ? "status" : "select";
  }
  return "text";
}

const slug = (s: string, i: number) =>
  `c${i}_${s
    .toLowerCase()
    .normalize("NFD")
    .replace(/[^\w]+/g, "")
    .slice(0, 16)}`;

/** A database from CSV rows (first row = header); rowPages: title → note id. */
export function databaseFromCsv(
  rows: string[][],
  rowPage: (title: string) => string | undefined
): Database {
  const [head = [], ...body] = rows;
  const columns: DbColumn[] = head.map((name, i) => {
    const values = body.map((r) => r[i] ?? "");
    const type = inferType(name, values, i === 0);
    const col: DbColumn = { id: slug(name, i), name, type };
    if (type === "select" || type === "status") {
      col.options = options(values.filter(Boolean));
    }
    if (type === "multi_select") {
      col.options = options(
        values.flatMap((v) => (v ? v.split(LIST_SPLIT) : []))
      );
    }
    return col;
  });
  const status =
    columns.find((c) => c.type === "status") ??
    columns.find((c) => c.type === "select");
  return {
    v: 1,
    columns,
    rows: body.map((r, n) => {
      const cells: Record<string, string> = {};
      columns.forEach((c, i) => {
        cells[c.id] = r[i] ?? "";
      });
      const page = rowPage(r[0] ?? "");
      return { id: page ?? `r${n}`, ...(page ? { page } : {}), cells };
    }),
    view: { type: "table", groupBy: status?.id ?? null, sort: null },
  };
}

export function databaseBlock(db: Database) {
  return `\`\`\`${DATABASE_LANG}\n${JSON.stringify(db)}\n\`\`\``;
}

export function parseDatabase(source: string): Database | null {
  try {
    const db = JSON.parse(source) as Database;
    if (!(Array.isArray(db.columns) && Array.isArray(db.rows))) {
      return null;
    }
    db.view ??= { type: "table" };
    return db;
  } catch {
    return null;
  }
}

export const titleColumn = (db: Database) =>
  db.columns.find((c) => c.type === "title") ?? db.columns[0];

export const listValues = (v: string) =>
  v ? v.split(LIST_SPLIT).filter(Boolean) : [];

export const isChecked = (v: string) =>
  ["yes", "sim", "true", "1", "x"].includes(v.trim().toLowerCase());

const MONTHS: Record<string, number> = {
  January: 0,
  February: 1,
  March: 2,
  April: 3,
  May: 4,
  June: 5,
  July: 6,
  August: 7,
  September: 8,
  October: 9,
  November: 10,
  December: 11,
};
const NOTION_PARTS =
  /^(\w+) (\d{1,2}), (\d{4})(?: (\d{1,2}):(\d{2}) ?(AM|PM)?)?/;

/** Notion's "December 7, 2026 9:30 AM" or ISO → ms (NaN if unknown). */
export function dateValue(v: string) {
  const m = NOTION_PARTS.exec(v.trim());
  if (m && MONTHS[m[1] ?? ""] !== undefined) {
    let h = Number(m[4] ?? 0);
    if (m[6] === "PM" && h < 12) {
      h += 12;
    }
    if (m[6] === "AM" && h === 12) {
      h = 0;
    }
    return new Date(
      Number(m[3]),
      MONTHS[m[1] ?? ""] ?? 0,
      Number(m[2]),
      h,
      Number(m[5] ?? 0)
    ).getTime();
  }
  return Date.parse(v);
}

const numberValue = (v: string) =>
  Number.parseFloat(v.replace(/[^\d,.-]/g, "").replace(",", "."));

/** Sort comparison of two cell values for a column type. */
export function compareCells(type: ColumnType, a: string, b: string) {
  if (!a && b) {
    return 1;
  }
  if (a && !b) {
    return -1;
  }
  if (type === "number") {
    return numberValue(a) - numberValue(b);
  }
  if (type === "date") {
    return dateValue(a) - dateValue(b);
  }
  if (type === "checkbox") {
    return Number(isChecked(b)) - Number(isChecked(a));
  }
  return a.localeCompare(b, undefined, { numeric: true, sensitivity: "base" });
}

/** Rows after search, filters and sort of the view. */
export function visibleRows(db: Database, query: string) {
  const q = query.trim().toLowerCase();
  const filters = (db.view.filters ?? []).filter((f) => f.values.length > 0);
  let rows = db.rows.filter((r) => {
    if (
      q &&
      !db.columns.some(
        (c) =>
          c.type !== "secret" && (r.cells[c.id] ?? "").toLowerCase().includes(q)
      )
    ) {
      return false;
    }
    return filters.every((f) => {
      const col = db.columns.find((c) => c.id === f.column);
      const v = r.cells[f.column] ?? "";
      if (!col) {
        return true;
      }
      if (col.type === "multi_select") {
        const have = listValues(v);
        return f.values.some((x) => have.includes(x));
      }
      return f.values.includes(v);
    });
  });
  const sort = db.view.sort;
  const col = sort ? db.columns.find((c) => c.id === sort.column) : undefined;
  if (sort && col) {
    const dir = sort.dir === "desc" ? -1 : 1;
    rows = [...rows].sort(
      (a, b) =>
        dir *
        compareCells(col.type, a.cells[col.id] ?? "", b.cells[col.id] ?? "")
    );
  }
  return rows;
}

/** Groups for the board (or grouped table) by a select-like column. */
export function groupRows(db: Database, rows: DbRow[], columnId: string) {
  const col = db.columns.find((c) => c.id === columnId);
  if (!col) {
    return [{ key: "", option: null, rows }];
  }
  const names = (col.options ?? []).map((o) => o.name);
  const groups = new Map<string, DbRow[]>(names.map((n) => [n, []]));
  const none: DbRow[] = [];
  for (const r of rows) {
    const v = r.cells[col.id] ?? "";
    const single = v ? [v] : [];
    const keys = col.type === "multi_select" ? listValues(v) : single;
    if (keys.length === 0) {
      none.push(r);
    }
    for (const k of keys) {
      const list = groups.get(k) ?? [];
      list.push(r);
      groups.set(k, list);
    }
  }
  const out = [...groups.entries()].map(([key, list]) => ({
    key,
    option: col.options?.find((o) => o.name === key) ?? null,
    rows: list,
  }));
  if (none.length > 0) {
    out.push({ key: "", option: null, rows: none });
  }
  return out;
}

export function newColumnId(db: Database) {
  let i = db.columns.length;
  while (db.columns.some((c) => c.id === `c${i}`)) {
    i++;
  }
  return `c${i}`;
}

/** Adds an option to a select-like column if it is new. */
export function withOption(col: DbColumn, value: string): DbColumn {
  const names = col.type === "multi_select" ? listValues(value) : [value];
  const opts = [...(col.options ?? [])];
  for (const n of names) {
    if (n && !opts.some((o) => o.name === n)) {
      opts.push({ name: n, color: colorFor(n, opts.length) });
    }
  }
  return { ...col, options: opts };
}

const DATABASE_BLOCK = /```database\n([\s\S]*?)\n```/g;

/** ```database blocks as plain markdown tables (export, copy). */
export function databasesToMarkdown(md: string) {
  return md.replace(DATABASE_BLOCK, (whole, json: string) => {
    const db = parseDatabase(json);
    if (!db) {
      return whole;
    }
    const cols = db.columns;
    const cell = (s: string) =>
      s
        .replace(/\s*\n\s*/g, " ")
        .replace(/\|/g, "/")
        .trim() || " ";
    const line = (r: string[]) => `| ${r.map(cell).join(" | ")} |`;
    return [
      line(cols.map((c) => c.name)),
      `| ${cols.map(() => "---").join(" | ")} |`,
      ...db.rows.map((r) =>
        line(
          cols.map((c) => {
            const v = r.cells[c.id] ?? "";
            return c.type === "title" && r.page ? `[${v}](note:${r.page})` : v;
          })
        )
      ),
    ].join("\n");
  });
}
