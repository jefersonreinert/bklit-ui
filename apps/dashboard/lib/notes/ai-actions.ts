"use client";

/**
 * The page AI's hands: it reads the page (icon, cover, databases…) as JSON,
 * Claude answers with a list of operations, and they are applied here —
 * change the icon or cover, edit database columns, rows, relations and
 * formulas, add views, create sub-pages — with one undo for the whole batch.
 */

import {
  autoViews,
  type ColumnType,
  type Database,
  type DbColumn,
  type DbOption,
  type DbRow,
  type DbView,
  DATABASE_LANG,
  MULTI_TYPES,
  newView,
  OPTION_COLORS,
  OPTION_TYPES,
  parseDatabase,
  stripFormulas,
  titleColumn,
  VIEW_TYPES,
  type ViewType,
  withFormulas,
} from "./database";
import {
  createNote,
  currentFiles,
  currentNotes,
  deleteNote,
  fileBlob,
  replaceFile,
  saveNote,
} from "./db";
import { formulaError } from "./formula";
import {
  loadTextLogos,
  loadTradingLogos,
  textValue,
  tradingValue,
} from "./local-logos";
import { loadLogos, logoValue } from "./svgl";

/** "trading:AAPL" / "text:OpenAI" → the stored logo value, or null. */
async function localLogo(ref: string): Promise<string | null> {
  const [kind, ...rest] = ref.split(":");
  const name = rest.join(":").trim();
  if (!name) {
    return null;
  }
  if (kind === "trading") {
    const list = await loadTradingLogos().catch(() => []);
    const t = name.toUpperCase();
    const hit = list.find((l) => l.t === t) ?? list.find((l) => l.t.startsWith(t));
    return hit ? tradingValue(hit) : null;
  }
  if (kind === "text") {
    const list = await loadTextLogos().catch(() => []);
    const n = name.toLowerCase();
    const hit =
      list.find((l) => l.t.toLowerCase() === n || l.n === `${n}-text`) ??
      list.find((l) => l.t.toLowerCase().includes(n) || l.n.includes(n));
    return hit ? textValue(hit) : null;
  }
  return null;
}
import type { Note } from "./types";

export type WriteRequest = { mode: "append" | "replace"; instruction: string };

export interface AiOp {
  op: string;
  [key: string]: unknown;
}

export interface AiPlan {
  ops: AiOp[];
  message?: string;
}

const COVER_COUNT = 8;
const MAX_CONTEXT = 10_500;
const MAX_CELL = 80;
const COLUMN_TYPES = new Set<ColumnType>([
  "title",
  "text",
  "select",
  "multi_select",
  "status",
  "relation",
  "number",
  "date",
  "url",
  "email",
  "phone",
  "checkbox",
  "files",
  "place",
  "secret",
  "formula",
]);
const NUMBER_FORMATS = new Set(["number", "dollar", "euro", "real", "percent"]);
const ATT = /^att:/;
const FENCE_END = /^\s*```\s*$/;

/* ------------------------------ blocks in text ----------------------------- */

interface Block {
  start: number;
  end: number;
  db: Database;
}

function findBlocks(content: string): Block[] {
  const lines = content.split("\n");
  const out: Block[] = [];
  for (let i = 0; i < lines.length; i++) {
    if ((lines[i] ?? "").trim() !== `\`\`\`${DATABASE_LANG}`) {
      continue;
    }
    let j = i + 1;
    while (j < lines.length && !FENCE_END.test(lines[j] ?? "")) {
      j++;
    }
    const db = parseDatabase(lines.slice(i + 1, j).join("\n"));
    if (db) {
      out.push({ start: i, end: j, db });
    }
    i = j;
  }
  return out;
}

async function withRows(db: Database): Promise<Database> {
  if (!db.rowsRef) {
    return db;
  }
  const blob = await fileBlob(db.rowsRef.replace(ATT, ""));
  if (!blob) {
    return db;
  }
  try {
    return { ...db, rows: JSON.parse(await blob.text()) as DbRow[] };
  } catch {
    return db;
  }
}

/* --------------------------------- context -------------------------------- */

const clip = (v: string) => (v.length > MAX_CELL ? `${v.slice(0, MAX_CELL)}…` : v);

function dbSummary(db: Database, index: number, maxRows: number) {
  const calc = withFormulas(db);
  const title = titleColumn(db);
  return {
    db: index,
    rowCount: db.rows.length,
    columns: db.columns.map((c) => ({
      id: c.id,
      name: c.name,
      type: c.type,
      ...(c.options?.length ? { options: c.options.map((o) => o.name) } : {}),
      ...(c.formula ? { formula: c.formula } : {}),
      ...(c.format ? { format: c.format } : {}),
    })),
    views: db.views.map((v) => ({ id: v.id, name: v.name, type: v.type })),
    rows: calc.rows.slice(0, maxRows).map((r) => {
      const cells: Record<string, string> = {};
      for (const c of db.columns) {
        const v = r.cells[c.id] ?? "";
        if (v && c.id !== title?.id) {
          // never send hidden credentials to the AI
          cells[c.name] = c.type === "secret" ? "(oculto)" : clip(v);
        }
      }
      return { id: r.id, title: r.cells[title?.id ?? ""] ?? "", cells };
    }),
  };
}

/** The page as the AI sees it (kept under the chat's size limit). */
export async function pageContext(note: Note, notes: Note[]) {
  const blocks = findBlocks(note.content);
  const dbs = await Promise.all(blocks.map((b) => withRows(b.db)));
  const parent = notes.find((n) => n.id === note.parentId);
  const children = notes.filter((n) => n.parentId === note.id);
  const library = currentFiles()
    .filter((f) => f.library && f.type.startsWith("image/"))
    .map((f) => f.name)
    .slice(0, 30);
  const text = note.content.replace(/```database\n[\s\S]*?\n```/g, "[banco]");
  const build = (
    maxRows: number,
    textChars: number,
    pages: number,
    subpages: number
  ) =>
    JSON.stringify({
      page: {
        title: note.title,
        icon: note.icon?.startsWith("att:") ? "(imagem)" : (note.icon ?? null),
        cover: note.cover?.startsWith("att:") ? "(imagem)" : (note.cover ?? null),
        folder: note.folder,
        pinned: note.pinned,
        parent: parent?.title ?? null,
        subpageCount: children.length,
        subpages: children.slice(0, subpages).map((c) => c.title),
      },
      text: text.slice(0, textChars),
      databases: dbs.map((db, i) => dbSummary(db, i, maxRows)),
      coverLibrary: library,
      otherPages: notes
        .filter((n) => n.id !== note.id)
        .slice(0, pages)
        .map((n) => n.title),
    });
  // shrink until it fits
  for (const [rows, chars, pages, subs] of [
    [40, 2500, 150, 150],
    [20, 1500, 80, 100],
    [10, 800, 40, 60],
    [5, 400, 20, 40],
    [0, 200, 0, 20],
  ] as const) {
    const out = build(rows, chars, pages, subs);
    if (out.length <= MAX_CONTEXT || rows === 0) {
      return out.slice(0, MAX_CONTEXT);
    }
  }
  return "";
}

/* ---------------------------------- plan ---------------------------------- */

export function parsePlan(text: string): AiPlan | null {
  const a = text.indexOf("{");
  const b = text.lastIndexOf("}");
  if (a < 0 || b <= a) {
    return null;
  }
  try {
    const raw = JSON.parse(text.slice(a, b + 1)) as Partial<AiPlan>;
    const ops = Array.isArray(raw.ops)
      ? raw.ops.filter(
          (o): o is AiOp =>
            Boolean(o) && typeof o === "object" && typeof o.op === "string"
        )
      : [];
    return {
      ops,
      message: typeof raw.message === "string" ? raw.message : undefined,
    };
  } catch {
    return null;
  }
}

/* --------------------------------- helpers -------------------------------- */

const s = (v: unknown) => (typeof v === "string" ? v : v == null ? "" : String(v));
const low = (v: string) => v.trim().toLowerCase();

function findCol(db: Database, ref: unknown): DbColumn | undefined {
  const r = s(ref);
  return (
    db.columns.find((c) => c.id === r) ??
    db.columns.find((c) => low(c.name) === low(r))
  );
}

function findView(db: Database, ref: unknown): DbView | undefined {
  const r = s(ref);
  return (
    db.views.find((v) => v.id === r) ?? db.views.find((v) => low(v.name) === low(r))
  );
}

function findRows(db: Database, refs: unknown): DbRow[] {
  if (refs === "all") {
    return db.rows;
  }
  const list = Array.isArray(refs) ? refs.map(s) : [s(refs)];
  const title = titleColumn(db);
  return db.rows.filter((r) =>
    list.some(
      (x) =>
        x === r.id ||
        x === r.page ||
        low(r.cells[title?.id ?? ""] ?? "") === low(x)
    )
  );
}

function withOptions(col: DbColumn, values: string[]): DbColumn {
  if (!OPTION_TYPES.has(col.type)) {
    return col;
  }
  const have = col.options ?? [];
  const add: DbOption[] = [];
  for (const v of values) {
    if (v && !have.some((o) => o.name === v) && !add.some((o) => o.name === v)) {
      const color = OPTION_COLORS[((have.length + add.length) % (OPTION_COLORS.length - 1)) + 1];
      add.push({ name: v, color: color ?? "gray" });
    }
  }
  return add.length ? { ...col, options: [...have, ...add] } : col;
}

/** A value from the AI, normalized for the column type. */
function cellValue(col: DbColumn, v: unknown): string {
  if (Array.isArray(v)) {
    return v.map(s).join(", ");
  }
  if (col.type === "checkbox") {
    const t = low(s(v));
    return ["yes", "sim", "true", "1", "x"].includes(t) || v === true ? "Yes" : "No";
  }
  return s(v);
}

function splitValues(col: DbColumn, v: string) {
  return MULTI_TYPES.has(col.type) ? v.split(",").map((x) => x.trim()).filter(Boolean) : [v];
}

function setCells(db: Database, row: DbRow, set: Record<string, unknown>) {
  let columns = db.columns;
  const cells = { ...row.cells };
  for (const [key, raw] of Object.entries(set)) {
    const col = columns.find((c) => c.id === key) ?? columns.find((c) => low(c.name) === low(key));
    if (!col || col.type === "formula") {
      continue;
    }
    const value = cellValue(col, raw);
    cells[col.id] = value;
    const next = withOptions(col, splitValues(col, value));
    if (next !== col) {
      columns = columns.map((c) => (c.id === col.id ? next : c));
    }
  }
  return { columns, row: { ...row, cells } };
}

function columnType(v: unknown, fallback: ColumnType): ColumnType {
  const t = s(v) as ColumnType;
  return COLUMN_TYPES.has(t) ? t : fallback;
}

function viewPatch(db: Database, op: AiOp): Partial<DbView> {
  const p: Partial<DbView> = {};
  const id = (ref: unknown) => findCol(db, ref)?.id ?? null;
  if (op.name) {
    p.name = s(op.name);
  }
  if (op.groupBy !== undefined) {
    p.groupBy = id(op.groupBy);
  }
  if (op.dateColumn !== undefined) {
    p.dateColumn = id(op.dateColumn);
  }
  if (op.endColumn !== undefined) {
    p.endColumn = id(op.endColumn);
  }
  if (op.sort && typeof op.sort === "object") {
    const so = op.sort as { column?: unknown; dir?: unknown };
    const col = id(so.column);
    p.sort = col ? { column: col, dir: so.dir === "desc" ? "desc" : "asc" } : null;
  } else if (op.sort === null) {
    p.sort = null;
  }
  if (Array.isArray(op.filters)) {
    p.filters = op.filters.flatMap((f) => {
      const ff = f as { column?: unknown; values?: unknown };
      const col = id(ff.column);
      const values = Array.isArray(ff.values) ? ff.values.map(s) : [s(ff.values)];
      return col ? [{ column: col, values: values.filter(Boolean) }] : [];
    });
  }
  if (Array.isArray(op.hidden)) {
    p.hidden = op.hidden.map(id).filter((x): x is string => Boolean(x));
  }
  if (op.chart && typeof op.chart === "object") {
    const c = op.chart as { kind?: unknown; x?: unknown; y?: unknown; agg?: unknown };
    const kinds = ["bar", "bar-horizontal", "line", "donut"] as const;
    const kind = kinds.find((k) => k === c.kind) ?? "bar";
    const aggs = ["count", "sum", "avg"] as const;
    p.chart = {
      kind,
      x: id(c.x) ?? db.columns[0]?.id ?? "",
      y: c.y ? id(c.y) : null,
      agg: aggs.find((a) => a === c.agg) ?? (c.y ? "sum" : "count"),
    };
  }
  return p;
}

/* ---------------------------------- apply --------------------------------- */

type Resolved = { value: string | undefined } | { error: string };

async function svglLogo(name: string): Promise<string | null> {
  const n = low(name);
  const logos = await loadLogos().catch(() => []);
  const logo =
    logos.find((l) => low(l.title) === n) ??
    logos.find((l) => low(l.title).includes(n));
  return logo ? logoValue(logo) : null;
}

/** emoji | "logo:<brand>" | "trading:<ticker>" | "none" → stored icon. */
async function resolveIcon(raw: unknown): Promise<Resolved> {
  const icon = s(raw).trim();
  if (icon === "none" || icon === "") {
    return { value: undefined };
  }
  const lower = icon.toLowerCase();
  if (lower.startsWith("trading:")) {
    const v = await localLogo(`trading:${icon.slice(8)}`);
    return v ? { value: v } : { error: `ticker "${icon.slice(8)}" não encontrado` };
  }
  if (lower.startsWith("logo:")) {
    const v = await svglLogo(icon.slice(5));
    return v ? { value: v } : { error: `logo "${icon.slice(5)}" não encontrado` };
  }
  return { value: [...icon].slice(0, 4).join("") };
}

/** grad:n | text:<brand> | trading:<ticker> | logo:<brand> | library:<file> | none. */
async function resolveCover(raw: unknown): Promise<Resolved> {
  const cover = s(raw).trim();
  const lower = cover.toLowerCase();
  const grad = /^grad:(\d+)$/.exec(lower);
  if (grad) {
    return { value: `grad:${Math.min(COVER_COUNT - 1, Number(grad[1]))}` };
  }
  if (lower.startsWith("trading:") || lower.startsWith("text:")) {
    const i = cover.indexOf(":");
    const v = await localLogo(`${lower.slice(0, i)}:${cover.slice(i + 1)}`);
    return v ? { value: v } : { error: `logo "${cover}" não encontrado` };
  }
  if (lower.startsWith("logo:")) {
    const v = await svglLogo(cover.slice(5));
    return v ? { value: v } : { error: `logo "${cover.slice(5)}" não encontrado` };
  }
  if (lower.startsWith("library:")) {
    const name = low(cover.slice(8));
    const f =
      currentFiles().find((x) => x.library && low(x.name) === name) ??
      currentFiles().find((x) => x.library && low(x.name).includes(name));
    return f ? { value: `att:${f.id}` } : { error: "imagem da biblioteca não encontrada" };
  }
  if (cover === "none" || cover === "") {
    return { value: undefined };
  }
  return { error: "capa inválida" };
}
export interface ApplyResult {
  done: string[];
  errors: string[];
  write: WriteRequest | null;
  undo: () => void;
  content: string;
}

/**
 * Applies the plan to the page. `rename` keeps [[links]] in step when a page
 * changes title. Everything changed can be undone at once.
 */
export async function applyPlan(
  note: Note,
  plan: AiPlan,
  opts: { rename: (n: Note, title: string) => void; defaultMode: "append" | "replace" }
): Promise<ApplyResult> {
  const done: string[] = [];
  const errors: string[] = [];
  const snapshots = new Map<string, Note>();
  const created: string[] = [];
  const deleted: Note[] = [];
  const oldRows = new Map<string, Blob>();
  let write: WriteRequest | null = null;

  const all = () => currentNotes();
  const remember = (n: Note) => {
    if (!snapshots.has(n.id)) {
      snapshots.set(n.id, n);
    }
  };
  /** This page and everything inside it (sub-pages, their sub-pages…). */
  const descendants = () => {
    const out: Note[] = [];
    const seen = new Set([note.id]);
    let level = [note.id];
    while (level.length > 0) {
      const next = all().filter(
        (n) => n.parentId && level.includes(n.parentId) && !seen.has(n.id)
      );
      for (const n of next) {
        seen.add(n.id);
        out.push(n);
      }
      level = next.map((n) => n.id);
    }
    return out;
  };
  // Pages of this page win over same-named pages elsewhere
  const byTitle = (title: string) => {
    const t = low(title);
    return (
      descendants().find((n) => low(n.title) === t) ??
      all().find((n) => low(n.title) === t)
    );
  };
  const target = (op: AiOp): Note | undefined => {
    if (!op.page) {
      return all().find((n) => n.id === note.id) ?? note;
    }
    return byTitle(s(op.page));
  };
  /** "subpages" | "all" | "this_and_all" | [titles] → pages */
  const pickPages = (spec: unknown): Note[] => {
    const self = all().find((n) => n.id === note.id) ?? note;
    if (spec === "subpages" || spec === "children") {
      return all().filter((n) => n.parentId === note.id);
    }
    if (spec === "all" || spec === "descendants") {
      return descendants();
    }
    if (spec === "this_and_all") {
      return [self, ...descendants()];
    }
    if (Array.isArray(spec)) {
      return spec.map(s).map(byTitle).filter((n): n is Note => Boolean(n));
    }
    return [];
  };
  // Icon/cover changes are summed up in one line at the end
  const changed = { icon: new Set<string>(), cover: new Set<string>() };
  const count = (n: Note, what: "icon" | "cover") => changed[what].add(n.id);
  const patchNote = (n: Note, patch: Partial<Note>) => {
    remember(n);
    saveNote({ ...(all().find((x) => x.id === n.id) ?? n), ...patch });
  };

  // Databases are edited in memory and written back once at the end
  let content = (all().find((n) => n.id === note.id) ?? note).content;
  const blocks = findBlocks(content);
  const dbs = await Promise.all(blocks.map((b) => withRows(b.db)));
  const touched = new Set<number>();
  const appended: Database[] = [];
  const appendedTitles: string[] = [];

  const dbAt = (op: AiOp): number | null => {
    const i = Number(op.db ?? 0);
    if (Number.isInteger(i) && i >= 0 && i < dbs.length) {
      return i;
    }
    errors.push("banco de dados não encontrado");
    return null;
  };
  const newPage = (title: string) =>
    createNote({ title: title || "Sem título", parentId: note.id, folder: note.folder });

  for (const op of plan.ops) {
    try {
      switch (op.op) {
        case "set_icon":
        case "set_cover": {
          const n = target(op);
          if (!n) {
            errors.push(`página "${s(op.page)}" não encontrada`);
            break;
          }
          const isIcon = op.op === "set_icon";
          const r = isIcon ? await resolveIcon(op.icon) : await resolveCover(op.cover);
          if ("error" in r) {
            errors.push(r.error);
            break;
          }
          patchNote(n, isIcon ? { icon: r.value } : { cover: r.value });
          count(n, isIcon ? "icon" : "cover");
          break;
        }
        case "set_many": {
          // Same icon and/or cover on many pages at once
          const pages = pickPages(op.pages);
          if (pages.length === 0) {
            errors.push("nenhuma página encontrada");
            break;
          }
          const icon = op.icon === undefined ? null : await resolveIcon(op.icon);
          const cover = op.cover === undefined ? null : await resolveCover(op.cover);
          if (icon && "error" in icon) {
            errors.push(icon.error);
          }
          if (cover && "error" in cover) {
            errors.push(cover.error);
          }
          for (const p of pages) {
            const patch: Partial<Note> = {};
            if (icon && !("error" in icon)) {
              patch.icon = icon.value;
              count(p, "icon");
            }
            if (cover && !("error" in cover)) {
              patch.cover = cover.value;
              count(p, "cover");
            }
            if (Object.keys(patch).length > 0) {
              patchNote(p, patch);
            }
          }
          break;
        }        case "rename": {
          const n = target(op);
          const title = s(op.title).trim();
          if (!(n && title)) {
            break;
          }
          remember(n);
          opts.rename(n, title);
          done.push("título");
          break;
        }
        case "pin": {
          const n = target(op);
          if (n) {
            patchNote(n, { pinned: op.pinned !== false });
            done.push(op.pinned === false ? "desafixada" : "favoritos");
          }
          break;
        }
        case "create_page": {
          const p = createNote({
            title: s(op.title) || "Nova página",
            parentId: note.id,
            folder: note.folder,
            icon: s(op.icon) || undefined,
            content: s(op.content),
          });
          created.push(p.id);
          done.push(`subpágina "${p.title}"`);
          break;
        }
        case "write": {
          write = {
            mode: op.mode === "replace" ? "replace" : op.mode === "append" ? "append" : opts.defaultMode,
            instruction: s(op.instruction),
          };
          break;
        }
        case "create_database": {
          const cols = Array.isArray(op.columns) ? op.columns : [];
          const columns: DbColumn[] = cols.map((c, i) => {
            const cc = c as Record<string, unknown>;
            const type = columnType(cc.type, i === 0 ? "title" : "text");
            return {
              id: `c${i + 1}`,
              name: s(cc.name) || `Coluna ${i + 1}`,
              type,
              ...(cc.formula ? { formula: s(cc.formula) } : {}),
              ...(NUMBER_FORMATS.has(s(cc.format)) ? { format: s(cc.format) as DbColumn["format"] } : {}),
            };
          });
          if (!columns.some((c) => c.type === "title")) {
            columns.unshift({ id: "c0", name: "Nome", type: "title" });
          }
          let db: Database = { v: 2, columns, rows: [], views: [], active: "" };
          for (const c of cols) {
            const cc = c as Record<string, unknown>;
            const col = findCol(db, cc.name);
            if (col && Array.isArray(cc.options)) {
              db = {
                ...db,
                columns: db.columns.map((x) => (x.id === col.id ? withOptions(x, cc.options as string[]) : x)),
              };
            }
          }
          const rows = Array.isArray(op.rows) ? op.rows : [];
          const title = titleColumn(db);
          for (const r of rows) {
            const values = (r ?? {}) as Record<string, unknown>;
            const name = s(values[title?.name ?? ""] ?? values[title?.id ?? ""]) || "Sem título";
            const page = newPage(name);
            created.push(page.id);
            const base: DbRow = { id: page.id, page: page.id, cells: Object.fromEntries(db.columns.map((c) => [c.id, ""])) };
            const res = setCells(db, base, { ...values, [title?.id ?? ""]: name });
            db = { ...db, columns: res.columns, rows: [...db.rows, res.row] };
          }
          const wanted = (Array.isArray(op.views) ? op.views.map(s) : []).filter((t): t is ViewType =>
            (VIEW_TYPES as string[]).includes(t)
          );
          let views = wanted.length
            ? wanted.map((t) => newView({ ...db, views: [] }, t))
            : autoViews(db);
          if (views.length === 0) {
            views = [newView(db, "table")];
          }
          db = { ...db, views, active: views[0]?.id ?? "" };
          appended.push(db);
          appendedTitles.push(s(op.title));
          done.push("banco de dados");
          break;
        }
        case "db_add_column": {
          const i = dbAt(op);
          if (i === null) {
            break;
          }
          const db = dbs[i] as Database;
          const type = columnType(op.type, "text");
          if (type === "formula" && op.formula) {
            const err = formulaError(s(op.formula));
            if (err) {
              errors.push(`fórmula: ${err}`);
            }
          }
          let col: DbColumn = {
            id: `c${Date.now().toString(36)}${db.columns.length}`,
            name: s(op.name) || "Nova coluna",
            type,
            ...(op.formula ? { formula: s(op.formula) } : {}),
            ...(NUMBER_FORMATS.has(s(op.format)) ? { format: s(op.format) as DbColumn["format"] } : {}),
          };
          if (Array.isArray(op.options)) {
            col = withOptions(col, op.options.map(s));
          }
          dbs[i] = {
            ...db,
            columns: [...db.columns, col],
            rows: db.rows.map((r) => ({ ...r, cells: { ...r.cells, [col.id]: "" } })),
          };
          touched.add(i);
          done.push(`coluna "${col.name}"`);
          break;
        }
        case "db_update_column": {
          const i = dbAt(op);
          if (i === null) {
            break;
          }
          const db = dbs[i] as Database;
          const col = findCol(db, op.column);
          if (!col) {
            errors.push(`coluna "${s(op.column)}" não encontrada`);
            break;
          }
          let next: DbColumn = { ...col };
          if (op.name) {
            next.name = s(op.name);
          }
          if (op.type) {
            next.type = columnType(op.type, col.type);
          }
          if (op.formula !== undefined) {
            next.formula = s(op.formula);
            next.type = "formula";
            const err = formulaError(next.formula);
            if (err) {
              errors.push(`fórmula: ${err}`);
            }
          }
          if (NUMBER_FORMATS.has(s(op.format))) {
            next.format = s(op.format) as DbColumn["format"];
          }
          if (Array.isArray(op.options)) {
            next = withOptions({ ...next, options: next.options?.filter((o) => (op.options as unknown[]).map(s).includes(o.name)) }, op.options.map(s));
          }
          dbs[i] = { ...db, columns: db.columns.map((c) => (c.id === col.id ? next : c)) };
          touched.add(i);
          done.push(`coluna "${next.name}"`);
          break;
        }
        case "db_delete_column": {
          const i = dbAt(op);
          if (i === null) {
            break;
          }
          const db = dbs[i] as Database;
          const col = findCol(db, op.column);
          if (!col || col.type === "title") {
            errors.push("essa coluna não pode ser apagada");
            break;
          }
          dbs[i] = {
            ...db,
            columns: db.columns.filter((c) => c.id !== col.id),
            rows: db.rows.map((r) => {
              const cells = { ...r.cells };
              delete cells[col.id];
              return { ...r, cells };
            }),
          };
          touched.add(i);
          done.push(`coluna "${col.name}" removida`);
          break;
        }
        case "db_add_rows": {
          const i = dbAt(op);
          if (i === null) {
            break;
          }
          let db = dbs[i] as Database;
          const title = titleColumn(db);
          const rows = Array.isArray(op.rows) ? op.rows : [];
          for (const r of rows) {
            const values = (r ?? {}) as Record<string, unknown>;
            const name =
              s(values[title?.name ?? ""] ?? values[title?.id ?? ""] ?? values.title) || "Sem título";
            const page = newPage(name);
            created.push(page.id);
            const base: DbRow = { id: page.id, page: page.id, cells: Object.fromEntries(db.columns.map((c) => [c.id, ""])) };
            const res = setCells(db, base, { ...values, [title?.id ?? ""]: name });
            db = { ...db, columns: res.columns, rows: [...db.rows, res.row] };
          }
          dbs[i] = db;
          touched.add(i);
          done.push(`${rows.length} ${rows.length === 1 ? "linha" : "linhas"}`);
          break;
        }
        case "db_update_rows": {
          const i = dbAt(op);
          if (i === null) {
            break;
          }
          let db = dbs[i] as Database;
          const rows = findRows(db, op.rows);
          const set = (op.set ?? {}) as Record<string, unknown>;
          const title = titleColumn(db);
          for (const row of rows) {
            const res = setCells(db, row, set);
            db = { ...db, columns: res.columns, rows: db.rows.map((r) => (r.id === row.id ? res.row : r)) };
            const newTitle = res.row.cells[title?.id ?? ""];
            const page = row.page ? all().find((n) => n.id === row.page) : undefined;
            if (page && newTitle && newTitle !== page.title) {
              remember(page);
              opts.rename(page, newTitle);
            }
          }
          dbs[i] = db;
          touched.add(i);
          if (rows.length === 0) {
            errors.push("nenhuma linha encontrada");
          } else {
            done.push(`${rows.length} ${rows.length === 1 ? "linha atualizada" : "linhas atualizadas"}`);
          }
          break;
        }
        case "db_delete_rows": {
          const i = dbAt(op);
          if (i === null) {
            break;
          }
          const db = dbs[i] as Database;
          const rows = findRows(db, op.rows);
          const ids = new Set(rows.map((r) => r.id));
          dbs[i] = { ...db, rows: db.rows.filter((r) => !ids.has(r.id)) };
          for (const r of rows) {
            const page = r.page ? all().find((n) => n.id === r.page) : undefined;
            if (page) {
              deleted.push(page);
              deleteNote(page.id);
            }
          }
          touched.add(i);
          done.push(`${rows.length} ${rows.length === 1 ? "linha apagada" : "linhas apagadas"}`);
          break;
        }
        case "db_add_view": {
          const i = dbAt(op);
          if (i === null) {
            break;
          }
          const db = dbs[i] as Database;
          const type = (VIEW_TYPES as string[]).includes(s(op.type)) ? (s(op.type) as ViewType) : "table";
          const view = { ...newView(db, type, op.name ? s(op.name) : undefined), ...viewPatch(db, { ...op, name: undefined }) };
          if (op.name) {
            view.name = s(op.name);
          }
          dbs[i] = { ...db, views: [...db.views, view], active: view.id };
          touched.add(i);
          done.push(`visualização "${view.name}"`);
          break;
        }
        case "db_update_view": {
          const i = dbAt(op);
          if (i === null) {
            break;
          }
          const db = dbs[i] as Database;
          const view = findView(db, op.view);
          if (!view) {
            errors.push(`visualização "${s(op.view)}" não encontrada`);
            break;
          }
          const type = (VIEW_TYPES as string[]).includes(s(op.type)) ? (s(op.type) as ViewType) : view.type;
          const patch = viewPatch(db, op);
          dbs[i] = {
            ...db,
            views: db.views.map((v) => (v.id === view.id ? { ...v, type, ...patch } : v)),
            active: view.id,
          };
          touched.add(i);
          done.push(`visualização "${patch.name ?? view.name}"`);
          break;
        }
        case "db_delete_view": {
          const i = dbAt(op);
          if (i === null) {
            break;
          }
          const db = dbs[i] as Database;
          const view = findView(db, op.view);
          if (!view || db.views.length <= 1) {
            errors.push("não dá para apagar essa visualização");
            break;
          }
          const views = db.views.filter((v) => v.id !== view.id);
          dbs[i] = { ...db, views, active: db.active === view.id ? (views[0]?.id ?? "") : db.active };
          touched.add(i);
          done.push(`visualização "${view.name}" removida`);
          break;
        }
        default:
          break;
      }
    } catch (e) {
      errors.push(e instanceof Error ? e.message : "erro");
    }
  }

  for (const what of ["icon", "cover"] as const) {
    const ids = changed[what];
    if (ids.size === 0) {
      continue;
    }
    const word = what === "icon" ? "ícone" : "capa";
    if (ids.size === 1 && ids.has(note.id)) {
      done.push(word);
    } else {
      done.push(`${word} de ${ids.size} ${ids.size === 1 ? "página" : "páginas"}`);
    }
  }
  // Write the databases back into the page
  if (touched.size > 0 || appended.length > 0) {
    const current = all().find((n) => n.id === note.id) ?? note;
    remember(current);
    const lines = current.content.split("\n");
    // bottom-up so earlier line numbers stay valid
    for (const i of [...touched].sort((a, b) => b - a)) {
      const block = blocks[i];
      const db = stripFormulas(dbs[i] as Database);
      if (!block) {
        continue;
      }
      let json: string;
      if (db.rowsRef) {
        const id = db.rowsRef.replace(ATT, "");
        if (!oldRows.has(id)) {
          const prev = await fileBlob(id);
          if (prev) {
            oldRows.set(id, prev);
          }
        }
        replaceFile(id, new Blob([JSON.stringify(db.rows)], { type: "application/json" }));
        json = JSON.stringify({ ...db, rows: [], rowCount: db.rows.length });
      } else {
        json = JSON.stringify(db);
      }
      lines.splice(block.start, block.end - block.start + 1, `\`\`\`${DATABASE_LANG}`, json, "```");
    }
    let text = lines.join("\n").trimEnd();
    appended.forEach((db, k) => {
      const heading = appendedTitles[k] ? `## ${appendedTitles[k]}\n\n` : "";
      text += `${text ? "\n\n" : ""}${heading}\`\`\`${DATABASE_LANG}\n${JSON.stringify(db)}\n\`\`\``;
    });
    content = `${text}\n`;
    saveNote({ ...current, content });
  }

  const undo = () => {
    for (const id of created) {
      deleteNote(id);
    }
    for (const n of deleted) {
      saveNote(n);
    }
    for (const n of snapshots.values()) {
      saveNote(n);
    }
    for (const [id, blob] of oldRows) {
      replaceFile(id, blob);
    }
  };

  return { done, errors, write, undo, content };
}
