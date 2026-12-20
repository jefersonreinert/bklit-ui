// Preload for the dashboard: watches the theme (next-themes puts "dark" /
// "beige" / "light" on <html>) and reports its colours to the main process.
const { contextBridge, ipcRenderer } = require("electron");

const THEMES = ["dark", "beige", "light"];
let last = "";

/** Any CSS colour (oklch, hex, ...) -> #rrggbb, via a 1px canvas. */
function toHex(color) {
  const c = document.createElement("canvas");
  c.width = c.height = 1;
  const ctx = c.getContext("2d");
  ctx.fillStyle = "#000";
  ctx.fillStyle = color;
  ctx.fillRect(0, 0, 1, 1);
  const [r, g, b] = ctx.getImageData(0, 0, 1, 1).data;
  return `#${[r, g, b].map((v) => v.toString(16).padStart(2, "0")).join("")}`;
}

function report() {
  const root = document.documentElement;
  const css = getComputedStyle(root);
  const v = (name) => css.getPropertyValue(name).trim();
  const bg = v("--background");
  const fg = v("--foreground");
  if (!(bg && fg)) return; // not a dashboard page (e.g. offline screen)

  const theme = {
    name: THEMES.find((t) => root.classList.contains(t)) || "dark",
    bg,
    fg,
    muted: v("--muted-foreground") || fg,
    border: v("--border"),
    bgHex: toHex(bg),
    fgHex: toHex(fg),
  };
  const key = JSON.stringify(theme);
  if (key === last) return;
  last = key;
  ipcRenderer.send("theme", theme);
}

window.addEventListener("DOMContentLoaded", () => {
  report();
  new MutationObserver(report).observe(document.documentElement, {
    attributes: true,
    attributeFilter: ["class", "style"],
  });
});

// Notes bridge: the terminal (Claude Code, TUI, `notas`) reads and writes the
// notes through the app's local bridge; requests come only from the main
// process and run in the page with the Notes page's own functions.
let notesHandler = null;
contextBridge.exposeInMainWorld("casabrasaNotesBridge", {
  register(handler) {
    if (typeof handler !== "function" || notesHandler) return;
    notesHandler = handler;
    ipcRenderer.send("notes:ready");
  },
});
ipcRenderer.on("notes:req", async (_e, { id, op, args }) => {
  if (!notesHandler) {
    ipcRenderer.send("notes:res", { id, ok: false, error: "Painel ainda carregando" });
    return;
  }
  try {
    const result = await notesHandler(op, args || {});
    ipcRenderer.send("notes:res", { id, ok: true, result });
  } catch (err) {
    ipcRenderer.send("notes:res", { id, ok: false, error: String((err && err.message) || err) });
  }
});