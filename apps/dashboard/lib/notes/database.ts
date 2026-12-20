import { evaluateFormula, type FormulaValue } from "./formula";

/**
 * Notion-style databases inside a note: a ```database fenced block whose
 * body is JSON (columns with types, rows linked to their sub-pages and the
 * saved views). Imported Notion CSVs become one. Notion's export carries
 * the data but not the views, so the views a database gets (board,
 * calendar, timeline, gallery, chart, map…) are worked out from its
 * properties, like Notion would suggest them.
 */

export type ColumnType =
  | "title"
  | "text"
  | "select"
  | "multi_select"
  | "status"
  | "relation"
  | "number"
  | "date"
  | "url"
  | "email"
  | "phone"
  | "checkbox"
  | "files"
  | "place"
  | "secret"
  | "formula";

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

export type NumberFormat = "number" | "dollar" | "euro" | "real" | "percent";

export interface DbColumn {
  id: string;
  name: string;
  type: ColumnType;
  options?: DbOption[];
  /** Numbers: how they were written ("$1,000.00", "12%"). */
  format?: NumberFormat;
  /** Formula columns: the expression (prop("Coluna") * 2…), computed per row. */
  formula?: string;
  /** Legacy (v1): hidden in the only view. */
  hidden?: boolean;
  width?: number;
}

export interface DbRow {
  id: string;
  /** The row's sub-page (note id). */
  page?: string;
  /** column id → value (multi-value: values joined by ", "; files: att:<id>). */
  cells: Record<string, string>;
}

export type ViewType =
  | "table"
  | "board"
  | "timeline"
  | "calendar"
  | "list"
  | "gallery"
  | "chart"
  | "feed"
  | "map"
  | "custom";

export const VIEW_TYPES: ViewType[] = [
  "table",
  "board",
  "timeline",
  "calendar",
  "list",
  "gallery",
  "chart",
  "feed",
  "map",
  "custom",
];

export interface DbFilter {
  column: string;
  /** Matches any of these values (select-like) or contains the text. */
  values: string[];
}

export type ChartKind = "bar" | "bar-horizontal" | "line" | "donut";
export type Aggregate = "count" | "sum" | "avg";

export interface ChartSettings {
  kind: ChartKind;
  /** Category axis (select-like, date or text column). */
  x: string;
  /** Value column (count when empty). */
  y?: string | null;
  agg: Aggregate;
  /** Line charts: running total. */
  cumulative?: boolean;
}

/** Map view look (bklit choropleth). */
export interface MapSettings {
  /** Regions filled by how many items they have, or a dot lattice. */
  style: "regions" | "dots";
  /** Flat, 3D following the pointer, or tilted. */
  camera: "flat" | "pointer" | "tilt";
  marker: "pin" | "circle" | "diamond" | "square" | "triangle";
  graticule: boolean;
  /** Textured background (the chart fill texture of the settings). */
  background: boolean;
}

export const DEFAULT_MAP: MapSettings = {
  style: "regions",
  camera: "flat",
  marker: "pin",
  graticule: true,
  background: false,
};

export interface CustomViewCode {
  code: string;
  /** "notes" / "databases": extra access beyond its own database. */
  access: ("notes" | "databases")[];
  prompt?: string;
  state?: unknown;
  /** "tsx" = React component; HTML otherwise. */
  lang?: "html" | "tsx";
}

export interface DbView {
  id: string;
  name: string;
  type: ViewType;
  sort?: { column: string; dir: "asc" | "desc" } | null;
  groupBy?: string | null;
  filters?: DbFilter[];
  /** Columns hidden in this view. */
  hidden?: string[];
  /** Column order of this view (ids; the rest follow). */
  order?: string[];
  /** Calendar / timeline start date. */
  dateColumn?: string | null;
  /** Timeline end date. */
  endColumn?: string | null;
  /** Map: place column. */
  placeColumn?: string | null;
  /** Map: latitude / longitude columns (used before the place). */
  latColumn?: string | null;
  lngColumn?: string | null;
  /** Gallery / feed card image (files column). */
  coverColumn?: string | null;
  chart?: ChartSettings;
  map?: MapSettings;
  /** Custom view: a mini app Claude wrote for this database. */
  custom?: CustomViewCode;
  wrap?: boolean;
  showIcon?: boolean;
  verticalLines?: boolean;
}

export interface Database {
  v: 2;
  columns: DbColumn[];
  rows: DbRow[];
  /**
   * Big databases keep their rows in an attachment (att:<id>, JSON) so the
   * note stays small; `rows` is then empty in the block and filled on load.
   */
  rowsRef?: string;
  rowCount?: number;
  views: DbView[];
  /** Id of the open view. */
  active: string;
}

export const DATABASE_LANG = "database";

const SECRET_NAME =
  /(credencia|credential|senha|password|passwd|secret|segredo|token|api[ _-]?key|chave|\bkey\b|pin\b)/i;
const LAT_NAME = /^(lat|latitude)$/i;
const LNG_NAME = /^(lng|lon|long|longitude)$/i;
/** Numbers that are identifiers (keep leading zeros, never summed). */
const CODE_NAME =
  /(\bcode\b|código|codigo|\bid\b|insee|postal|zip|\bcep\b|ticket|phone|telefone|\bnif\b|\bvat\b|iban)/i;
const COUNT_NAME =
  /(population|popula|habitantes|count|quantidade|qty|quantity|units|unidades|total|amount|valor|value|sales|vendas|revenue|receita|profit|lucro)/i;
const PLACE_NAME =
  /^(place|location|local|localização|localizacao|endereço|endereco|address|cidade|city|lugar|venue)$/i;
const URL_RE = /^https?:\/\/\S+$/i;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PHONE_RE = /^\+?[\d\s().-]{7,}$/;
const NUMBER_RE = /^[-+]?\s*[$€£]?\s*(?:R\$)?\s*-?[\d.,]+\s*%?$/;
const FILE_RE = /\.(png|jpe?g|gif|webp|avif|svg|heic|pdf|mp4|mov|webm)$/i;
/** A Notion relation in the CSV: "Name (https://www.notion.so/…)". */
const RELATION_ITEM =
  /^(.*?)\s*\((https?:\/\/[^)]*notion\.(?:so|com|site)[^)]*)\)$/;
const RELATION_SPLIT = /\),\s+/;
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
const COORDS = /^\s*(-?\d{1,2}(?:\.\d+)?)\s*,\s*(-?\d{1,3}(?:\.\d+)?)\s*$/;
const START_NAME =
  /(start|início|inicio|open|entrada|date|data|dia|when|quando)/i;
const END_NAME = /(end|fim|close|saída|saida|término|termino|due|prazo)/i;
const MONEY_NAME =
  /(profit|lucro|pnl|p&l|valor|value|amount|total|receita|revenue|price|preço|preco|custo|cost|equity)/i;
const NON_DIGIT = /[^\d,.-]/g;
const COMMA = /,/g;
const DOT = /\./g;
const WORD_CHARS = /[^\w]+/g;
const NEWLINES = /\s*\n\s*/g;
const PIPE = /\|/g;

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
    win: "green",
    bullish: "green",
    buy: "green",
    config: "yellow",
    neutral: "yellow",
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
    loss: "red",
    bearish: "red",
    sell: "red",
  };
  return (
    known[name.toLowerCase()] ??
    (OPTION_COLORS[(index % (OPTION_COLORS.length - 1)) + 1] as OptionColor)
  );
}

const options = (values: string[]): DbOption[] =>
  [...new Set(values)].map((name, i) => ({ name, color: colorFor(name, i) }));

/** "A (https://notion…), B (https://notion…)" → ["A", "B"]; null if not one. */
export function relationNames(v: string): string[] | null {
  const parts = v.trim().split(RELATION_SPLIT);
  const names: string[] = [];
  for (const [i, part] of parts.entries()) {
    const m = RELATION_ITEM.exec(i < parts.length - 1 ? `${part})` : part);
    if (!m) {
      return null;
    }
    names.push((m[1] ?? "").trim() || "Sem título");
  }
  return names;
}

const isFileValue = (v: string) =>
  v.split(LIST_SPLIT).every((p) => FILE_RE.test(p.trim()));

function numberFormat(values: string[]): NumberFormat {
  if (values.some((v) => v.includes("%"))) {
    return "percent";
  }
  if (values.some((v) => v.includes("R$"))) {
    return "real";
  }
  if (values.some((v) => v.includes("$"))) {
    return "dollar";
  }
  if (values.some((v) => v.includes("€"))) {
    return "euro";
  }
  return "number";
}

// biome-ignore lint/complexity/noExcessiveCognitiveComplexity: an ordered list of type rules, clearer flat
export function inferType(
  name: string,
  values: string[],
  first: boolean
): ColumnType {
  if (first) {
    return "title";
  }
  const filled = values.filter((v) => v.trim() !== "");
  if (SECRET_NAME.test(name)) {
    return "secret";
  }
  if (PLACE_NAME.test(name.trim())) {
    return "place";
  }
  if (filled.length === 0) {
    return "text";
  }
  const all = (re: RegExp) => filled.every((v) => re.test(v.trim()));
  if (filled.every((v) => relationNames(v))) {
    return "relation";
  }
  if (filled.every((v) => CHECK_VALUES.has(v.trim().toLowerCase()))) {
    return "checkbox";
  }
  if (filled.every(isFileValue)) {
    return "files";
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
  // identifiers ("01001", "2A", ticket numbers) are text, never options
  if (CODE_NAME.test(name)) {
    return "text";
  }
  if (all(NUMBER_RE)) {
    return "number";
  }
  if (all(COORDS)) {
    return "place";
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
  `c${i}_${s.toLowerCase().normalize("NFD").replace(WORD_CHARS, "").slice(0, 16)}`;

/** Types with options (pills), grouped and filtered by value. */
export const OPTION_TYPES = new Set<ColumnType>([
  "select",
  "multi_select",
  "status",
  "relation",
]);
/** Types holding several values in one cell. */
export const MULTI_TYPES = new Set<ColumnType>([
  "multi_select",
  "relation",
  "files",
]);

export interface CsvOptions {
  /** Row (title, its CSV cells, index) → its sub-page id. */
  rowPage: (title: string, row: string[], index: number) => string | undefined;
  /** Header of the exported view (its visible properties, in order). */
  viewHeader?: string[];
  /** A file of the export (relative path) → att:<id> (null if missing). */
  file?: (path: string) => string | null;
}

/** A database from CSV rows (first row = header). */
export function databaseFromCsv(
  rows: string[][],
  opts: CsvOptions | ((title: string) => string | undefined)
): Database {
  const o: CsvOptions =
    typeof opts === "function" ? { rowPage: (t) => opts(t) } : opts;
  const [head = [], ...body] = rows;
  const columns: DbColumn[] = head.map((name, i) => {
    const values = body.map((r) => r[i] ?? "");
    const type = inferType(name, values, i === 0);
    const col: DbColumn = {
      id: slug(name, i),
      name: name.trim() || name,
      type,
    };
    if (type === "select" || type === "status") {
      col.options = options(values.filter(Boolean));
    }
    if (type === "multi_select") {
      col.options = options(
        values.flatMap((v) => (v ? v.split(LIST_SPLIT) : []))
      );
    }
    if (type === "relation") {
      col.options = options(values.flatMap((v) => relationNames(v) ?? [])).map(
        (op) => ({ ...op, color: "gray" as const })
      );
    }
    if (type === "number") {
      col.format = numberFormat(values.filter(Boolean));
    }
    return col;
  });
  const cellValue = (col: DbColumn, raw: string) => {
    if (col.type === "relation") {
      return (relationNames(raw) ?? []).join(", ");
    }
    if (col.type === "files" && raw && o.file) {
      return raw
        .split(LIST_SPLIT)
        .map((p) => o.file?.(p.trim()) ?? "")
        .filter(Boolean)
        .join(", ");
    }
    return raw;
  };
  const db: Database = {
    v: 2,
    columns,
    rows: body.map((r, n) => {
      const cells: Record<string, string> = {};
      columns.forEach((c, i) => {
        cells[c.id] = cellValue(c, r[i] ?? "");
      });
      const page = o.rowPage(r[0] ?? "", r, n);
      return { id: page ?? `r${n}`, ...(page ? { page } : {}), cells };
    }),
    views: [],
    active: "",
  };
  db.views = autoViews(db, o.viewHeader);
  db.active = db.views[0]?.id ?? "";
  return db;
}

/* --------------------------------- views --------------------------------- */

export const VIEW_LABEL: Record<ViewType, string> = {
  table: "Tabela",
  board: "Quadro",
  timeline: "Linha do tempo",
  calendar: "Calendário",
  list: "Lista",
  gallery: "Galeria",
  chart: "Gráfico",
  feed: "Feed",
  map: "Mapa",
  custom: "Personalizada",
};

const filledIn = (db: Database, c: DbColumn) =>
  db.rows.filter((r) => (r.cells[c.id] ?? "").trim() !== "").length;

/** The best column of some types: most filled, then preferred by name. */
function pick(
  db: Database,
  types: ColumnType[],
  prefer?: RegExp,
  except?: string
): DbColumn | undefined {
  const cols = db.columns.filter(
    (c) => types.includes(c.type) && c.id !== except && filledIn(db, c) > 0
  );
  return [...cols].sort(
    (a, b) =>
      Number(prefer?.test(b.name) ?? 0) - Number(prefer?.test(a.name) ?? 0) ||
      filledIn(db, b) - filledIn(db, a)
  )[0];
}

/** Best grouping: status, then a select with a handful of options. */
function groupColumn(db: Database) {
  const status = pick(db, ["status"]);
  if (status && (status.options?.length ?? 0) > 1) {
    return status;
  }
  const options = (c: DbColumn) => c.options?.length ?? 0;
  // 2–30 options make readable columns; more than that is a long scroll
  const readable = (c: DbColumn) => options(c) >= 2 && options(c) <= 30;
  return db.columns
    .filter(
      (c) =>
        (c.type === "select" || c.type === "status") &&
        options(c) > 1 &&
        filledIn(db, c) > 0
    )
    .sort(
      (a, b) =>
        Number(readable(b)) - Number(readable(a)) ||
        filledIn(db, b) - filledIn(db, a) ||
        options(a) - options(b)
    )[0];
}

/** Settings a view of this type needs, filled in from the properties. */
// biome-ignore lint/complexity/noExcessiveCognitiveComplexity: one case per layout
export function viewDefaults(db: Database, type: ViewType): Partial<DbView> {
  const group = groupColumn(db);
  const start = pick(db, ["date"], START_NAME);
  const end = start ? pick(db, ["date"], END_NAME, start.id) : undefined;
  const cover = pick(db, ["files"]);
  switch (type) {
    case "board":
      return { groupBy: group?.id ?? null };
    case "calendar":
      return { dateColumn: start?.id ?? null };
    case "timeline":
      return { dateColumn: start?.id ?? null, endColumn: end?.id ?? null };
    case "gallery":
    case "feed":
      return { coverColumn: cover?.id ?? null };
    case "map": {
      const lat = db.columns.find(
        (c) => c.type === "number" && LAT_NAME.test(c.name.trim())
      );
      const lng = db.columns.find(
        (c) => c.type === "number" && LNG_NAME.test(c.name.trim())
      );
      return {
        placeColumn: pick(db, ["place"])?.id ?? null,
        latColumn: lat && lng ? lat.id : null,
        lngColumn: lat && lng ? lng.id : null,
      };
    }
    case "chart": {
      const x =
        group ??
        pick(db, ["select", "relation", "multi_select", "status"]) ??
        start;
      // a quantity worth summing (not coordinates or the like)
      const y = db.columns
        .filter(
          (c) =>
            c.type === "number" &&
            !LAT_NAME.test(c.name.trim()) &&
            !LNG_NAME.test(c.name.trim()) &&
            filledIn(db, c) > 0
        )
        .sort(
          (a, b) =>
            Number(MONEY_NAME.test(b.name) || COUNT_NAME.test(b.name)) -
            Number(MONEY_NAME.test(a.name) || COUNT_NAME.test(a.name))
        )
        .find((c) => MONEY_NAME.test(c.name) || COUNT_NAME.test(c.name));
      return {
        chart: {
          kind: x?.type === "date" ? "line" : "bar",
          x: x?.id ?? "",
          y: y?.id ?? null,
          agg: y ? "sum" : "count",
        },
      };
    }
    default:
      return {};
  }
}

let viewSeq = 0;
export function newView(db: Database, type: ViewType, name?: string): DbView {
  viewSeq++;
  const base = name ?? VIEW_LABEL[type];
  const taken = new Set(db.views.map((v) => v.name));
  let label = base;
  for (let k = 2; taken.has(label); k++) {
    label = `${base} ${k}`;
  }
  return {
    id: `v${Date.now().toString(36)}${viewSeq}`,
    name: label,
    type,
    sort: null,
    filters: [],
    hidden: [],
    showIcon: true,
    ...viewDefaults(db, type),
  };
}

/** Which layouts make sense for a database (Notion's suggestions). */
export function suggestedViews(db: Database): ViewType[] {
  const out: ViewType[] = ["table"];
  const d = (t: ViewType) => viewDefaults(db, t);
  if (d("board").groupBy) {
    out.push("board");
  }
  if (d("calendar").dateColumn) {
    out.push("calendar");
  }
  const tl = d("timeline");
  if (tl.dateColumn && tl.endColumn) {
    out.push("timeline");
  }
  if (d("gallery").coverColumn) {
    out.push("gallery");
  }
  const chart = d("chart").chart;
  if (chart?.x && db.rows.length > 1) {
    out.push("chart");
  }
  const map = d("map");
  if (map.placeColumn || map.latColumn) {
    out.push("map");
  }
  return out;
}

/** The views an imported database starts with. */
export function autoViews(db: Database, viewHeader?: string[]): DbView[] {
  return suggestedViews(db).map((type, i) => {
    const v = newView({ ...db, views: [] }, type);
    v.id = `v${i + 1}`;
    // The exported view's properties: shown in its order, the rest hidden
    if (viewHeader && viewHeader.length < db.columns.length) {
      const names = viewHeader.map((h) => h.trim());
      const shown = new Set(names);
      v.hidden = db.columns
        .filter((c) => c.type !== "title" && !shown.has(c.name))
        .map((c) => c.id);
      const used = new Set<string>();
      v.order = names.flatMap((n) => {
        const c = db.columns.find((x) => x.name === n && !used.has(x.id));
        if (!c) {
          return [];
        }
        used.add(c.id);
        return [c.id];
      });
    }
    return v;
  });
}

/** Columns of a view: visible ones, in the view's order (title first). */
export function viewColumns(db: Database, view: DbView) {
  const hidden = new Set(view.hidden ?? []);
  const rank = new Map((view.order ?? []).map((id, i) => [id, i]));
  return db.columns
    .filter((c) => c.type === "title" || !hidden.has(c.id))
    .map((c, i) => ({ c, i }))
    .sort((a, b) => {
      if (a.c.type === "title" || b.c.type === "title") {
        return a.c.type === "title" ? -1 : 1;
      }
      const ra = rank.get(a.c.id) ?? 1000 + a.i;
      const rb = rank.get(b.c.id) ?? 1000 + b.i;
      return ra - rb;
    })
    .map((x) => x.c);
}

export function activeView(db: Database): DbView {
  return (
    db.views.find((v) => v.id === db.active) ??
    db.views[0] ?? { id: "v1", name: "Tabela", type: "table" }
  );
}

export function withView(db: Database, patch: Partial<DbView>): Database {
  const view = activeView(db);
  return {
    ...db,
    views: db.views.map((v) => (v.id === view.id ? { ...v, ...patch } : v)),
  };
}

/** A column's value as a formula sees it (numbers, dates, checkboxes typed). */
function formulaInput(col: DbColumn, v: string): FormulaValue {
  if (!v) {
    return col.type === "checkbox" ? false : null;
  }
  switch (col.type) {
    case "number": {
      const n = numberValue(v);
      return Number.isNaN(n) ? null : n;
    }
    case "checkbox":
      return isChecked(v);
    case "date": {
      const t = dateValue(v);
      return Number.isNaN(t) ? v : new Date(t);
    }
    case "formula": {
      const n = Number(v);
      return v !== "" && !Number.isNaN(n) ? n : v;
    }
    default:
      return v;
  }
}

/** Fills the formula columns of every row (formulas may use other formulas). */
export function withFormulas(db: Database): Database {
  const formulas = db.columns.filter((c) => c.type === "formula" && c.formula);
  if (formulas.length === 0) {
    return db;
  }
  const byName = new Map(db.columns.map((c) => [c.name.toLowerCase(), c]));
  const rows = db.rows.map((r) => {
    const cells = { ...r.cells };
    const get = (name: string) => {
      const col = byName.get(name.toLowerCase());
      return col ? formulaInput(col, cells[col.id] ?? "") : null;
    };
    // two passes so a formula can use one defined after it
    for (let pass = 0; pass < 2; pass++) {
      for (const c of formulas) {
        cells[c.id] = evaluateFormula(c.formula ?? "", get);
      }
    }
    return { ...r, cells };
  });
  return { ...db, rows };
}

/** Drops computed formula values before saving (they are recomputed). */
export function stripFormulas(db: Database): Database {
  const ids = db.columns.filter((c) => c.type === "formula").map((c) => c.id);
  if (ids.length === 0) {
    return db;
  }
  return {
    ...db,
    rows: db.rows.map((r) => {
      const cells = { ...r.cells };
      for (const id of ids) {
        delete cells[id];
      }
      return { ...r, cells };
    }),
  };
}

export function databaseBlock(db: Database) {
  return `\`\`\`${DATABASE_LANG}\n${JSON.stringify(db)}\n\`\`\``;
}

/** Rows above this size go to an attachment (notes stay well under 1 MB). */
export const BIG_ROWS_CHARS = 200_000;

type LegacyDatabase = Omit<Database, "v" | "views" | "active"> & {
  v?: number;
  views?: DbView[];
  active?: string;
  view?: Omit<DbView, "id" | "name">;
};

export function parseDatabase(source: string): Database | null {
  try {
    const raw = JSON.parse(source) as LegacyDatabase;
    if (!(Array.isArray(raw.columns) && Array.isArray(raw.rows))) {
      return null;
    }
    if (Array.isArray(raw.views) && raw.views.length > 0) {
      return {
        v: 2,
        columns: raw.columns,
        rows: raw.rows,
        views: raw.views,
        active: raw.active ?? raw.views[0]?.id ?? "",
        ...(raw.rowsRef
          ? { rowsRef: raw.rowsRef, rowCount: raw.rowCount }
          : {}),
      };
    }
    // v1: one view; hidden lived on the columns
    const old = raw.view ?? { type: "table" as const };
    const view: DbView = {
      ...old,
      id: "v1",
      name: VIEW_LABEL[old.type] ?? "Tabela",
      hidden: raw.columns.filter((c) => c.hidden).map((c) => c.id),
      showIcon: true,
    };
    return {
      v: 2,
      columns: raw.columns.map(({ hidden: _h, ...c }) => c),
      rows: raw.rows,
      views: [view],
      active: "v1",
    };
  } catch {
    return null;
  }
}

/* --------------------------------- values -------------------------------- */

export const titleColumn = (db: Database) =>
  db.columns.find((c) => c.type === "title") ?? db.columns[0];

export const listValues = (v: string) =>
  v ? v.split(LIST_SPLIT).filter(Boolean) : [];

/** The values of a cell (several for multi-value types). */
export function cellValues(col: DbColumn, v: string) {
  if (MULTI_TYPES.has(col.type)) {
    return listValues(v);
  }
  return v ? [v] : [];
}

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
/** Notion ranges: "May 1, 2026 → May 3, 2026". */
const RANGE = /\s*→\s*/;

/** Notion's "December 7, 2026 9:30 AM (GMT+2)" or ISO → ms (NaN if unknown). */
export function dateValue(v: string) {
  const first = v.split(RANGE)[0]?.trim() ?? "";
  const m = NOTION_PARTS.exec(first);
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
  return Date.parse(first);
}

/** End of a Notion date range ("A → B"), or NaN. */
export function dateEnd(v: string) {
  const parts = v.split(RANGE);
  return parts.length > 1 ? dateValue(parts[1] ?? "") : Number.NaN;
}

/** "$1,234.50", "-$14.00", "1.234,5", "12%" → number (NaN if none). */
export function numberValue(v: string) {
  let s = v.replace(NON_DIGIT, "");
  const lastComma = s.lastIndexOf(",");
  const lastDot = s.lastIndexOf(".");
  if (lastComma > lastDot) {
    s = s.replace(DOT, "").replace(",", ".");
  } else {
    s = s.replace(COMMA, "");
  }
  return Number.parseFloat(s);
}

export function coordinates(v: string): [number, number] | null {
  const m = COORDS.exec(v);
  return m ? [Number(m[1]), Number(m[2])] : null;
}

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
  if (type === "formula" && !Number.isNaN(Number(a)) && !Number.isNaN(Number(b))) {
    return Number(a) - Number(b);
  }
  if (type === "date") {
    return dateValue(a) - dateValue(b);
  }
  if (type === "checkbox") {
    return Number(isChecked(b)) - Number(isChecked(a));
  }
  return a.localeCompare(b, undefined, { numeric: true, sensitivity: "base" });
}

/** Rows after search, filters and sort of a view. */
export function visibleRows(
  db: Database,
  query: string,
  view: DbView = activeView(db)
) {
  const q = query.trim().toLowerCase();
  const filters = (view.filters ?? []).filter((f) => f.values.length > 0);
  let rows = db.rows.filter((r) => {
    if (
      q &&
      !db.columns.some(
        (c) =>
          c.type !== "secret" &&
          c.type !== "files" &&
          (r.cells[c.id] ?? "").toLowerCase().includes(q)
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
      if (col.type === "checkbox") {
        return f.values.includes(isChecked(v) ? "Yes" : "No");
      }
      const have = cellValues(col, v);
      return f.values.some((x) => have.includes(x));
    });
  });
  const sort = view.sort;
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

/** Groups by an option column (board, grouped list). */
export function groupRows(db: Database, rows: DbRow[], columnId: string) {
  const col = db.columns.find((c) => c.id === columnId);
  if (!col) {
    return [{ key: "", option: null, rows }];
  }
  const names = (col.options ?? []).map((o) => o.name);
  const groups = new Map<string, DbRow[]>(names.map((n) => [n, []]));
  const none: DbRow[] = [];
  for (const r of rows) {
    const keys = cellValues(col, r.cells[col.id] ?? "");
    if (keys.length === 0) {
      none.push(r);
    }
    for (const k of keys) {
      const list = groups.get(k) ?? [];
      list.push(r);
      groups.set(k, list);
    }
  }
  const out = [...groups.entries()]
    .filter(([, list]) => list.length > 0 || col.type !== "relation")
    .map(([key, list]) => ({
      key,
      option: col.options?.find((o) => o.name === key) ?? null,
      rows: list,
    }));
  if (none.length > 0) {
    out.push({ key: "", option: null, rows: none });
  }
  return out;
}

const DAY = 86_400_000;
const monthKey = (t: number) => {
  const d = new Date(t);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
};

/** The chart categories a cell falls in. */
function chartKeys(x: DbColumn, raw: string) {
  let keys: string[];
  if (x.type === "date") {
    const t = dateValue(raw);
    keys = Number.isNaN(t) ? [] : [monthKey(t)];
  } else if (x.type === "checkbox") {
    keys = [isChecked(raw) ? "Sim" : "Não"];
  } else {
    keys = cellValues(x, raw);
  }
  return keys.length > 0 ? keys : [`Sem ${x.name}`];
}

function aggregate(
  a: { sum: number; n: number },
  agg: Aggregate,
  sum: boolean
) {
  if (agg === "avg" && a.n > 0) {
    return a.sum / a.n;
  }
  return agg === "count" || !sum ? a.n : a.sum;
}

/** Points of a chart view: category → aggregated value. */
export function chartData(db: Database, rows: DbRow[], s: ChartSettings) {
  const x = db.columns.find((c) => c.id === s.x);
  const y = s.y ? db.columns.find((c) => c.id === s.y) : undefined;
  if (!x) {
    return [];
  }
  const acc = new Map<string, { sum: number; n: number }>();
  for (const r of rows) {
    const value = y ? numberValue(r.cells[y.id] ?? "") : 1;
    for (const k of chartKeys(x, r.cells[x.id] ?? "")) {
      const a = acc.get(k) ?? { sum: 0, n: 0 };
      if (!Number.isNaN(value)) {
        a.sum += value;
        a.n += 1;
      }
      acc.set(k, a);
    }
  }
  let points = [...acc.entries()].map(([label, a]) => ({
    label,
    value: aggregate(a, s.agg, Boolean(y)),
  }));
  if (x.type === "date") {
    points.sort((a, b) => a.label.localeCompare(b.label));
    if (s.cumulative) {
      let run = 0;
      points = points.map((p) => {
        run += p.value;
        return { ...p, value: run };
      });
    }
    return points;
  }
  const order = x.options?.map((o) => o.name);
  const rank = (label: string) => (order ? order.indexOf(label) + 1 || 999 : 0);
  return points.sort((a, b) =>
    order ? rank(a.label) - rank(b.label) : b.value - a.value
  );
}

/** Start/end (ms, end inclusive day) of a row in a calendar/timeline view. */
export function rowSpan(
  row: DbRow,
  start: string | null | undefined,
  end: string | null | undefined
) {
  const sv = start ? (row.cells[start] ?? "") : "";
  const s = dateValue(sv);
  if (Number.isNaN(s)) {
    return null;
  }
  const rangeEnd = dateEnd(sv);
  const e = end ? dateValue(row.cells[end] ?? "") : rangeEnd;
  const finish = Number.isNaN(e) ? s : Math.max(e, s);
  return { start: s, end: finish, days: Math.floor((finish - s) / DAY) + 1 };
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
  const names = MULTI_TYPES.has(col.type) ? listValues(value) : [value];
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
      s.replace(NEWLINES, " ").replace(PIPE, "/").trim() || " ";
    const line = (r: string[]) => `| ${r.map(cell).join(" | ")} |`;
    return [
      line(cols.map((c) => c.name)),
      `| ${cols.map(() => "---").join(" | ")} |`,
      ...db.rows.map((r) =>
        line(
          cols.map((c) => {
            const v = r.cells[c.id] ?? "";
            if (c.type === "files") {
              return cellValues(c, v)
                .map((id, i) => `![arquivo ${i + 1}](${id})`)
                .join(" ");
            }
            return c.type === "title" && r.page ? `[${v}](note:${r.page})` : v;
          })
        )
      ),
    ].join("\n");
  });
}
