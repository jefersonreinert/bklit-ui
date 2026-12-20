const {
  app,
  BrowserWindow,
  clipboard,
  WebContentsView,
  ipcMain,
  Menu,
  nativeImage,
  shell,
} = require("electron");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { startNotesBridge, notesBridgeEnv, stopNotesBridge } = require("./notes-bridge");

// Terminal tabs (desktop only): a real shell through a pseudo-terminal.
// Loaded lazily so the app still opens if the module is missing.
let pty = null;
try {
  pty = require("@lydell/node-pty");
} catch {
  pty = null;
}

// URL priority: DASHBOARD_URL env var > config.json
const config = require(path.join(__dirname, "config.json"));
const APP_URL = process.env.DASHBOARD_URL || config.url;
const APP_ORIGIN = new URL(APP_URL).origin;

const TITLEBAR_HEIGHT = 36;
const SPLASH_MIN_MS = 2200; // let the logo animation play
const SPLASH_MAX_MS = 15_000; // never hide the app behind the splash forever
const ICON_FPS = config.iconFps || 12;

const DEFAULT_THEME = {
  name: "dark",
  bg: "#060606",
  fg: "#fafafa",
  muted: "#a1a1a1",
  border: "rgba(255,255,255,0.1)",
  bgHex: "#060606",
  fgHex: "#fafafa",
};

let theme = DEFAULT_THEME;
let mainWindow = null;
/** The active tab's view (each tab is its own WebContentsView). */
let dashboardView = null;
let splash = null;
let popupView = null;
let popupKind = null;
let popupClosedAt = 0;
let iconFrames = [];
let iconTimer = null;
let iconIndex = 0;

// ---------- user settings (changed from the settings dropdown)

const ZOOM_STEPS = [0.67, 0.75, 0.8, 0.9, 1, 1.1, 1.25, 1.5, 1.75];
const settingsFile = () => path.join(app.getPath("userData"), "settings.json");
let settings = { animateTaskbarIcon: config.animateTaskbarIcon !== false, zoom: 1 };

function loadSettings() {
  try {
    settings = { ...settings, ...JSON.parse(fs.readFileSync(settingsFile(), "utf8")) };
  } catch {
    // first run: defaults from config.json
  }
  if (!ZOOM_STEPS.includes(settings.zoom)) settings.zoom = 1;
}

function saveSettings() {
  try {
    fs.writeFileSync(settingsFile(), JSON.stringify(settings));
  } catch {
    // not critical
  }
}

// ---------- theme persistence (so splash + title bar start in the right colours)

const themeFile = () => path.join(app.getPath("userData"), "theme.json");

function loadTheme() {
  try {
    return { ...DEFAULT_THEME, ...JSON.parse(fs.readFileSync(themeFile(), "utf8")) };
  } catch {
    return DEFAULT_THEME;
  }
}

function saveTheme(t) {
  try {
    fs.writeFileSync(themeFile(), JSON.stringify(t));
  } catch {
    // not critical
  }
}

const HEX = /^#[0-9a-f]{6}$/i;
const str = (v, fallback) => (typeof v === "string" && v.length < 100 ? v : fallback);

/** The theme comes from a web page: accept only plain, bounded values. */
function sanitizeTheme(t) {
  if (!(t && HEX.test(t.bgHex) && HEX.test(t.fgHex))) return null;
  return {
    name: ["dark", "beige", "light"].includes(t.name) ? t.name : "dark",
    bg: str(t.bg, t.bgHex),
    fg: str(t.fg, t.fgHex),
    muted: str(t.muted, t.fgHex),
    border: str(t.border, "transparent"),
    bgHex: t.bgHex,
    fgHex: t.fgHex,
  };
}

// ---------- title bar colour = what is actually visible at the top of the page

let cssTheme = null; // last theme reported by the dashboard (CSS variables)
let samplePending = false;

const toHex = (r, g, b) =>
  `#${[r, g, b].map((v) => Math.round(v).toString(16).padStart(2, "0")).join("")}`;

function luminance(hex) {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = Number.parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.039_28 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function colorDistance(a, b) {
  let d = 0;
  for (const i of [1, 3, 5]) {
    d += Math.abs(Number.parseInt(a.slice(i, i + 2), 16) - Number.parseInt(b.slice(i, i + 2), 16));
  }
  return d;
}

function contrast(a, b) {
  const [l1, l2] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (l1 + 0.05) / (l2 + 0.05);
}

/** Average colour of a thin strip at the top of the dashboard view. */
async function sampleTopColor() {
  if (!(dashboardView && mainWindow) || mainWindow.isMinimized()) return null;
  const { width } = dashboardView.getBounds();
  if (!width) return null;
  const img = await Promise.race([
    dashboardView.webContents.capturePage({ x: 0, y: 0, width, height: 3 }),
    new Promise((resolve) => setTimeout(resolve, 2000, null)), // never get stuck mid-navigation
  ]);
  if (!img || img.isEmpty()) return null;
  const bmp = img.resize({ width: 48, height: 1, quality: "good" }).toBitmap(); // BGRA
  let r = 0;
  let g = 0;
  let b = 0;
  const n = bmp.length / 4;
  for (let i = 0; i < bmp.length; i += 4) {
    b += bmp[i];
    g += bmp[i + 1];
    r += bmp[i + 2];
  }
  return toHex(r / n, g / n, b / n);
}

async function refreshTitleBarColor() {
  if (samplePending) return;
  samplePending = true;
  try {
    const bgHex = await sampleTopColor();
    if (!bgHex) return;
    const base = cssTheme || theme;
    const isDark = luminance(bgHex) < 0.18;
    // Keep the theme's text colour when it is readable, else black/white
    let fgHex = base.fgHex;
    if (contrast(fgHex, bgHex) < 4.5) fgHex = isDark ? "#fafafa" : "#141413";
    const next = {
      name: isDark ? "dark" : base.name === "dark" ? "light" : base.name,
      bg: bgHex,
      fg: fgHex,
      muted: `${fgHex}a6`,
      border: `${fgHex}1a`,
      bgHex,
      fgHex,
    };
    // Ignore tiny drifts (animated wallpapers) to avoid needless repaints
    if (colorDistance(next.bgHex, theme.bgHex) > 10 || next.fgHex !== theme.fgHex || next.name !== theme.name) {
      applyTheme(next);
    }
  } catch {
    // capture can fail while the page navigates; the next tick retries
  } finally {
    samplePending = false;
  }
}

function applyTheme(t) {
  theme = t;
  saveTheme(t);
  if (mainWindow && !mainWindow.isDestroyed()) {
    // Touching the frame of a hidden window makes Windows show it early,
    // so frame colours wait until the window is revealed (see "show" below)
    if (mainWindow.isVisible()) applyFrameColors();
    mainWindow.webContents.send("theme", t);
  }
  if (splash && !splash.isDestroyed()) splash.webContents.send("theme", t);
  for (const tab of tabs) {
    if (tab.kind === "terminal" && tab.view) tab.view.webContents.send("theme", t);
  }
  if (popupView) {
    popupView.webContents.send("theme", t);
    if (popupKind) popupView.webContents.send("popup:state", popupState());
  }
}

function applyFrameColors() {
  mainWindow.setBackgroundColor(theme.bgHex);
  mainWindow.setTitleBarOverlay({
    color: theme.bgHex,
    symbolColor: theme.fgHex,
    height: TITLEBAR_HEIGHT,
  });
}

// ---------- animated taskbar icon

function startIconAnimation() {
  clearInterval(iconTimer);
  if (!(mainWindow?.isVisible() && iconFrames.length)) return;
  if (!settings.animateTaskbarIcon) {
    mainWindow.setIcon(iconFrames[Math.floor(iconFrames.length / 2)]);
    return;
  }
  iconTimer = setInterval(() => {
    if (mainWindow.isDestroyed()) return clearInterval(iconTimer);
    iconIndex = (iconIndex + 1) % iconFrames.length;
    mainWindow.setIcon(iconFrames[iconIndex]);
  }, 1000 / ICON_FPS);
}

// ---------- IPC

ipcMain.handle("get-theme", () => theme);

ipcMain.on("theme", (event, t) => {
  // every tab reports its theme; only the visible one paints the title bar
  if (!dashboardView || event.sender !== dashboardView.webContents) return;
  const clean = sanitizeTheme(t);
  if (!clean) return;
  cssTheme = clean;
  // Sample once the page has repainted (theme transitions take ~300ms)
  setTimeout(refreshTitleBarColor, 120);
  setTimeout(refreshTitleBarColor, 450);
});

ipcMain.on("icon-frames", (event, frames) => {
  if (!mainWindow || event.sender !== mainWindow.webContents) return;
  if (!Array.isArray(frames)) return;
  iconFrames = frames
    .slice(0, 60)
    .filter((f) => typeof f === "string" && f.startsWith("data:image/png;base64,"))
    .map((f) => nativeImage.createFromDataURL(f));
  startIconAnimation();
});

// ---------- popup overlay (quick search + settings dropdown)

const SETTINGS_ANCHOR_RIGHT = 140; // under the gear button, left of the window controls

function popupState() {
  return {
    themeName: cssTheme?.name || theme.name,
    zoom: settings.zoom,
    animateIcon: settings.animateTaskbarIcon,
    canOpenAtLogin: app.isPackaged,
    openAtLogin: app.isPackaged && app.getLoginItemSettings().openAtLogin,
    version: app.getVersion(),
    url: APP_URL,
    anchorRight: SETTINGS_ANCHOR_RIGHT,
  };
}

function openPopup(kind) {
  if (!(mainWindow && popupView)) return;
  // A click on the same title-bar button that just closed it (by blur) = toggle off
  if (popupKind === null && Date.now() - popupClosedAt < 250 && kind === lastClosedKind) return;
  if (popupKind === kind) return closePopup();
  popupKind = kind;
  mainWindow.contentView.addChildView(popupView); // (re)adding puts it on top
  layoutPopup();
  popupView.webContents.send("popup:show", { kind, state: popupState() });
  mainWindow.webContents.send("popup:show", { kind });
  popupView.webContents.focus();
}

let lastClosedKind = null;

function closePopup() {
  if (!(popupKind && popupView && mainWindow)) return;
  lastClosedKind = popupKind;
  popupKind = null;
  popupClosedAt = Date.now();
  mainWindow.contentView.removeChildView(popupView);
  mainWindow.webContents.send("popup:closed");
  dashboardView?.webContents.focus();
}

function layoutPopup() {
  if (!(mainWindow && popupView)) return;
  const { width, height } = mainWindow.getContentBounds();
  popupView.setBounds({
    x: 0,
    y: TITLEBAR_HEIGHT,
    width,
    height: Math.max(0, height - TITLEBAR_HEIGHT),
  });
}

/** Asks the dashboard to switch theme: its own button if on screen, else next-themes' storage sync. */
function setDashboardTheme(name) {
  const labels = { dark: "Tema escuro", beige: "Tema bege", light: "Tema claro" };
  if (!labels[name]) return;
  // any loaded dashboard tab will do: the others follow via storage events
  const web = tabs.find((t) => t.kind === "web" && t.view)?.view;
  if (!web) return;
  web.webContents
    .executeJavaScript(`(() => {
      const button = document.querySelector('[aria-label="${labels[name]}"]');
      if (button) { button.click(); return; }
      localStorage.setItem("theme", "${name}");
      window.dispatchEvent(new StorageEvent("storage", { key: "theme", newValue: "${name}" }));
    })()`)
    .catch(() => {});
}

function setZoom(step) {
  const i = ZOOM_STEPS.indexOf(settings.zoom);
  const next = step === 0 ? 1 : ZOOM_STEPS[Math.min(ZOOM_STEPS.length - 1, Math.max(0, i + step))];
  settings.zoom = next;
  saveSettings();
  for (const t of tabs) t.view?.webContents.setZoomFactor(next);
}

function navigateDashboard(href) {
  if (typeof href !== "string" || !href.startsWith("/")) return;
  // from a terminal tab, a page opens in a new tab beside it
  if (tabById(activeId)?.kind === "terminal") {
    openTab(new URL(href, APP_URL).toString(), { after: activeId });
    return;
  }
  const wc = dashboardView.webContents;
  // Client-side navigation through the Next.js router when available
  const url = new URL(href, APP_URL).toString();
  if (!wc.getURL().startsWith(APP_ORIGIN)) return wc.loadURL(url);
  wc.executeJavaScript(`(() => {
    const href = ${JSON.stringify(href)};
    if (window.next?.router?.push) window.next.router.push(href);
    else location.assign(href);
  })()`).catch(() => wc.loadURL(url));
}

ipcMain.on("popup:open", (event, kind) => {
  if (!mainWindow || event.sender !== mainWindow.webContents) return;
  if (kind === "search" || kind === "settings") openPopup(kind);
});

ipcMain.on("popup:close", (event) => {
  if (popupView && event.sender === popupView.webContents) closePopup();
});

ipcMain.on("popup:action", (event, a) => {
  if (!(popupView && dashboardView) || event.sender !== popupView.webContents) return;
  if (!a || typeof a.type !== "string") return;
  const wc = dashboardView.webContents;
  const isTerminal = tabById(activeId)?.kind === "terminal";
  const refresh = () => popupView.webContents.send("popup:state", popupState());

  switch (a.type) {
    case "navigate":
      closePopup();
      navigateDashboard(a.href);
      break;
    case "theme":
      setDashboardTheme(a.name);
      if (a.close) closePopup();
      else setTimeout(refresh, 250);
      break;
    case "zoom":
      setZoom(Math.sign(Number(a.step) || 0));
      refresh();
      break;
    case "toggle-icon":
      settings.animateTaskbarIcon = !settings.animateTaskbarIcon;
      saveSettings();
      startIconAnimation();
      refresh();
      break;
    case "toggle-login":
      if (app.isPackaged) {
        app.setLoginItemSettings({ openAtLogin: !app.getLoginItemSettings().openAtLogin });
      }
      refresh();
      break;
    case "reload":
      closePopup();
      // reloading a terminal would end its session
      if (!isTerminal) wc.reload();
      break;
    case "open-browser":
      closePopup();
      shell.openExternal(!isTerminal && wc.getURL().startsWith(APP_ORIGIN) ? wc.getURL() : APP_URL);
      break;
    case "devtools":
      closePopup();
      wc.toggleDevTools();
      break;
    default:
  }
});

function createPopupView() {
  popupView = new WebContentsView({
    webPreferences: {
      preload: path.join(__dirname, "preload-chrome.js"),
      contextIsolation: true,
      sandbox: true,
    },
  });
  popupView.setBackgroundColor("#00000000"); // transparent: only the panels show
  popupView.webContents.loadFile(path.join(__dirname, "renderer", "popup.html"));
  // Clicking anywhere else (title bar, another app) closes it
  popupView.webContents.on("blur", () => setTimeout(closePopup, 0));
  popupView.webContents.on("before-input-event", (event, input) => {
    if (input.type === "keyDown" && input.control && input.key.toLowerCase() === "k") {
      event.preventDefault();
      if (popupKind === "search") closePopup();
      else openPopup("search");
    }
  });
}

function offlinePage() {
  const html = `<!doctype html><html><head><meta charset="utf-8">
<style>body{font-family:"Segoe UI",system-ui,sans-serif;background:${theme.bgHex};color:${theme.fgHex};
display:flex;align-items:center;justify-content:center;height:100vh;margin:0;flex-direction:column;gap:12px}
button{padding:10px 20px;border-radius:8px;border:0;background:#ea580c;color:#fff;font-size:15px;cursor:pointer}
code{opacity:.6}</style></head><body>
<h2>Não foi possível conectar</h2><p>Verifique sua internet.</p><code>${APP_URL}</code>
<button onclick="location.href='${APP_URL}'">Tentar novamente</button></body></html>`;
  return `data:text/html;charset=utf-8,${encodeURIComponent(html)}`;
}

function createSplash() {
  splash = new BrowserWindow({
    width: 360,
    height: 360,
    frame: false,
    transparent: true,
    resizable: false,
    skipTaskbar: true,
    center: true,
    webPreferences: {
      preload: path.join(__dirname, "preload-chrome.js"),
      contextIsolation: true,
      sandbox: true,
    },
  });
  splash.loadFile(path.join(__dirname, "renderer", "splash.html"), {
    query: { theme: JSON.stringify(theme) },
  });
  splash.on("closed", () => {
    splash = null;
  });
}

// ---------- tabs: each one is its own view of the dashboard

let tabs = []; // { id, url, pinned, title, loading, view | null }
let activeId = null;
let nextTabId = 1;
const closedTabs = []; // for Ctrl+Shift+T
const tabsFile = () => path.join(app.getPath("userData"), "tabs.json");
let saveTimer = null;
let revealOnLoad = null; // set by createMainWindow: shows the window after the splash

/** Any URL of the app (also from an older config) onto the current origin. */
function appUrl(url) {
  try {
    const u = new URL(url, APP_URL);
    return new URL(`${u.pathname}${u.search}${u.hash}`, APP_URL).toString();
  } catch {
    return APP_URL;
  }
}

function saveTabs() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    try {
      fs.writeFileSync(
        tabsFile(),
        JSON.stringify({
          tabs: tabs.filter((t) => t.kind === "web").map((t) => ({ url: t.url, pinned: t.pinned })),
          active: Math.max(
            0,
            tabs.filter((t) => t.kind === "web").findIndex((t) => t.id === activeId),
          ),
        }),
      );
    } catch {
      // not critical
    }
  }, 300);
}

function loadSavedTabs() {
  try {
    const data = JSON.parse(fs.readFileSync(tabsFile(), "utf8"));
    const list = (Array.isArray(data.tabs) ? data.tabs : [])
      .filter((t) => t && typeof t.url === "string")
      .slice(0, 40)
      .map((t) => ({ url: appUrl(t.url), pinned: t.pinned === true }));
    return { list, active: Number(data.active) || 0 };
  } catch {
    return { list: [], active: 0 };
  }
}

const tabById = (id) => tabs.find((t) => t.id === id);

/** Pinned tabs always stay first, in their own order. */
function keepPinnedFirst() {
  tabs = [...tabs.filter((t) => t.pinned), ...tabs.filter((t) => !t.pinned)];
}

function sendTabs() {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  mainWindow.webContents.send(
    "tabs",
    tabs.map((t) => {
      let pathname = "/";
      if (t.kind === "terminal") pathname = "";
      try {
        pathname = new URL(t.url).pathname;
      } catch {
        // keep "/"
      }
      return {
        id: t.id,
        kind: t.kind,
        path: t.kind === "terminal" ? "" : pathname,
        title: t.title || "",
        pinned: t.pinned,
        loading: t.loading,
        active: t.id === activeId,
      };
    }),
  );
}

function layoutActive() {
  if (!(mainWindow && dashboardView)) return;
  const { width, height } = mainWindow.getContentBounds();
  dashboardView.setBounds({
    x: 0,
    y: TITLEBAR_HEIGHT,
    width,
    height: Math.max(0, height - TITLEBAR_HEIGHT),
  });
}

/** System-browser Google login for a dashboard tab (see google-handoff.ts). */
function googleLoginHandoff(url) {
  let u;
  try {
    u = new URL(url);
  } catch {
    return null;
  }
  if (u.origin !== APP_ORIGIN || !/\/api\/connectors\/google\/start\/?$/.test(u.pathname)) return null;
  const code = require("node:crypto").randomBytes(24).toString("hex");
  u.searchParams.set("handoff", code);
  const waiting = new URL(u.searchParams.get("returnTo") || "/conectores/", APP_ORIGIN);
  if (waiting.origin !== APP_ORIGIN) return null;
  waiting.searchParams.set("google_handoff", code);
  return { external: u.toString(), waiting: waiting.toString() };
}

function createTabView(tab) {
  const view = new WebContentsView({
    webPreferences: {
      preload: path.join(__dirname, "preload-dashboard.js"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });
  view.setBackgroundColor(theme.bgHex);
  tab.view = view;
  const wc = view.webContents;
  const isActive = () => tab.id === activeId;

  wc.on("did-finish-load", () => {
    wc.setZoomFactor(settings.zoom);
    if (isActive()) {
      setTimeout(refreshTitleBarColor, 300);
      revealOnLoad?.();
    }
  });
  wc.on("did-navigate-in-page", () => {
    if (isActive()) setTimeout(refreshTitleBarColor, 400);
  });
  const onNav = (_e, url) => {
    if (!url.startsWith(APP_ORIGIN)) return; // offline page etc.
    tab.url = url;
    sendTabs();
    saveTabs();
  };
  wc.on("did-navigate", onNav);
  wc.on("did-navigate-in-page", onNav);
  wc.on("page-title-updated", (_e, title) => {
    tab.title = title;
    if (isActive()) mainWindow.setTitle(title);
    sendTabs();
  });
  wc.on("did-start-loading", () => {
    tab.loading = true;
    sendTabs();
  });
  wc.on("did-stop-loading", () => {
    tab.loading = false;
    sendTabs();
  });

  // Links to other sites open in the default browser; the app's own links
  // that ask for a new window (target=_blank, Ctrl+click) open a new tab
  wc.setWindowOpenHandler(({ url }) => {
    let origin = "";
    try {
      origin = new URL(url).origin;
    } catch {
      return { action: "deny" };
    }
    if (origin !== APP_ORIGIN) shell.openExternal(url);
    else openTab(url, { after: tab.id });
    return { action: "deny" };
  });
  wc.on("will-navigate", (event, url) => {
    if (url.startsWith("data:")) return;
    // Google refuses to sign in inside Electron: log in through the system
    // browser and let this tab pick the connection up with a one-time code
    const google = googleLoginHandoff(url);
    if (google) {
      event.preventDefault();
      shell.openExternal(google.external);
      wc.loadURL(google.waiting);
      return;
    }
    if (new URL(url).origin !== APP_ORIGIN) {
      event.preventDefault();
      shell.openExternal(url);
    }
  });

  wc.on("before-input-event", (event, input) => {
    if (handleShortcut(input, wc)) event.preventDefault();
  });

  wc.on("did-fail-load", (_e, errorCode, _desc, _url, isMainFrame) => {
    // -3 = aborted (normal during redirects)
    if (isMainFrame && errorCode !== -3) {
      wc.loadURL(offlinePage());
      if (isActive()) revealOnLoad?.();
    }
  });

  wc.loadURL(tab.url);
}

function activateTab(id) {
  const tab = tabById(id);
  if (!(tab && mainWindow)) return;
  if (popupKind) closePopup();
  if (dashboardView && activeId !== id) mainWindow.contentView.removeChildView(dashboardView);
  activeId = id;
  // restored tabs load only when first opened (saves memory)
  if (!tab.view) (tab.kind === "terminal" ? createTerminalView : createTabView)(tab);
  dashboardView = tab.view;
  mainWindow.contentView.addChildView(dashboardView);
  layoutActive();
  dashboardView.webContents.focus();
  if (tab.title) mainWindow.setTitle(tab.title);
  setTimeout(refreshTitleBarColor, 60);
  sendTabs();
  saveTabs();
}

function openTab(url = APP_URL, { after = null, activate = true, pinned = false } = {}) {
  const tab = { id: nextTabId++, kind: "web", url: appUrl(url), pinned, title: "", loading: false, view: null };
  const i = after ? tabs.findIndex((t) => t.id === after) : -1;
  if (i >= 0) tabs.splice(i + 1, 0, tab);
  else tabs.push(tab);
  keepPinnedFirst();
  if (activate) activateTab(tab.id);
  else {
    sendTabs();
    saveTabs();
  }
  return tab;
}

function closeTab(id) {
  const i = tabs.findIndex((t) => t.id === id);
  if (i < 0) return;
  const [tab] = tabs.splice(i, 1);
  if (tab.kind === "terminal") killTerminal(tab);
  else {
    closedTabs.push({ url: tab.url, pinned: tab.pinned, index: i });
    if (closedTabs.length > 20) closedTabs.shift();
  }
  if (tab.view) {
    if (tab.view === dashboardView) {
      mainWindow.contentView.removeChildView(tab.view);
      dashboardView = null;
    }
    tab.view.webContents.close();
  }
  if (!tabs.length) {
    openTab(APP_URL);
    return;
  }
  if (activeId === id) activateTab((tabs[i] || tabs[i - 1]).id);
  else {
    sendTabs();
    saveTabs();
  }
}

function reopenClosedTab() {
  const last = closedTabs.pop();
  if (!last) return;
  const tab = { id: nextTabId++, kind: "web", url: last.url, pinned: last.pinned, title: "", loading: false, view: null };
  tabs.splice(Math.min(last.index, tabs.length), 0, tab);
  keepPinnedFirst();
  activateTab(tab.id);
}

function moveTab(id, to) {
  const i = tabs.findIndex((t) => t.id === id);
  if (i < 0 || !Number.isInteger(to)) return;
  const [tab] = tabs.splice(i, 1);
  tabs.splice(Math.max(0, Math.min(to, tabs.length)), 0, tab);
  keepPinnedFirst();
  sendTabs();
  saveTabs();
}

function setPinned(id, pinned) {
  const tab = tabById(id);
  if (!tab) return;
  tab.pinned = pinned;
  // a newly pinned tab goes to the end of the pinned group
  tabs = tabs.filter((t) => t !== tab);
  const lastPinned = tabs.filter((t) => t.pinned).length;
  tabs.splice(lastPinned, 0, tab);
  sendTabs();
  saveTabs();
}

function tabMenu(id) {
  const tab = tabById(id);
  if (!(tab && mainWindow)) return;
  const i = tabs.indexOf(tab);
  const closable = (t) => t !== tab && !t.pinned;
  Menu.buildFromTemplate([
    { label: "Nova aba à direita", click: () => openTab(APP_URL, { after: id }) },
    { type: "separator" },
    {
      label: tab.pinned ? "Desafixar aba" : "Fixar aba",
      click: () => setPinned(id, !tab.pinned),
    },
    ...(tab.kind === "terminal"
      ? [
          { label: "Novo terminal igual", click: () => openTerminal(tab.shellId, { after: id }) },
          { label: "Reiniciar terminal", click: () => restartTerminal(tab) },
        ]
      : [
          { label: "Duplicar aba", click: () => openTab(tab.url, { after: id, pinned: tab.pinned }) },
          { label: "Recarregar", click: () => tab.view?.webContents.reload() },
          { label: "Abrir no navegador", click: () => shell.openExternal(tab.url) },
        ]),
    { type: "separator" },
    { label: "Fechar aba", accelerator: "Ctrl+W", click: () => closeTab(id) },
    {
      label: "Fechar outras abas",
      enabled: tabs.some(closable),
      click: () => {
        for (const t of tabs.filter(closable)) closeTab(t.id);
      },
    },
    {
      label: "Fechar abas à direita",
      enabled: tabs.slice(i + 1).some(closable),
      click: () => {
        for (const t of tabs.slice(i + 1).filter(closable)) closeTab(t.id);
      },
    },
    { type: "separator" },
    {
      label: "Reabrir aba fechada",
      accelerator: "Ctrl+Shift+T",
      enabled: closedTabs.length > 0,
      click: reopenClosedTab,
    },
  ]).popup({ window: mainWindow });
}

function newTabWithSearch() {
  openTab(APP_URL);
  // like a browser's new tab: pick where to go right away
  setTimeout(() => openPopup("search"), 150);
}

/** Shortcuts for the whole app (dashboard tabs and the title bar). */
function handleShortcut(input, wc, inTerminal = false) {
  if (input.type !== "keyDown") return false;
  const key = input.key.toLowerCase();
  const ctrl = input.control || input.meta;
  const idx = tabs.findIndex((t) => t.id === activeId);
  if (ctrl && (input.code === "Backquote" || key === "'" || key === "`")) {
    openTerminal();
  } else if (ctrl && input.shift && key === "a") {
    openTui();
  } else if (inTerminal) {
    // Ctrl+C/V/K/R/W… go to the shell; only tab moves and Ctrl+Shift+W/T here
    if (ctrl && key === "tab") {
      const n = tabs.length;
      activateTab(tabs[(idx + (input.shift ? n - 1 : 1)) % n].id);
    } else if (ctrl && input.alt === false && /^[1-9]$/.test(key) && !input.shift) {
      const t = key === "9" ? tabs[tabs.length - 1] : tabs[Number(key) - 1];
      if (t) activateTab(t.id);
    } else if (ctrl && input.shift && key === "w") {
      closeTab(activeId);
    } else if (ctrl && input.shift && key === "t") {
      openTerminal(tabById(activeId)?.shellId, { after: activeId });
    } else {
      return false;
    }
  } else if (ctrl && key === "k") {
    openPopup("search");
  } else if (ctrl && !input.shift && key === "t") {
    newTabWithSearch();
  } else if (ctrl && input.shift && key === "t") {
    reopenClosedTab();
  } else if (ctrl && key === "w") {
    // pinned tabs don't close by accident
    if (!tabById(activeId)?.pinned) closeTab(activeId);
  } else if (ctrl && key === "tab") {
    const n = tabs.length;
    activateTab(tabs[(idx + (input.shift ? n - 1 : 1)) % n].id);
  } else if (ctrl && /^[1-9]$/.test(key)) {
    const t = key === "9" ? tabs[tabs.length - 1] : tabs[Number(key) - 1];
    if (t) activateTab(t.id);
  } else if (ctrl && (key === "=" || key === "+" || key === "-" || key === "0")) {
    setZoom(key === "0" ? 0 : key === "-" ? -1 : 1);
  } else if (wc && (input.key === "F5" || (ctrl && key === "r"))) {
    wc.reload();
  } else if (wc && input.key === "F12") {
    wc.toggleDevTools();
  } else {
    return false;
  }
  return true;
}

const fromTitleBar = (event) => mainWindow && event.sender === mainWindow.webContents;
const tabId = (v) => (Number.isInteger(v) ? v : -1);

ipcMain.on("tabs:ready", (event) => fromTitleBar(event) && sendTabs());
ipcMain.on("tabs:activate", (event, id) => fromTitleBar(event) && activateTab(tabId(id)));
ipcMain.on("tabs:close", (event, id) => fromTitleBar(event) && closeTab(tabId(id)));
ipcMain.on("tabs:new", (event) => fromTitleBar(event) && newTabWithSearch());
ipcMain.on("term:new", (event) => fromTitleBar(event) && openTerminal());
ipcMain.on("term:menu", (event) => fromTitleBar(event) && shellMenu());
ipcMain.on("term:tui", (event) => fromTitleBar(event) && openTui());
ipcMain.on("tabs:menu", (event, id) => fromTitleBar(event) && tabMenu(tabId(id)));
ipcMain.on("tabs:pin", (event, id) => {
  if (!fromTitleBar(event)) return;
  const t = tabById(tabId(id));
  if (t) setPinned(t.id, !t.pinned);
});
ipcMain.on("tabs:move", (event, m) => {
  if (fromTitleBar(event) && m) moveTab(tabId(m.id), m.to);
});

// ---------- terminal tabs (PowerShell, cmd, Git Bash, WSL… and Claude Code)

/** First match of an executable on PATH, or null. */
function findInPath(exe) {
  for (const dir of (process.env.PATH || "").split(path.delimiter)) {
    if (!dir) continue;
    const full = path.join(dir, exe);
    try {
      if (fs.statSync(full).isFile()) return full;
    } catch {
      // not here
    }
  }
  return null;
}

let shellCache = null;

/** The shells this computer has, best first. */
function availableShells() {
  if (shellCache) return shellCache;
  const sys32 = path.join(process.env.SystemRoot || "C:\\Windows", "System32");
  const list = [];
  const pwsh = findInPath("pwsh.exe");
  if (pwsh) list.push({ id: "pwsh", label: "PowerShell 7", file: pwsh, args: ["-NoLogo"] });
  list.push({
    id: "powershell",
    label: "Windows PowerShell",
    file: findInPath("powershell.exe") || path.join(sys32, "WindowsPowerShell", "v1.0", "powershell.exe"),
    args: ["-NoLogo"],
  });
  list.push({ id: "cmd", label: "Prompt de comando", file: process.env.ComSpec || path.join(sys32, "cmd.exe"), args: [] });
  const gitBash = [
    path.join(process.env.ProgramFiles || "C:\\Program Files", "Git", "bin", "bash.exe"),
    path.join(process.env.LOCALAPPDATA || "", "Programs", "Git", "bin", "bash.exe"),
  ].find((p) => {
    try {
      return fs.statSync(p).isFile();
    } catch {
      return false;
    }
  });
  if (gitBash) list.push({ id: "gitbash", label: "Git Bash", file: gitBash, args: ["--login", "-i"] });
  const wsl = path.join(sys32, "wsl.exe");
  if (fs.existsSync(wsl)) list.push({ id: "wsl", label: "WSL (Linux)", file: wsl, args: [] });
  shellCache = list;
  return list;
}

const shellById = (id) => availableShells().find((s) => s.id === id) || availableShells()[0];

/** Opens a terminal tab. `run` is typed into the shell once it starts. */
function openTerminal(shellId, { after = activeId, run = "" } = {}) {
  if (!pty) {
    dialogLessNotice("O terminal não está disponível: o módulo node-pty não carregou.");
    return null;
  }
  const s = shellById(shellId);
  const tab = {
    id: nextTabId++,
    kind: "terminal",
    shellId: s.id,
    url: "",
    pinned: false,
    title: run ? "Claude Code" : s.label,
    loading: false,
    view: null,
    proc: null,
    run,
  };
  const i = after ? tabs.findIndex((t) => t.id === after) : -1;
  if (i >= 0) tabs.splice(i + 1, 0, tab);
  else tabs.push(tab);
  keepPinnedFirst();
  activateTab(tab.id);
  return tab;
}

/** Shows a short message in the active dashboard tab's console (no dialogs). */
function dialogLessNotice(text) {
  console.warn(text);
}

function createTerminalView(tab) {
  const view = new WebContentsView({
    webPreferences: {
      preload: path.join(__dirname, "preload-terminal.js"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });
  view.setBackgroundColor(theme.bgHex);
  tab.view = view;
  const wc = view.webContents;
  wc.on("before-input-event", (event, input) => {
    if (handleShortcut(input, null, true)) event.preventDefault();
  });
  // a terminal page never navigates anywhere
  wc.on("will-navigate", (event) => event.preventDefault());
  wc.setWindowOpenHandler(() => ({ action: "deny" }));
  wc.on("destroyed", () => killTerminal(tab));
  // errors of the terminal page show up in the app's log
  wc.on("console-message", (e) => {
    if (e.level === "error" || e.level === "warning") console.warn(`[terminal] ${e.message}`);
  });
  wc.on("did-fail-load", (_e, code, desc, url) => console.warn(`[terminal] load failed ${code} ${desc} ${url}`));
  wc.loadFile(path.join(__dirname, "renderer", "terminal.html"));
}

function startShell(tab, cols, rows) {
  killTerminal(tab);
  const s = shellById(tab.shellId);
  const env = {
    ...process.env,
    TERM: "xterm-256color",
    COLORTERM: "truecolor",
    TERM_PROGRAM: "CasaBrasa",
    // the notes bridge (Claude Code / TUI / `notas` read and write the notes)
    ...notesBridgeEnv(),
  };
  // `notas` command available in every terminal tab
  if (fs.existsSync(TUI_BIN)) {
    const key = Object.keys(env).find((k) => k.toLowerCase() === "path") || "PATH";
    env[key] = `${TUI_BIN}${path.delimiter}${env[key] || ""}`;
  }
  // the app's own Electron flag must not leak into tools started here
  delete env.ELECTRON_RUN_AS_NODE;
  let proc;
  try {
    proc = pty.spawn(s.file, s.args, {
      name: "xterm-256color",
      cols: Math.max(10, cols | 0),
      rows: Math.max(4, rows | 0),
      cwd: os.homedir(),
      env,
      useConpty: true,
    });
  } catch (err) {
    tab.view?.webContents.send("term:data", `\r\n\x1b[31mNão foi possível abrir ${s.label}: ${err.message}\x1b[0m\r\n`);
    return;
  }
  tab.proc = proc;
  const wc = tab.view.webContents;
  proc.onData((d) => {
    if (!wc.isDestroyed()) wc.send("term:data", d);
  });
  proc.onExit(({ exitCode }) => {
    if (tab.proc !== proc) return; // replaced by a restart
    tab.proc = null;
    if (!wc.isDestroyed()) wc.send("term:exit", exitCode);
  });
  if (tab.run) {
    const cmd = tab.run;
    tab.run = "";
    // give the shell a moment to print its prompt
    setTimeout(() => proc.write(`${cmd}\r`), 600);
  }
}

function killTerminal(tab) {
  if (!tab.proc) return;
  try {
    tab.proc.kill();
  } catch {
    // already gone
  }
  tab.proc = null;
}

function restartTerminal(tab) {
  tab.view?.webContents.send("term:restart");
}

/** The terminal tab a message came from (only real terminal views). */
const terminalFor = (event) =>
  tabs.find((t) => t.kind === "terminal" && t.view && t.view.webContents === event.sender);

ipcMain.handle("term:init", (event) => {
  const tab = terminalFor(event);
  if (!tab) return null;
  return { theme, shell: shellById(tab.shellId).label };
});
ipcMain.on("term:start", (event, size) => {
  const tab = terminalFor(event);
  if (tab && size) startShell(tab, Number(size.cols), Number(size.rows));
});
ipcMain.on("term:input", (event, data) => {
  const tab = terminalFor(event);
  if (tab?.proc && typeof data === "string" && data.length < 1_000_000) tab.proc.write(data);
});
ipcMain.on("term:resize", (event, size) => {
  const tab = terminalFor(event);
  if (!(tab?.proc && size)) return;
  const cols = Math.max(10, Number(size.cols) | 0);
  const rows = Math.max(4, Number(size.rows) | 0);
  try {
    tab.proc.resize(cols, rows);
  } catch {
    // process just ended
  }
});
ipcMain.on("term:title", (event, title) => {
  const tab = terminalFor(event);
  if (!tab || typeof title !== "string") return;
  let t = title.trim().slice(0, 80);
  // PowerShell/cmd set the title to their own path: show the program's name
  const s = shellById(tab.shellId);
  if (/^[a-z]:\\/i.test(t)) {
    const base = path.basename(t).toLowerCase();
    t = base === path.basename(s.file).toLowerCase() ? s.label : base.replace(/\.exe$/i, "");
  }
  tab.title = t || s.label;
  sendTabs();
});
ipcMain.on("term:copy", (event, text) => {
  if (terminalFor(event) && typeof text === "string") clipboard.writeText(text);
});
ipcMain.handle("term:paste", (event) => (terminalFor(event) ? clipboard.readText() : ""));
ipcMain.on("term:link", (event, url) => {
  if (!terminalFor(event) || typeof url !== "string") return;
  if (/^https?:\/\//i.test(url)) shell.openExternal(url);
});

/** Title bar's terminal button, right click: pick the shell. */
/** The Casa Brasa assistant TUI (apps/tui), runs with the local Claude Code login. */
const TUI_BIN = path.join(__dirname, "..", "tui", "bin");
const TUI_ENTRY = path.join(TUI_BIN, "casabrasa.mjs");
const NOTES_MCP = path.join(TUI_BIN, "notes-mcp.mjs");
const NOTES_MCP_CONFIG = path.join(os.homedir(), ".casabrasa", "mcp-notas.json");

/** MCP config for Claude Code sessions opened here: the notes server. */
function notesMcpConfig() {
  if (!fs.existsSync(NOTES_MCP)) return null;
  try {
    fs.mkdirSync(path.dirname(NOTES_MCP_CONFIG), { recursive: true });
    fs.writeFileSync(
      NOTES_MCP_CONFIG,
      JSON.stringify({ mcpServers: { "casabrasa-notas": { command: "node", args: [NOTES_MCP] } } }, null, 2)
    );
    return NOTES_MCP_CONFIG;
  } catch {
    return null;
  }
}

/** Claude Code with the notes tools (this session only, no config change). */
function claudeCommand() {
  const cfg = notesMcpConfig();
  return cfg ? `claude --mcp-config "${cfg}"` : "claude";
}

function openTui() {
  if (!fs.existsSync(TUI_ENTRY)) return;
  openTerminal(undefined, { run: `node "${TUI_ENTRY}"` });
}

function shellMenu() {
  if (!mainWindow) return;
  const claude = findInPath("claude.cmd") || findInPath("claude.exe") || findInPath("claude");
  Menu.buildFromTemplate([
    ...availableShells().map((s) => ({ label: `Novo terminal: ${s.label}`, click: () => openTerminal(s.id) })),
    { type: "separator" },
    {
      label: claude ? "Abrir o Claude Code" : "Abrir o Claude Code (não instalado)",
      enabled: Boolean(claude),
      click: () => openTerminal(undefined, { run: claudeCommand() }),
    },
    {
      label: "Ligar as notas ao Claude Code em qualquer terminal…",
      enabled: Boolean(claude) && fs.existsSync(NOTES_MCP),
      click: () =>
        openTerminal(undefined, {
          run: `claude mcp add --scope user casabrasa-notas -- node "${NOTES_MCP}"`,
        }),
    },
    {
      label: fs.existsSync(TUI_ENTRY) ? "Abrir o Assistente Casa Brasa (TUI)" : "Assistente Casa Brasa (não encontrado)",
      enabled: fs.existsSync(TUI_ENTRY),
      click: () => openTui(),
    },
  ]).popup({ window: mainWindow });
}


// ---------- windows

function createMainWindow() {
  mainWindow = new BrowserWindow({
    width: 1400,
    height: 900,
    minWidth: 900,
    minHeight: 600,
    show: false,
    title: "Casa Brasa",
    backgroundColor: theme.bgHex,
    titleBarStyle: "hidden",
    titleBarOverlay: {
      color: theme.bgHex,
      symbolColor: theme.fgHex,
      height: TITLEBAR_HEIGHT,
    },
    webPreferences: {
      preload: path.join(__dirname, "preload-chrome.js"),
      contextIsolation: true,
      sandbox: true,
    },
  });

  mainWindow.on("show", () => {
    applyFrameColors();
    startIconAnimation();
  });
  // The window itself renders the title bar (with the tabs); the active
  // tab's dashboard view sits below it.
  mainWindow.loadFile(path.join(__dirname, "renderer", "titlebar.html"));
  mainWindow.webContents.on("before-input-event", (event, input) => {
    const inTerminal = tabById(activeId)?.kind === "terminal";
    if (handleShortcut(input, inTerminal ? null : dashboardView?.webContents)) event.preventDefault();
  });

  mainWindow.on("resize", () => {
    layoutActive();
    layoutPopup();
  });
  mainWindow.on("blur", closePopup);

  createPopupView();

  // Re-sample the title bar colour every 1.5s to follow wallpapers / pages
  // with their own background (cheap: a 3px strip)
  const sampler = setInterval(() => {
    if (mainWindow?.isVisible()) refreshTitleBarColor();
  }, 1500);
  mainWindow.on("closed", () => clearInterval(sampler));

  // Reveal the window once the dashboard is ready (after the splash plays)
  const started = Date.now();
  let revealed = false;
  const reveal = () => {
    if (revealed) return;
    revealed = true;
    const wait = Math.max(0, SPLASH_MIN_MS - (Date.now() - started));
    setTimeout(() => {
      mainWindow.show();
      if (splash && !splash.isDestroyed()) splash.close();
    }, wait);
  };
  setTimeout(reveal, SPLASH_MAX_MS);
  // small grace period so React can paint before the splash goes away
  revealOnLoad = () => setTimeout(reveal, 500);

  mainWindow.on("closed", () => {
    clearInterval(iconTimer);
    mainWindow = null;
    dashboardView = null;
    popupView = null;
    popupKind = null;
    for (const t of tabs) if (t.kind === "terminal") killTerminal(t);
    tabs = [];
  });

  // Restore last session's tabs (only the active one loads now)
  const saved = loadSavedTabs();
  if (saved.list.length) {
    tabs = saved.list.map((t) => ({ id: nextTabId++, kind: "web", ...t, title: "", loading: false, view: null }));
    keepPinnedFirst();
    const active = tabs[Math.min(Math.max(0, saved.active), tabs.length - 1)];
    activateTab(active.id);
  } else {
    openTab(APP_URL);
  }
}

// ---------- app lifecycle

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on("second-instance", () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.show();
      mainWindow.focus();
    }
  });

  app.whenReady().then(() => {
    app.setAppUserModelId("com.bklit.casabrasa");
    Menu.setApplicationMenu(null);
    theme = loadTheme();
    loadSettings();
    createSplash();
    createMainWindow();
    startNotesBridge({
      appOrigin: APP_ORIGIN,
      dashboardContents: () =>
        tabs.filter((t) => t.kind !== "terminal" && t.view).map((t) => t.view.webContents),
    });
  });

  app.on("window-all-closed", () => app.quit());
  app.on("will-quit", stopNotesBridge);
}
