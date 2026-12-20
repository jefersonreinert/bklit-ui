import { Chalk } from "chalk";

/**
 * One palette for the whole TUI. Main text uses the terminal's own
 * foreground, so it reads on dark, beige and light themes; the accents
 * are mid-tone so they keep contrast on both.
 */
export const C = {
  fg: undefined as string | undefined, // terminal default
  text: undefined as string | undefined,
  muted: "#857f75",
  faint: "#7a746b",
  line: "#8a8378",
  accent: "#b5834a", // warm amber
  accentDim: "#9a7b55",
  up: "#3f9d6c",
  down: "#d0584f",
  warn: "#c79a3a",
  info: "#4f86c0",
};

const k = new Chalk({ level: 3 });

export const ink = {
  fg: k.visible,
  text: k.visible,
  muted: k.hex(C.muted),
  faint: k.hex(C.faint),
  accent: k.hex(C.accent),
  accentBold: k.hex(C.accent).bold,
  accentDim: k.hex(C.accentDim),
  up: k.hex(C.up),
  down: k.hex(C.down),
  warn: k.hex(C.warn),
  info: k.hex(C.info),
  bold: k.bold,
  dim: k.dim,
};

/** Green up, red down, muted flat. */
export const signed = (v: number, s: string) =>
  v > 0 ? ink.up(s) : v < 0 ? ink.down(s) : ink.muted(s);
