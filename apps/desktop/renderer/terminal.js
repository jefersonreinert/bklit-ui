// A terminal tab: xterm.js on screen, the shell runs in the main process.
/* global Terminal, FitAddon, WebLinksAddon */

const FONT_KEY = "cb:terminal-font";

// ANSI colours tuned for dark and for light (beige / light) backgrounds
const DARK = {
  black: "#1c1c1c", red: "#f2777a", green: "#8fd694", yellow: "#f6c177", blue: "#7aa2f7",
  magenta: "#c49ae8", cyan: "#7fd3d1", white: "#d6d6d6",
  brightBlack: "#6b6b6b", brightRed: "#ff9a9c", brightGreen: "#aef0b3", brightYellow: "#ffd99a",
  brightBlue: "#a3bffa", brightMagenta: "#ddb8ff", brightCyan: "#a8ece9", brightWhite: "#ffffff",
};
const LIGHT = {
  black: "#2b2b2b", red: "#c4352b", green: "#2f7d3a", yellow: "#9a6a00", blue: "#2f5fb3",
  magenta: "#8a3fa8", cyan: "#16808a", white: "#7a7a7a",
  brightBlack: "#5c5c5c", brightRed: "#d9473c", brightGreen: "#3a9147", brightYellow: "#b07c00",
  brightBlue: "#3b6fcc", brightMagenta: "#9d4fbd", brightCyan: "#1d939e", brightWhite: "#141413",
};

function luminance(hex) {
  const [r, g, b] = [1, 3, 5].map((i) => Number.parseInt(hex.slice(i, i + 2), 16) / 255);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function xtermTheme(t) {
  const bg = t?.bgHex || "#060606";
  const fg = t?.fgHex || "#fafafa";
  const dark = luminance(bg) < 0.45;
  document.documentElement.style.setProperty("--bg", bg);
  document.documentElement.style.setProperty("--fg", fg);
  return {
    ...(dark ? DARK : LIGHT),
    background: bg,
    foreground: fg,
    cursor: fg,
    cursorAccent: bg,
    selectionBackground: dark ? "rgba(255,255,255,0.22)" : "rgba(0,0,0,0.16)",
  };
}

let fontSize = Number(localStorage.getItem(FONT_KEY)) || 13;

const term = new Terminal({
  fontFamily: '"Cascadia Mono", "Cascadia Code", Consolas, "Courier New", monospace',
  fontSize,
  lineHeight: 1.2,
  cursorBlink: true,
  cursorStyle: "bar",
  scrollback: 10000,
  allowProposedApi: false,
  macOptionIsMeta: true,
  windowsPty: { backend: "conpty" },
});
const fit = new FitAddon.FitAddon();
term.loadAddon(fit);
term.loadAddon(new WebLinksAddon.WebLinksAddon((_e, url) => window.termApi.openLink(url)));
term.open(document.getElementById("term"));

function refit() {
  try {
    fit.fit();
  } catch {
    // hidden (another tab is active): fits when shown again
  }
}

function setFont(size) {
  fontSize = Math.min(28, Math.max(9, size));
  localStorage.setItem(FONT_KEY, String(fontSize));
  term.options.fontSize = fontSize;
  refit();
}

// Ctrl+C copies when text is selected (otherwise it interrupts, as usual);
// Ctrl+V / Ctrl+Shift+V paste; Ctrl +/-/0 change the font size
term.attachCustomKeyEventHandler((e) => {
  if (e.type !== "keydown" || !(e.ctrlKey || e.metaKey)) return true;
  const k = e.key.toLowerCase();
  if (k === "c" && (term.hasSelection() || e.shiftKey)) {
    if (term.hasSelection()) {
      window.termApi.copy(term.getSelection());
      term.clearSelection();
    }
    return false;
  }
  if (k === "v") {
    window.termApi.paste().then((text) => text && term.paste(text));
    return false;
  }
  if (k === "=" || k === "+") {
    setFont(fontSize + 1);
    return false;
  }
  if (k === "-") {
    setFont(fontSize - 1);
    return false;
  }
  if (k === "0") {
    setFont(13);
    return false;
  }
  return true;
});

// right click: copy the selection, or paste (like Windows Terminal)
document.addEventListener("contextmenu", (e) => {
  e.preventDefault();
  if (term.hasSelection()) {
    window.termApi.copy(term.getSelection());
    term.clearSelection();
  } else {
    window.termApi.paste().then((text) => text && term.paste(text));
  }
});

term.onData((d) => {
  if (ended) {
    if (d === "\r") restart();
    return;
  }
  window.termApi.input(d);
});
term.onResize(({ cols, rows }) => window.termApi.resize(cols, rows));
term.onTitleChange((t) => window.termApi.setTitle(t));

let ended = false;
window.termApi.onData((d) => term.write(d));
window.termApi.onExit((code) => {
  ended = true;
  term.write(
    `\r\n\x1b[2m[processo encerrado${code ? ` com código ${code}` : ""} · Enter para reabrir]\x1b[0m\r\n`,
  );
});

function restart() {
  ended = false;
  term.reset();
  refit();
  window.termApi.start(term.cols, term.rows);
}
window.termApi.onRestart(restart);

window.termApi.onTheme((t) => {
  term.options.theme = xtermTheme(t);
});

new ResizeObserver(() => refit()).observe(document.getElementById("term"));
window.addEventListener("focus", () => term.focus());

window.termApi.init().then((info) => {
  term.options.theme = xtermTheme(info?.theme);
  refit();
  term.focus();
  window.termApi.start(term.cols, term.rows);
});
