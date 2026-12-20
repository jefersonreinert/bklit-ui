// Preload for the app's own pages (title bar, splash, popup overlay)
const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("desktop", {
  getTheme: () => ipcRenderer.invoke("get-theme"),
  onTheme: (cb) => ipcRenderer.on("theme", (_e, t) => cb(t)),
  onPath: (cb) => ipcRenderer.on("path", (_e, p) => cb(p)),
  setIconFrames: (frames) => ipcRenderer.send("icon-frames", frames),
  // title bar buttons -> popup overlay
  openPopup: (kind) => ipcRenderer.send("popup:open", kind),
  closePopup: () => ipcRenderer.send("popup:close"),
  onPopup: (cb) => ipcRenderer.on("popup:show", (_e, m) => cb(m)),
  onPopupState: (cb) => ipcRenderer.on("popup:state", (_e, s) => cb(s)),
  onPopupClosed: (cb) => ipcRenderer.on("popup:closed", () => cb()),
  action: (a) => ipcRenderer.send("popup:action", a),
  // tabs in the title bar
  onTabs: (cb) => ipcRenderer.on("tabs", (_e, list) => cb(list)),
  tabsReady: () => ipcRenderer.send("tabs:ready"),
  activateTab: (id) => ipcRenderer.send("tabs:activate", id),
  closeTab: (id) => ipcRenderer.send("tabs:close", id),
  newTab: () => ipcRenderer.send("tabs:new"),
  tabMenu: (id) => ipcRenderer.send("tabs:menu", id),
  togglePin: (id) => ipcRenderer.send("tabs:pin", id),
  moveTab: (id, to) => ipcRenderer.send("tabs:move", { id, to }),
  newTerminal: () => ipcRenderer.send("term:new"),
  terminalMenu: () => ipcRenderer.send("term:menu"),
  openTui: () => ipcRenderer.send("term:tui"),
});
