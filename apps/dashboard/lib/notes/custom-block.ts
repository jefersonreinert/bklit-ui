/**
 * Custom blocks (like Notion's): a small HTML/JS app that Claude writes,
 * stored in the note as
 *
 *   ```custom
 *   {"id":"cb_…","title":"…","access":["notes"],"state":{…}}
 *   <!doctype html>…
 *   ```
 *
 * It runs in a sandboxed iframe (own origin, no network, no app cookies)
 * and reaches the notes only through `window.casa`, after the person
 * approves the access it declares.
 */

export const CUSTOM_LANG = "custom";

export type BlockAccess = "notes" | "databases";
export const ACCESS_LABEL: Record<BlockAccess, string> = {
  notes: "ler suas notas (títulos e texto)",
  databases: "ler as bases de dados das notas",
};
const ACCESS_KEYS = Object.keys(ACCESS_LABEL) as BlockAccess[];

export interface CustomBlock {
  id: string;
  title: string;
  access: BlockAccess[];
  /** What was asked of Claude (shown when editing). */
  prompt?: string;
  /** Saved by the block through casa.state.set(). */
  state?: unknown;
  code: string;
}

/** State saved by a block is capped so notes stay small. */
export const MAX_STATE_CHARS = 50_000;

const FENCE = "```";
const ESCAPED = "​```";

export const newBlockId = () => `cb_${Math.random().toString(36).slice(2, 10)}`;

const isAccess = (v: unknown): v is BlockAccess =>
  ACCESS_KEYS.includes(v as BlockAccess);

/** Parses the fence body (header JSON line, then the code). */
export function parseCustomBlock(source: string): CustomBlock | null {
  const nl = source.indexOf("\n");
  const head = nl < 0 ? source : source.slice(0, nl);
  const body = nl < 0 ? "" : source.slice(nl + 1);
  try {
    const raw = JSON.parse(head) as Partial<CustomBlock>;
    if (typeof raw !== "object" || raw === null) {
      return null;
    }
    return {
      id: typeof raw.id === "string" && raw.id ? raw.id : "cb_legacy",
      title: typeof raw.title === "string" ? raw.title : "Bloco",
      access: Array.isArray(raw.access) ? raw.access.filter(isAccess) : [],
      ...(typeof raw.prompt === "string" ? { prompt: raw.prompt } : {}),
      ...(raw.state === undefined ? {} : { state: raw.state }),
      code: body
        .split("\n")
        .map((l) =>
          l.trimStart().startsWith(ESCAPED) ? l.replace(ESCAPED, FENCE) : l
        )
        .join("\n"),
    };
  } catch {
    return null;
  }
}

/** The whole fenced block, ready to go into a note. */
export function customBlockText(block: CustomBlock) {
  const { code, ...head } = block;
  // A line starting with ``` would end the fence early
  const safe = code
    .split("\n")
    .map((l) =>
      l.trimStart().startsWith(FENCE) ? l.replace(FENCE, ESCAPED) : l
    )
    .join("\n");
  return `${FENCE}${CUSTOM_LANG}\n${JSON.stringify(head)}\n${safe.trimEnd()}\n${FENCE}`;
}

/** Short stable hash, to remember approvals per version of the code. */
export function codeHash(text: string) {
  let h = 5381;
  for (let i = 0; i < text.length; i++) {
    h = (h * 33 + text.charCodeAt(i)) % 2_147_483_647;
  }
  return h.toString(36);
}

const TITLE_LINE = /^\s*TITLE:\s*(.+)$/im;
const ACCESS_SPLIT = /[,\s]+/;
const ACCESS_LINE = /^\s*ACCESS:\s*(.*)$/im;
const HTML_FENCE = /```(?:html)?\s*\n([\s\S]*?)(?:\n```|$)/i;
const HTML_START = /<!doctype html|<html|<div|<style|<script|<main|<body/i;

/**
 * Reads Claude's answer: TITLE / ACCESS lines, then the HTML (inside a
 * ```html fence or bare).
 */
export function parseGenerated(text: string): {
  title: string;
  access: BlockAccess[];
  code: string;
} {
  const title = TITLE_LINE.exec(text)?.[1]?.trim() ?? "";
  const access = (ACCESS_LINE.exec(text)?.[1] ?? "")
    .split(ACCESS_SPLIT)
    .map((a) => a.trim().toLowerCase())
    .filter(isAccess);
  let code = HTML_FENCE.exec(text)?.[1];
  if (!code) {
    const at = text.search(HTML_START);
    code = at >= 0 ? text.slice(at) : "";
  }
  return {
    title: title.slice(0, 80),
    access: [...new Set(access)],
    code: code.trim(),
  };
}

export interface BlockTheme {
  vars: Record<string, string>;
  dark: boolean;
  font: string;
}

/**
 * Where scripts and styles may come from. No connect-src: a block can't
 * send data anywhere; it only talks to the page through postMessage.
 */
const CSP = [
  "default-src 'none'",
  "script-src 'unsafe-inline' 'unsafe-eval' https://cdn.jsdelivr.net https://unpkg.com https://cdnjs.cloudflare.com https://esm.sh",
  "style-src 'unsafe-inline' https://fonts.googleapis.com https://cdn.jsdelivr.net https://unpkg.com https://cdnjs.cloudflare.com",
  "font-src https://fonts.gstatic.com https://cdn.jsdelivr.net data:",
  "img-src data: blob:",
  "media-src data: blob:",
  "connect-src 'none'",
  "frame-src 'none'",
  "form-action 'none'",
].join("; ");

/** Runs inside the iframe: window.casa, auto height, theme updates. */
const BRIDGE = `(() => {
  let seq = 0;
  const waiting = new Map();
  const themeListeners = [];
  const dataListeners = [];
  const call = (method, args) => new Promise((resolve, reject) => {
    const id = ++seq;
    waiting.set(id, { resolve, reject });
    parent.postMessage({ casa: 1, id, method, args }, "*");
  });
  const applyTheme = (t) => {
    const root = document.documentElement;
    for (const [k, v] of Object.entries(t.vars)) root.style.setProperty("--" + k, v);
    root.classList.toggle("dark", t.dark);
    root.style.colorScheme = t.dark ? "dark" : "light";
  };
  window.casa = {
    theme: __THEME__,
    onTheme: (fn) => themeListeners.push(fn),
    notes: {
      list: () => call("notes.list"),
      get: (idOrTitle) => call("notes.get", [idOrTitle]),
    },
    databases: {
      list: () => call("databases.list"),
      get: (id) => call("databases.get", [id]),
    },
    state: {
      get: () => call("state.get"),
      set: (value) => call("state.set", [value]),
    },
    openNote: (idOrTitle) => call("notes.open", [idOrTitle]),
    view: {
      get: () => call("view.get"),
      update: (rowId, cells) => call("view.update", [rowId, cells]),
      open: (rowId) => call("view.open", [rowId]),
      onChange: (fn) => dataListeners.push(fn),
    },
  };
  applyTheme(window.casa.theme);
  addEventListener("message", (e) => {
    if (e.source !== parent || !e.data || e.data.casa !== 1) return;
    const d = e.data;
    if (d.event === "data") {
      for (const fn of dataListeners) { try { fn(); } catch {} }
      return;
    }
    if (d.theme) {
      window.casa.theme = d.theme;
      applyTheme(d.theme);
      for (const fn of themeListeners) { try { fn(d.theme); } catch {} }
      return;
    }
    const w = waiting.get(d.id);
    if (!w) return;
    waiting.delete(d.id);
    if (d.error) w.reject(new Error(d.error)); else w.resolve(d.result);
  });
  const report = () => parent.postMessage({ casa: 1, height: Math.ceil(document.documentElement.scrollHeight) }, "*");
  addEventListener("load", report);
  addEventListener("error", (e) => parent.postMessage({ casa: 1, failure: String(e.message || e) }, "*"));
  new ResizeObserver(report).observe(document.documentElement);
})();`;

const BASE_STYLE =
  "html,body{margin:0;padding:0;background:transparent;color:var(--foreground);font-family:__FONT__;font-size:14px;line-height:1.5}*{box-sizing:border-box}button,input,select,textarea{font:inherit;color:inherit}";

const escapeScript = (s: string) => s.replaceAll("</", "<\\/");

/** The iframe document: CSP + base style + bridge first, then the block. */
export function buildSrcdoc(code: string, theme: BlockTheme) {
  const head = [
    '<meta charset="utf-8">',
    `<meta http-equiv="Content-Security-Policy" content="${CSP}">`,
    '<meta name="viewport" content="width=device-width,initial-scale=1">',
    `<style>${BASE_STYLE.replace("__FONT__", () => theme.font)}</style>`,
    `<script>${escapeScript(BRIDGE.replace("__THEME__", () => JSON.stringify(theme)))}</script>`,
  ].join("");
  return `<!doctype html><html><head>${head}</head><body>${code}</body></html>`;
}
