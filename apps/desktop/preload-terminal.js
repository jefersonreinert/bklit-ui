// Preload for terminal tabs (local page only). Exposes just what the
// terminal needs: send keys, receive output, resize, clipboard, links.
const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("termApi", {
  init: () => ipcRenderer.invoke("term:init"),
  start: (cols, rows) => ipcRenderer.send("term:start", { cols, rows }),
  input: (data) => ipcRenderer.send("term:input", data),
  resize: (cols, rows) => ipcRenderer.send("term:resize", { cols, rows }),
  setTitle: (title) => ipcRenderer.send("term:title", title),
  copy: (text) => ipcRenderer.send("term:copy", text),
  paste: () => ipcRenderer.invoke("term:paste"),
  openLink: (url) => ipcRenderer.send("term:link", url),
  onData: (cb) => ipcRenderer.on("term:data", (_e, d) => cb(d)),
  onExit: (cb) => ipcRenderer.on("term:exit", (_e, code) => cb(code)),
  onRestart: (cb) => ipcRenderer.on("term:restart", () => cb()),
  onTheme: (cb) => ipcRenderer.on("theme", (_e, t) => cb(t)),
});
