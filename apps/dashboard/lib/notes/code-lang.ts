/**
 * Languages of code blocks, as Notion names them ("Plain Text", "C#",
 * "Java/C/C++/C#", "VB.Net"…) or as Markdown fences write them ("js",
 * "py"…), mapped to Shiki grammar ids and a readable label.
 */

/** Notion's names (lower case) → Shiki id. */
const ALIASES: Record<string, string> = {
  "plain text": "text",
  plaintext: "text",
  plain: "text",
  text: "text",
  txt: "text",
  "ascii art": "text",
  "notion formula": "text",
  basic: "text",
  bnf: "text",
  ebnf: "text",
  "c#": "csharp",
  cs: "csharp",
  "c++": "cpp",
  "f#": "fsharp",
  "java/c/c++/c#": "java",
  "vb.net": "vb",
  "visual basic": "vb",
  "objective-c": "objective-c",
  "llvm ir": "llvm",
  webassembly: "wasm",
  markup: "html",
  docker: "docker",
  dockerfile: "docker",
  shell: "shellscript",
  sh: "shellscript",
  zsh: "shellscript",
  console: "shellscript",
  flow: "javascript",
  arduino: "cpp",
  assembly: "asm",
  mathematica: "wolfram",
  protobuf: "proto",
  "power shell": "powershell",
  js: "javascript",
  ts: "typescript",
  py: "python",
  rb: "ruby",
  yml: "yaml",
  md: "markdown",
  golang: "go",
  c: "c",
};

/** How Notion writes them in its language menu. */
const LABELS: Record<string, string> = {
  text: "Plain Text",
  javascript: "JavaScript",
  typescript: "TypeScript",
  jsx: "JSX",
  tsx: "TSX",
  json: "JSON",
  html: "HTML",
  css: "CSS",
  scss: "SCSS",
  sql: "SQL",
  yaml: "YAML",
  toml: "TOML",
  xml: "XML",
  php: "PHP",
  csharp: "C#",
  cpp: "C++",
  fsharp: "F#",
  vb: "VB.Net",
  shellscript: "Shell",
  powershell: "PowerShell",
  graphql: "GraphQL",
  ocaml: "OCaml",
  latex: "LaTeX",
  matlab: "MATLAB",
  glsl: "GLSL",
  hcl: "HCL",
  llvm: "LLVM IR",
  wasm: "WebAssembly",
  asm: "Assembly",
  "objective-c": "Objective-C",
  proto: "Protobuf",
  wolfram: "Mathematica",
  mermaid: "Mermaid",
};

const CLEAN = /[^a-z0-9#+./ -]/g;
const FIRST_WORD = /\s.*$/;

export interface CodeLanguage {
  /** Shiki grammar id ("text" when unknown). */
  id: string;
  /** What the block header shows. */
  label: string;
}

const capitalize = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/**
 * The language of a fence info string or a Notion language name.
 * `known` tells whether Shiki has a grammar for an id (aliases included).
 */
export function codeLanguage(
  raw: string,
  known: (id: string) => boolean = () => true
): CodeLanguage {
  const name = raw.trim().toLowerCase().replace(CLEAN, "");
  if (!name) {
    return { id: "text", label: "Plain Text" };
  }
  const id = ALIASES[name] ?? ALIASES[name.replace(FIRST_WORD, "")] ?? name;
  const usable = id === "text" || known(id) ? id : "text";
  return {
    id: usable,
    label:
      LABELS[id] ??
      (usable === "text" ? capitalize(raw.trim()) : capitalize(id)),
  };
}

export const isMermaid = (raw: string) =>
  raw.trim().toLowerCase() === "mermaid";
