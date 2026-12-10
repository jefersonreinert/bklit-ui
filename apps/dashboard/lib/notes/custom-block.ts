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
  /** "tsx": a React component (default export); otherwise HTML. */
  lang?: BlockLang;
  code: string;
}

export type BlockLang = "html" | "tsx";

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
      ...(raw.lang === "tsx" ? { lang: "tsx" as const } : {}),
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
const CODE_FENCE = /```([a-z]*)\s*\n([\s\S]*?)(?:\n```|$)/i;
const REACT_CODE =
  /export\s+default|from\s+["'](?:react|motion\/react|casa)["']/;
const REACT_FENCES = new Set(["tsx", "jsx", "react", "typescript", "ts", "js"]);
const HTML_START = /<!doctype html|<html|<div|<style|<script|<main|<body/i;

/**
 * Reads Claude's answer: TITLE / ACCESS lines, then the HTML (inside a
 * ```html fence or bare).
 */
export function parseGenerated(text: string): {
  title: string;
  access: BlockAccess[];
  lang?: BlockLang;
  code: string;
} {
  const title = TITLE_LINE.exec(text)?.[1]?.trim() ?? "";
  const access = (ACCESS_LINE.exec(text)?.[1] ?? "")
    .split(ACCESS_SPLIT)
    .map((a) => a.trim().toLowerCase())
    .filter(isAccess);
  const fence = CODE_FENCE.exec(text);
  let code = fence?.[2];
  const lang: BlockLang =
    REACT_FENCES.has((fence?.[1] ?? "").toLowerCase()) ||
    REACT_CODE.test(code ?? "")
      ? "tsx"
      : "html";
  if (!code) {
    const at = text.search(HTML_START);
    code = at >= 0 ? text.slice(at) : "";
  }
  return {
    title: title.slice(0, 80),
    access: [...new Set(access)],
    ...(lang === "tsx" ? { lang } : {}),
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
  "script-src 'unsafe-inline' 'unsafe-eval' blob: https://cdn.jsdelivr.net https://unpkg.com https://cdnjs.cloudflare.com https://esm.sh",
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

/** Versions served to React blocks (same as the app). */
const REACT = "19.2.0";
const MOTION = "12.27.0";
const SUCRASE = "3.35.0";
const ESM = "https://esm.sh";

const IMPORT_MAP = {
  imports: {
    react: `${ESM}/react@${REACT}`,
    "react/jsx-runtime": `${ESM}/react@${REACT}/jsx-runtime`,
    "react-dom": `${ESM}/react-dom@${REACT}?external=react`,
    "react-dom/client": `${ESM}/react-dom@${REACT}/client?external=react`,
    "motion/react": `${ESM}/motion@${MOTION}/react?external=react,react-dom`,
    motion: `${ESM}/motion@${MOTION}?external=react,react-dom`,
    "framer-motion": `${ESM}/framer-motion@${MOTION}?external=react,react-dom`,
  },
};

/** Tailwind classes use the app's theme colours. */
const TAILWIND_THEME = `@theme inline {${[
  "background",
  "foreground",
  "card",
  "card-foreground",
  "popover",
  "muted",
  "muted-foreground",
  "border",
  "input",
  "primary",
  "primary-foreground",
  "secondary",
  "accent",
  "accent-foreground",
  "destructive",
  "chart-1",
  "chart-2",
  "chart-3",
  "chart-4",
  "chart-5",
]
  .map((v) => `--color-${v}: var(--${v});`)
  .join("")}}`;

/**
 * Runs a React block: TSX → JS with Sucrase, bare imports go through the
 * import map or esm.sh, local ones ("@/…", "./…") are refused, and the
 * default export is rendered inside an error boundary.
 */
/** import … from "casa": the bridge plus React hooks around it. */
const CASA_MODULE = `import { useCallback, useEffect, useState } from "react";
export const casa = window.casa;
export function useBlockState(initial) {
  const [value, setValue] = useState(initial);
  const [ready, setReady] = useState(false);
  useEffect(() => {
    casa.state.get().then((v) => { if (v !== null && v !== undefined) setValue(v); setReady(true); }, () => setReady(true));
  }, []);
  const set = useCallback((next) => setValue((prev) => {
    const v = typeof next === "function" ? next(prev) : next;
    casa.state.set(v).catch((e) => console.error(e));
    return v;
  }), []);
  return [value, set, ready];
}
export function useCasa(load, deps = []) {
  const [s, setS] = useState({ loading: true, data: undefined, error: undefined });
  useEffect(() => {
    let alive = true;
    setS((p) => ({ ...p, loading: true }));
    Promise.resolve().then(() => load(casa)).then(
      (data) => alive && setS({ loading: false, data, error: undefined }),
      (error) => alive && setS({ loading: false, data: undefined, error })
    );
    return () => { alive = false; };
  }, deps);
  return s;
}
export function useTheme() {
  const [theme, setTheme] = useState(casa.theme);
  useEffect(() => { casa.onTheme((t) => setTheme(t)); }, []);
  return theme;
}
export function useView() {
  const [s, setS] = useState({ data: null, error: null });
  useEffect(() => {
    let alive = true;
    const load = () => casa.view.get().then((data) => alive && setS({ data, error: null }), (error) => alive && setS((p) => ({ ...p, error })));
    load();
    casa.view.onChange(load);
    return () => { alive = false; };
  }, []);
  return { ...s, update: casa.view.update, open: casa.view.open };
}`;

const REACT_RUNNER = `import { transform } from "${ESM}/sucrase@${SUCRASE}";
import React from "react";
import { createRoot } from "react-dom/client";
const mount = document.getElementById("root");
const fail = (msg) => {
  parent.postMessage({ casa: 1, failure: msg }, "*");
  const pre = document.createElement("pre");
  pre.style.cssText = "color:var(--destructive);white-space:pre-wrap;font-size:12px;margin:12px";
  pre.textContent = msg;
  mount.replaceChildren(pre);
};
const known = new Set(Object.keys(JSON.parse(document.querySelector('script[type="importmap"]').textContent).imports));
const casaUrl = URL.createObjectURL(new Blob([${JSON.stringify(CASA_MODULE)}], { type: "text/javascript" }));
const resolve = (spec) => {
  if (spec === "casa") return casaUrl;
  if (known.has(spec) || /^https?:/.test(spec)) return spec;
  if (/^[.@]\\//.test(spec) || spec.startsWith("/")) throw new Error("Importação local não disponível no bloco: " + spec);
  return "${ESM}/" + spec + "?external=react,react-dom";
};
class Boundary extends React.Component {
  constructor(p) { super(p); this.state = { error: null }; }
  static getDerivedStateFromError(error) { return { error }; }
  componentDidCatch(error) { parent.postMessage({ casa: 1, failure: String(error && error.message || error) }, "*"); }
  render() {
    return this.state.error
      ? React.createElement("pre", { style: { color: "var(--destructive)", whiteSpace: "pre-wrap", fontSize: 12, margin: 12 } }, String(this.state.error.message || this.state.error))
      : this.props.children;
  }
}
try {
  const src = JSON.parse(document.getElementById("casa-src").textContent);
  const out = transform(src, { transforms: ["typescript", "jsx"], jsxRuntime: "automatic", production: true }).code
    .replace(/(from\\s*|import\\s*\\(\\s*|import\\s+)(["'])([^"']+)\\2/g, (_, pre, q, spec) => pre + q + resolve(spec) + q);
  const mod = await import(URL.createObjectURL(new Blob([out], { type: "text/javascript" })));
  const Component = mod.default ?? Object.values(mod).find((v) => typeof v === "function");
  if (!Component) throw new Error("O código precisa de um export default com o componente.");
  createRoot(mount).render(React.createElement(Boundary, null, React.createElement(Component)));
} catch (e) {
  fail(String(e && e.message || e));
}`;

const escapeJson = (v: unknown) => JSON.stringify(v).replaceAll("<", "\\u003c");

/** The iframe document: CSP + base style + bridge first, then the block. */
export function buildSrcdoc(
  code: string,
  theme: BlockTheme,
  lang: BlockLang = "html"
) {
  const head = [
    '<meta charset="utf-8">',
    `<meta http-equiv="Content-Security-Policy" content="${CSP}">`,
    '<meta name="viewport" content="width=device-width,initial-scale=1">',
    `<style>${BASE_STYLE.replace("__FONT__", () => theme.font)}</style>`,
    `<script>${escapeScript(BRIDGE.replace("__THEME__", () => JSON.stringify(theme)))}</script>`,
  ];
  if (lang !== "tsx") {
    return `<!doctype html><html><head>${head.join("")}</head><body>${code}</body></html>`;
  }
  head.push(
    `<script type="importmap">${escapeJson(IMPORT_MAP)}</script>`,
    '<script src="https://cdn.jsdelivr.net/npm/@tailwindcss/browser@4"></script>',
    `<style type="text/tailwindcss">${TAILWIND_THEME}</style>`
  );
  const body = [
    '<div id="root"></div>',
    `<script type="application/json" id="casa-src">${escapeJson(code)}</script>`,
    `<script type="module">${escapeScript(REACT_RUNNER)}</script>`,
  ].join("");
  return `<!doctype html><html><head>${head.join("")}</head><body>${body}</body></html>`;
}
