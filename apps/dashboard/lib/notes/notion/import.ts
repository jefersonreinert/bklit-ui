import { BIG_ROWS_CHARS, databaseBlock, databaseFromCsv } from "../database";
import { addFile, currentFiles, currentNotes, newId, saveNote } from "../db";
import { type Logo, loadLogos, logoValue } from "../svgl";
import type { Note } from "../types";
import { parseCsv } from "./csv";
import { htmlToMarkdown } from "./html";
import {
  baseOf,
  dirOf,
  joinPath,
  mimeOf,
  readInputs,
  text,
  type Vfs,
} from "./vfs";

/**
 * Imports a Notion export (Markdown & CSV or HTML, as the .zip Notion
 * gives, or loose .md files). Folders become sub-pages, links between
 * pages and to images/files keep working, databases become tables with
 * their rows as sub-pages. Importing the same export again updates the
 * pages it created instead of duplicating them.
 */

export interface ImportProgress {
  done: number;
  total: number;
  label: string;
}

export interface ImportResult {
  created: number;
  updated: number;
  files: number;
  /** First top-level page, to open after the import. */
  rootId: string | null;
}

type Kind = "md" | "html" | "csv" | "media";

/** Choices on the import screen. */
export interface ImportOptions {
  /** Icon/cover for the pages created (att:, grad:, logo or emoji). */
  icon?: string;
  cover?: string;
  /** Different icon/cover for database rows (fall back to the above). */
  rowIcon?: string;
  rowCover?: string;
  /** Replace the icons/covers that came from Notion too. */
  override?: boolean;
  /** Page the import goes inside (null: top level). */
  parentId?: string | null;
}

interface Page {
  path: string;
  dir: string;
  kind: Kind;
  stem: string;
  key: string;
  noteId: string;
  existing?: Note;
  parent: Page | null;
  title: string;
  body: string;
  icon?: string;
  cover?: string;
  /** Position of the first link to this page inside its parent. */
  order: number;
  /** Linked database: the page it is shown in ("Page/Database/" folder). */
  via?: string;
}

const PAGE_EXT = /\.(md|markdown|html?|csv)$/i;
/** Loose files that become pages of their own when no page uses them. */
const MEDIA_EXT =
  /\.(png|jpe?g|gif|webp|avif|svg|heic|mp4|mov|webm|m4v|mp3|m4a|wav|ogg|aac|flac|pdf)$/i;
const EXT = /\.[^.]+$/;
const NOTION_ID = /^(.*?)\s+([0-9a-f]{32})$/i;
/** Pages exported from these notes end in the note's own id. */
const APP_ID = /^(.*?)\s+([a-z0-9]{9,16})$/;
const ALL_SUFFIX = /_all$/;
const LINKED = /^(.+?)\s+[0-9a-f]{32}_(.+)$/i;
const TITLE_LINE = /^#\s+(.+)$/;
const PROPERTY = /^([^:\n*#>|[-][^:\n]{0,59}):\s+(.*)$/;
const ASIDE = /<aside>\s*\n?([\s\S]*?)\n?\s*<\/aside>/g;
const LINK =
  /(!?)\[([^\]\n]*)\]\(((?:[^()\s]|\([^()\s]*\))+)(?:\s+"[^"]*")?\)/g;
const SCHEME = /^[a-z][a-z\d+.-]*:/i;
const NOTION_URL = /notion\.(?:so|site)\/.*?([0-9a-f]{32})/i;
const HASH = /[#?].*$/;
const LEADING_NEWLINES = /^\n+/;
const BLANK_RUNS = /\n{3,}/g;

/** Convex keeps documents under 1 MB: longer pages are split into parts. */
const MAX_CHARS = 350_000;

function nameParts(path: string) {
  const base = baseOf(path).replace(EXT, "").replace(ALL_SUFFIX, "");
  const m = NOTION_ID.exec(base);
  if (!m) {
    return { stem: base.trim(), notionId: undefined, via: undefined };
  }
  const stem = (m[1] ?? "").trim();
  // A database shown inside another page: "Page <id>_Database <id>"
  const linked = LINKED.exec(stem);
  return {
    stem: linked ? (linked[2] ?? "").trim() : stem,
    notionId: (m[2] ?? "").toLowerCase(),
    via: linked ? (linked[1] ?? "").trim() : undefined,
  };
}

function kindOf(path: string): Kind {
  if (MEDIA_EXT.test(path)) {
    return "media";
  }
  const ext = path.slice(path.lastIndexOf(".") + 1).toLowerCase();
  if (ext === "csv") {
    return "csv";
  }
  return ext.startsWith("htm") ? "html" : "md";
}

/**
 * Databases come as "X.csv" (the exported view: its visible properties)
 * and "X_all.csv" (every property), sometimes in different folders: keep
 * one per database, the complete one.
 */
function pagePaths(vfs: Vfs) {
  const paths = [...vfs.keys()].filter(
    (p) => PAGE_EXT.test(p) || MEDIA_EXT.test(p)
  );
  const isAll = (p: string) => ALL_SUFFIX.test(p.replace(EXT, ""));
  const fullIds = new Set(
    paths
      .filter((p) => kindOf(p) === "csv" && isAll(p))
      .map((p) => nameParts(p).notionId)
      .filter(Boolean)
  );
  const all = new Set(paths.filter(isAll));
  return paths.filter((p) => {
    if (p === "index.html") {
      return false; // HTML workspace exports: just a list of top pages
    }
    if (kindOf(p) !== "csv" || all.has(p)) {
      return true;
    }
    const id = nameParts(p).notionId;
    return !(all.has(p.replace(EXT, "_all.csv")) || (id && fullIds.has(id)));
  });
}

/** Header of each database's exported view CSV, by database id. */
function viewHeaders(vfs: Vfs) {
  const out = new Map<string, string[]>();
  for (const p of vfs.keys()) {
    if (kindOf(p) !== "csv" || ALL_SUFFIX.test(p.replace(EXT, ""))) {
      continue;
    }
    const id = nameParts(p).notionId;
    const head = parseCsv(text(vfs.get(p) ?? new Uint8Array()))[0];
    if (id && head) {
      out.set(id, head);
    }
  }
  return out;
}

function parentDir(dir: string) {
  const trimmed = dir.slice(0, -1);
  return trimmed.includes("/") ? dirOf(trimmed) : "";
}

/** Each page's sub-pages live in a folder named like it (with or without id). */
function linkParents(pages: Page[]) {
  const folders = new Map<string, Page>();
  for (const p of pages) {
    const id = p.key.startsWith("notion:") ? p.key.slice(7) : "";
    folders.set(`${p.dir}${p.stem}/`, p);
    folders.set(`${p.dir}${baseOf(p.path).replace(EXT, "")}/`, p);
    if (id) {
      folders.set(`${p.dir}${p.stem} ${id}/`, p);
      // newer exports shorten the id of folders: "Name 2dd2-14fd"
      folders.set(`${p.dir}${p.stem} ${id.slice(0, 4)}-${id.slice(-4)}/`, p);
    }
    if (p.via) {
      folders.set(`${p.dir}${p.via}/${p.stem}/`, p);
    }
  }
  for (const p of pages) {
    let d = p.dir;
    while (d) {
      const owner = folders.get(d);
      if (owner && owner !== p) {
        p.parent = owner;
        break;
      }
      d = parentDir(d);
    }
  }
}

function splitTitle(md: string, fallback: string) {
  const lines = md.split("\n");
  const first = lines.findIndex((l) => l.trim() !== "");
  const m = first >= 0 ? TITLE_LINE.exec((lines[first] ?? "").trim()) : null;
  if (!m) {
    return { title: fallback, body: md };
  }
  return {
    title: (m[1] ?? fallback).trim(),
    body: lines.slice(first + 1).join("\n"),
  };
}

/** <aside> callouts → "> 💡 …" (rendered as callouts). */
const asides = (md: string) =>
  md.replace(ASIDE, (_, inner: string) =>
    inner
      .trim()
      .split("\n")
      .map((l) => (l.trim() ? `> ${l.trim()}` : ">"))
      .join("\n")
  );

/** Database row pages start with "Property: value" lines. */
function boldProperties(body: string) {
  const lines = body.split("\n");
  let i = 0;
  while (i < lines.length && lines[i]?.trim() === "") {
    i++;
  }
  while (i < lines.length && PROPERTY.test(lines[i] ?? "")) {
    lines[i] = (lines[i] ?? "").replace(PROPERTY, "**$1:** $2");
    i++;
  }
  return lines.join("\n");
}

function readPage(page: Page, vfs: Vfs) {
  if (page.kind === "media") {
    return;
  }
  const raw = text(vfs.get(page.path) ?? new Uint8Array());
  if (page.kind === "html") {
    const h = htmlToMarkdown(raw);
    page.title = h.title;
    page.body = h.markdown;
    page.icon = h.icon;
    page.cover = h.cover;
    return;
  }
  if (page.kind === "md") {
    const { title, body } = splitTitle(raw, page.stem);
    page.title = title;
    page.body = asides(body);
    return;
  }
  page.title = page.stem;
  page.body = raw; // CSV: turned into a table once row pages are known
}

const FILE_CELL = /\.(png|jpe?g|gif|webp|avif|svg|heic|pdf|mp4|mov|webm)$/i;
const CELL_SPLIT = /\s*,\s*/;

/** Uploads the files a database's cells point to; path → att:<id>. */
async function cellFiles(ctx: Context, page: Page, rows: string[][]) {
  const out = new Map<string, string>();
  for (const r of rows.slice(1)) {
    for (const cell of r) {
      for (const part of cell.split(CELL_SPLIT)) {
        const v = part.trim();
        if (!FILE_CELL.test(v) || SCHEME.test(v) || out.has(v)) {
          continue;
        }
        const id = await upload(ctx, joinPath(page.dir, safeDecode(v)));
        if (id) {
          out.set(v, `att:${id}`);
        }
      }
    }
  }
  return out;
}

/**
 * Row title → page. Notion names rows freely, so several can share a
 * title ("GBPUSD" ×4): those go to the page whose properties match the row.
 */
function rowMatcher(page: Page, pages: Page[], header: string[]) {
  const byTitle = new Map<string, Page[]>();
  for (const p of pages.filter((q) => q.parent === page)) {
    const list = byTitle.get(p.title) ?? [];
    list.push(p);
    byTitle.set(p.title, list);
  }
  const used = new Set<Page>();
  return (row: string[]) => {
    const free = (byTitle.get(row[0] ?? "") ?? []).filter((p) => !used.has(p));
    if (free.length === 0) {
      return undefined;
    }
    const score = (p: Page) =>
      row.reduce((n, v, i) => {
        const value = v.trim();
        const name = header[i];
        const hit =
          p.body.includes(`${name}: ${value}`) ||
          p.body.includes(`**${name}:** ${value}`);
        return value && i > 0 && hit ? n + 1 : n;
      }, 0);
    const best = [...free].sort((a, b) => score(b) - score(a))[0];
    if (best) {
      used.add(best);
    }
    return best?.noteId;
  };
}

/** Above this many rows, rows that hold only their properties get no page. */
const BARE_ROWS_FROM = 500;

/**
 * Big databases (34,000 communes…) would become as many notes; a row page
 * that only repeats its properties adds nothing to the table, so those are
 * left out (rows with their own text keep their page).
 */
function dropBareRows(pages: Page[]) {
  const rowsOf = new Map<Page, Page[]>();
  for (const p of pages) {
    if (p.parent?.kind === "csv") {
      const list = rowsOf.get(p.parent) ?? [];
      list.push(p);
      rowsOf.set(p.parent, list);
    }
  }
  const parents = new Set(pages.map((p) => p.parent));
  const drop = new Set<Page>();
  for (const [, rows] of rowsOf) {
    if (rows.length < BARE_ROWS_FROM) {
      continue;
    }
    for (const r of rows) {
      const bare = r.body
        .split("\n")
        .every((l) => l.trim() === "" || PROPERTY.test(l));
      if (bare && !parents.has(r) && !r.existing) {
        drop.add(r);
      }
    }
  }
  return drop.size > 0 ? pages.filter((p) => !drop.has(p)) : pages;
}

/** Database: an interactive database of its rows, with views worked out. */
async function databaseTable(
  ctx: Context,
  page: Page,
  pages: Page[],
  headers: Map<string, string[]>
) {
  const rows = parseCsv(page.body);
  const files = await cellFiles(ctx, page, rows);
  const match = rowMatcher(page, pages, rows[0] ?? []);
  const id = page.key.startsWith("notion:") ? page.key.slice(7) : "";
  const db = databaseFromCsv(rows, {
    rowPage: (_title, row) => match(row),
    viewHeader: headers.get(id),
    file: (path) => files.get(path) ?? null,
  });
  const json = JSON.stringify(db.rows);
  if (json.length > BIG_ROWS_CHARS) {
    // too big for a note: the rows live in an attachment
    const meta = await addFile(
      new File([json], `${page.title}.rows.json`, { type: "application/json" })
    );
    ctx.uploaded.count++;
    return databaseBlock({
      ...db,
      rows: [],
      rowsRef: `att:${meta.id}`,
      rowCount: db.rows.length,
    });
  }
  return databaseBlock(db);
}

const WORDS = /[^\p{L}\p{N}]+/u;
const words = (s: string) =>
  s
    .toLowerCase()
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .split(WORDS)
    .filter(Boolean);

/** Parent brands whose products are named "<Parent> <Product>". */
const PARENT_BRANDS = new Set([
  "microsoft",
  "google",
  "apple",
  "amazon",
  "adobe",
  "aws",
]);
/** Words that are not part of the brand ("Brave Browser" → "Brave"). */
const GENERIC = new Set(["browser", "app", "inc", "formerly"]);

/** The ways a logo's name can appear in a page title. */
function logoNames(title: string): string[][] {
  const w = words(title);
  const out = [w];
  if (w.length > 1 && PARENT_BRANDS.has(w[0] ?? "")) {
    out.push(w.slice(1));
  }
  const core = w.filter((x) => !GENERIC.has(x));
  if (core.length > 0 && core.length < w.length) {
    out.push(core);
  }
  if (w.length > 1) {
    out.push([w.join("")]);
  }
  return out;
}

/** The brand logo whose name appears in a title ("Google Drive", "Groq"…). */
export function matchLogo(title: string, logos: Logo[]): Logo | null {
  const t = words(title);
  const compact = [t.join(""), ...t];
  const has = (w: string[]) =>
    t.some((_, i) => w.every((x, k) => t[i + k] === x)) ||
    (w.length === 1 && compact.includes(w[0] ?? ""));
  let best: Logo | null = null;
  let bestLen = 0;
  for (const l of logos) {
    for (const w of logoNames(l.title)) {
      const len = w.join("").length;
      // exact names beat aliases of the same length
      const score = len + (w.length === words(l.title).length ? 0.5 : 0);
      if (len < 2 || score <= bestLen) {
        continue;
      }
      if (has(w)) {
        best = l;
        bestLen = score;
      }
    }
  }
  return best;
}

const CATEGORY_EMOJI: Record<string, string> = {
  ia: "🤖",
  ai: "🤖",
  bots: "🤖",
  bot: "🤖",
  email: "✉️",
  "e-mail": "✉️",
  busca: "🔎",
  search: "🔎",
  infra: "🛠️",
  midia: "🎬",
  mídia: "🎬",
  media: "🎬",
  voz: "🎙️",
  voice: "🎙️",
  viagens: "✈️",
  viagem: "✈️",
  travel: "✈️",
  trading: "📈",
  finanças: "💰",
  financas: "💰",
  finance: "💰",
  trabalho: "💼",
  work: "💼",
  produtividade: "⚡",
  productivity: "⚡",
};
const PROPERTY_VALUE = /^\*\*[^*]+:\*\*\s*(.+)$|^[^:\n]{1,40}:\s*(.+)$/;

/** An emoji for the row's category property, when it is a known one. */
function categoryEmoji(body: string) {
  for (const line of body.split("\n").slice(0, 12)) {
    const m = PROPERTY_VALUE.exec(line.trim());
    const value = (m?.[1] ?? m?.[2] ?? "").trim().toLowerCase();
    const emoji = CATEGORY_EMOJI[value];
    if (emoji) {
      return emoji;
    }
  }
  return undefined;
}

/** Rows without an icon get their brand's logo, when there is one. */
async function autoLogos(pages: Page[]) {
  const rows = pages.filter((p) => p.parent?.kind === "csv" && !p.icon);
  if (rows.length === 0) {
    return;
  }
  const logos = await loadLogos().catch(() => [] as Logo[]);
  for (const p of rows) {
    const keep = p.existing?.icon;
    if (keep) {
      p.icon = keep;
      continue;
    }
    const logo = matchLogo(p.title, logos);
    p.icon = logo ? logoValue(logo) : categoryEmoji(p.body);
  }
}

/* ------------------------------ links/files ------------------------------ */

interface Context {
  vfs: Vfs;
  byPath: Map<string, Page>;
  byNotionId: Map<string, Page>;
  uploads: Map<string, Promise<string | null>>;
  uploaded: { count: number };
}

function safeDecode(s: string) {
  try {
    return decodeURIComponent(s);
  } catch {
    return s;
  }
}

/** Uploads a file of the export once; reuses one already in the notes. */
function upload(ctx: Context, path: string) {
  const cached = ctx.uploads.get(path);
  if (cached) {
    return cached;
  }
  const bytes = ctx.vfs.get(path);
  const name = baseOf(path);
  const job = (async () => {
    if (!bytes) {
      return null;
    }
    const same = currentFiles().find(
      (f) => f.name === name && f.size === bytes.byteLength
    );
    if (same) {
      return same.id;
    }
    const file = new File([bytes as BlobPart], name, { type: mimeOf(name) });
    const meta = await addFile(file);
    ctx.uploaded.count++;
    return meta.id;
  })();
  ctx.uploads.set(path, job);
  return job;
}

function findPage(ctx: Context, page: Page, target: string) {
  const notion = NOTION_URL.exec(target);
  if (notion) {
    return ctx.byNotionId.get((notion[1] ?? "").toLowerCase()) ?? null;
  }
  if (SCHEME.test(target)) {
    return null;
  }
  const path = joinPath(page.dir, safeDecode(target.replace(HASH, "")));
  return (
    ctx.byPath.get(path) ??
    ctx.byPath.get(path.replace(EXT, "_all.csv")) ??
    null
  );
}

async function rewriteLink(
  ctx: Context,
  page: Page,
  m: RegExpMatchArray
): Promise<string> {
  const [whole, bang, label = "", target = ""] = m;
  const linked = findPage(ctx, page, target);
  if (linked) {
    if (linked.parent === page) {
      linked.order = Math.min(linked.order, m.index ?? 0);
    }
    return `[${label || linked.title}](note:${linked.noteId})`;
  }
  if (SCHEME.test(target)) {
    return whole;
  }
  const path = joinPath(page.dir, safeDecode(target.replace(HASH, "")));
  if (!ctx.vfs.has(path)) {
    return label; // points outside the export
  }
  const id = await upload(ctx, path);
  if (!id) {
    return label;
  }
  const alt = bang ? label : label || baseOf(path);
  return `![${alt}](att:${id})`;
}

async function rewriteLinks(ctx: Context, page: Page, md: string) {
  const matches = [...md.matchAll(LINK)];
  const replaced = await Promise.all(
    matches.map((m) => rewriteLink(ctx, page, m))
  );
  let out = "";
  let last = 0;
  matches.forEach((m, i) => {
    out += md.slice(last, m.index) + replaced[i];
    last = (m.index ?? 0) + m[0].length;
  });
  return out + md.slice(last);
}

async function imageRef(ctx: Context, page: Page, src: string | undefined) {
  if (!src) {
    return undefined;
  }
  if (SCHEME.test(src)) {
    return undefined; // remote covers (Unsplash) are not copied
  }
  const id = await upload(ctx, joinPath(page.dir, safeDecode(src)));
  return id ? `att:${id}` : undefined;
}

/* --------------------------------- saving -------------------------------- */

function splitContent(s: string) {
  if (s.length <= MAX_CHARS) {
    return [s];
  }
  const parts: string[] = [];
  let rest = s;
  while (rest.length > MAX_CHARS) {
    let cut = rest.lastIndexOf("\n\n", MAX_CHARS);
    if (cut < MAX_CHARS / 2) {
      cut = rest.lastIndexOf("\n", MAX_CHARS);
    }
    if (cut <= 0) {
      cut = MAX_CHARS;
    }
    parts.push(rest.slice(0, cut));
    rest = rest.slice(cut).replace(LEADING_NEWLINES, "");
  }
  parts.push(rest);
  return parts;
}

function save(
  base: Partial<Note> & Pick<Note, "id" | "title" | "content">,
  existing: Note | undefined,
  createdAt: number
) {
  saveNote({
    folder: "",
    pinned: false,
    ...existing,
    ...base,
    createdAt: existing?.createdAt ?? createdAt,
    updatedAt: Date.now(),
  });
}

/** Saves a page; very long ones continue in "parte 2, 3…" sub-pages. */
/** The icon/cover a page gets, given the import screen's choices. */
function looks(page: Page, opts: ImportOptions) {
  const row = page.parent?.kind === "csv";
  const icon = (row ? opts.rowIcon : undefined) ?? opts.icon;
  const cover = (row ? opts.rowCover : undefined) ?? opts.cover;
  return {
    icon: opts.override ? (icon ?? page.icon) : (page.icon ?? icon),
    cover: opts.override ? (cover ?? page.cover) : (page.cover ?? cover),
  };
}

function savePage(
  page: Page,
  byOrigin: Map<string, Note>,
  createdAt: number,
  opts: ImportOptions
) {
  const { icon, cover } = looks(page, opts);
  const parts = splitContent(page.body);
  const ids = parts.map((_, i) =>
    i === 0
      ? page.noteId
      : (byOrigin.get(`${page.key}#${i + 1}`)?.id ?? newId())
  );
  parts.forEach((part, i) => {
    const next = ids[i + 1];
    const content = next
      ? `${part}\n\n---\n\n[Continua na parte ${i + 2} →](note:${next})`
      : part;
    const origin = i === 0 ? page.key : `${page.key}#${i + 1}`;
    save(
      {
        id: ids[i] as string,
        title: i === 0 ? page.title : `${page.title} — parte ${i + 1}`,
        content,
        parentId:
          i === 0
            ? (page.parent?.noteId ?? opts.parentId ?? null)
            : page.noteId,
        origin,
        ...(icon ? { icon } : {}),
        ...(cover ? { cover } : {}),
      },
      byOrigin.get(origin),
      createdAt + i
    );
  });
}

function buildPages(vfs: Vfs, byOrigin: Map<string, Note>) {
  const byId = new Map(currentNotes().map((n) => [n.id, n]));
  return pagePaths(vfs).map((path): Page => {
    const { stem, notionId, via } = nameParts(path);
    const key = notionId ? `notion:${notionId}` : `file:${path}`;
    const own = notionId ? undefined : APP_ID.exec(stem);
    const existing =
      byOrigin.get(key) ?? (own ? byId.get(own[2] ?? "") : undefined);
    return {
      path,
      dir: dirOf(path),
      kind: kindOf(path),
      stem: existing && own ? (own[1] ?? stem) : stem,
      key: existing?.origin ?? key,
      noteId: existing?.id ?? newId(),
      existing,
      parent: null,
      title: stem,
      body: "",
      order: Number.MAX_SAFE_INTEGER,
      ...(via ? { via } : {}),
    };
  });
}

/** Parents before children, siblings in the order the parent links them. */
function saveOrder(pages: Page[]) {
  const depth = (p: Page) => {
    let d = 0;
    for (let q = p.parent; q; q = q.parent) {
      d++;
    }
    return d;
  };
  return [...pages].sort(
    (a, b) =>
      depth(a) - depth(b) || a.order - b.order || a.title.localeCompare(b.title)
  );
}

/** A loose image/video/audio/PDF: a page that shows it. */
async function mediaPage(ctx: Context, p: Page) {
  const id = await upload(ctx, p.path);
  p.title = baseOf(p.path).replace(EXT, "");
  p.body = id ? `![${p.title}](att:${id})` : "";
}

export async function importNotion(
  files: File[],
  onProgress: (p: ImportProgress) => void,
  opts: ImportOptions = {}
): Promise<ImportResult> {
  onProgress({ done: 0, total: 1, label: "Lendo o arquivo…" });
  const vfs = await readInputs(files);
  const byOrigin = new Map(
    currentNotes()
      .filter((n) => n.origin)
      .map((n) => [n.origin as string, n])
  );
  let pages = buildPages(vfs, byOrigin);
  if (pages.length === 0) {
    throw new Error(
      "Nenhuma página encontrada. Envie o .zip exportado do Notion (Markdown e CSV ou HTML)."
    );
  }
  linkParents(pages);
  for (const p of pages) {
    readPage(p, vfs);
  }
  const headers = viewHeaders(vfs);
  pages = dropBareRows(pages);
  const ctx: Context = {
    vfs,
    // Files are embedded where linked, not linked as pages
    byPath: new Map(
      pages.filter((p) => p.kind !== "media").map((p) => [p.path, p])
    ),
    byNotionId: new Map(
      pages
        .filter((p) => p.key.startsWith("notion:"))
        .map((p) => [p.key.slice(7), p])
    ),
    uploads: new Map(),
    uploaded: { count: 0 },
  };
  let done = 0;
  for (const p of pages) {
    onProgress({ done, total: pages.length, label: p.title });
    if (p.kind === "media") {
      done++;
      continue; // after the pages: only files no page uses
    }
    if (p.kind === "csv") {
      p.body = await databaseTable(ctx, p, pages, headers);
    } else {
      const isRow = p.parent?.kind === "csv";
      p.body = await rewriteLinks(
        ctx,
        p,
        isRow ? boldProperties(p.body) : p.body
      );
    }
    p.body = p.body.replace(BLANK_RUNS, "\n\n").trim();
    p.icon =
      p.icon?.includes("/") || p.icon?.includes(".")
        ? await imageRef(ctx, p, p.icon)
        : p.icon;
    p.cover = await imageRef(ctx, p, p.cover);
    done++;
  }
  if (!opts.rowIcon) {
    await autoLogos(pages);
  }
  const used = new Set(ctx.uploads.keys());
  pages = pages.filter((p) => p.kind !== "media" || !used.has(p.path));
  for (const p of pages.filter((q) => q.kind === "media")) {
    await mediaPage(ctx, p);
  }
  const start = Date.now();
  for (const [i, p] of saveOrder(pages).entries()) {
    savePage(p, byOrigin, start + i * 10, opts);
  }
  onProgress({ done: pages.length, total: pages.length, label: "Pronto" });
  const roots = saveOrder(pages).filter((p) => !p.parent);
  return {
    created: pages.filter((p) => !p.existing).length,
    updated: pages.filter((p) => p.existing).length,
    files: ctx.uploaded.count,
    rootId: roots[0]?.noteId ?? null,
  };
}
