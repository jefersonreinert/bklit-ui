const tabsEl = document.getElementById("tabs");
const dropMark = document.getElementById("dropMark");

let iconJob = 0;

function setTheme(t) {
  applyThemeVars(t);
  // Paint the new colours first; build the taskbar frames right after
  clearTimeout(iconJob);
  iconJob = setTimeout(() => window.desktop.setIconFrames(renderIconFrames(t)), 60);
}

window.desktop.onTheme(setTheme);
window.desktop.getTheme().then(setTheme);

// ---------- tabs

const GLOBE =
  '<path d="M21.25 12A9.25 9.25 0 1 1 2.75 12a9.25 9.25 0 0 1 18.5 0Z" stroke="currentColor" stroke-width="1.5"/><path d="M12 21c-2.2 0-4-4-4-9s1.8-9 4-9 4 4 4 9-1.8 9-4 9ZM21 12H3" stroke="currentColor" stroke-width="1.5"/>';

const TERMINAL =
  '<path d="M3.75 4.75h16.5v14.5H3.75z" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"/><path d="m7.5 9.5 2.5 2.5-2.5 2.5M12.5 15h4" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/>';

/** "/financas/x" -> the Finanças page (sub-pages use their section). */
function pageFor(pathname) {
  const p = pathname.replace(/\/+$/, "") || "/";
  const pages = window.DASHBOARD_PAGES;
  return (
    pages.find((x) => x.href === p) ??
    pages.find((x) => x.href !== "/" && p.startsWith(`${x.href}/`))
  );
}

let tabList = [];

function renderTabs() {
  tabsEl.textContent = "";
  let seenUnpinned = false;
  for (const t of tabList) {
    if (!t.pinned && !seenUnpinned) {
      seenUnpinned = true;
      if (tabList[0]?.pinned) {
        const sep = document.createElement("span");
        sep.className = "pin-sep";
        tabsEl.append(sep);
      }
    }
    const isTerm = t.kind === "terminal";
    const page = isTerm ? null : pageFor(t.path);
    const label = isTerm ? t.title || "Terminal" : page ? page.label : t.title || "Casa Brasa";
    const el = document.createElement("div");
    el.className = `tab${t.active ? " active" : ""}${t.pinned ? " pinned" : ""}`;
    el.dataset.id = String(t.id);
    el.setAttribute("role", "tab");
    el.setAttribute("aria-selected", String(t.active));
    el.setAttribute("aria-label", t.pinned ? `${label} (fixada)` : label);

    if (t.loading) {
      const s = document.createElement("span");
      s.className = "spin";
      el.append(s);
    } else {
      const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
      svg.setAttribute("viewBox", "0 0 24 24");
      svg.setAttribute("fill", "none");
      svg.classList.add("ico");
      // icon markup comes from the generated pages.js (local, trusted)
      svg.innerHTML = isTerm ? TERMINAL : page ? page.icon : GLOBE;
      el.append(svg);
    }
    const name = document.createElement("span");
    name.className = "label";
    name.textContent = label;
    el.append(name);

    const x = document.createElement("button");
    x.className = "x";
    x.setAttribute("aria-label", `Fechar ${label}`);
    x.innerHTML = '<svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6 6 18"/></svg>';
    x.addEventListener("pointerdown", (e) => e.stopPropagation());
    x.addEventListener("click", (e) => {
      e.stopPropagation();
      window.desktop.closeTab(t.id);
    });
    el.append(x);
    tabsEl.append(el);
  }
}

window.desktop.onTabs((list) => {
  tabList = list;
  if (!drag) renderTabs();
});
window.desktop.tabsReady();

// click = open, middle click = close, double click = pin, right click = menu,
// drag = reorder (pinned tabs stay at the start)
let drag = null;

tabsEl.addEventListener("pointerdown", (e) => {
  const el = e.target.closest(".tab");
  if (!el || e.button !== 0) return;
  drag = { id: Number(el.dataset.id), el, x: e.clientX, moved: false, to: -1 };
  el.setPointerCapture(e.pointerId);
});

tabsEl.addEventListener("pointermove", (e) => {
  if (!drag) return;
  if (!drag.moved && Math.abs(e.clientX - drag.x) < 5) return;
  drag.moved = true;
  drag.el.classList.add("dragging");
  const els = [...tabsEl.querySelectorAll(".tab")];
  let to = els.length;
  for (let i = 0; i < els.length; i++) {
    const r = els[i].getBoundingClientRect();
    if (e.clientX < r.left + r.width / 2) {
      to = i;
      break;
    }
  }
  drag.to = to;
  const ref = els[to] ?? els[els.length - 1];
  const r = ref.getBoundingClientRect();
  dropMark.style.position = "fixed";
  dropMark.style.left = `${(els[to] ? r.left : r.right) - 2}px`;
  dropMark.style.display = "block";
});

function endDrag(cancel) {
  if (!drag) return;
  const d = drag;
  drag = null;
  dropMark.style.display = "none";
  d.el.classList.remove("dragging");
  if (!d.moved) {
    if (!cancel) window.desktop.activateTab(d.id);
    return;
  }
  const from = tabList.findIndex((t) => t.id === d.id);
  if (!cancel && d.to >= 0 && from >= 0) {
    const to = d.to > from ? d.to - 1 : d.to;
    if (to !== from) window.desktop.moveTab(d.id, to);
  }
  renderTabs();
}

tabsEl.addEventListener("pointerup", () => endDrag(false));
tabsEl.addEventListener("pointercancel", () => endDrag(true));

tabsEl.addEventListener("auxclick", (e) => {
  const el = e.target.closest(".tab");
  if (el && e.button === 1) window.desktop.closeTab(Number(el.dataset.id));
});
tabsEl.addEventListener("dblclick", (e) => {
  const el = e.target.closest(".tab");
  if (el && !e.target.closest(".x")) window.desktop.togglePin(Number(el.dataset.id));
});
tabsEl.addEventListener("contextmenu", (e) => {
  const el = e.target.closest(".tab");
  if (!el) return;
  e.preventDefault();
  window.desktop.tabMenu(Number(el.dataset.id));
});
// mouse wheel over the tabs switches between them
tabsEl.addEventListener(
  "wheel",
  (e) => {
    const i = tabList.findIndex((t) => t.active);
    const next = tabList[i + (e.deltaY > 0 ? 1 : -1)];
    if (next) window.desktop.activateTab(next.id);
  },
  { passive: true },
);

document.getElementById("btnNewTab").addEventListener("click", () => window.desktop.newTab());

// terminal button: click = new terminal, right click = choose shell / Claude Code
document.getElementById("btnTui").addEventListener("click", () => window.desktop.openTui());
const btnTerminal = document.getElementById("btnTerminal");
btnTerminal.addEventListener("click", () => window.desktop.newTerminal());
btnTerminal.addEventListener("contextmenu", (e) => {
  e.preventDefault();
  window.desktop.terminalMenu();
});

// ---------- search / settings buttons
const btnSearch = document.getElementById("btnSearch");
const btnSettings = document.getElementById("btnSettings");

btnSearch.addEventListener("click", () => window.desktop.openPopup("search"));
btnSettings.addEventListener("click", () => window.desktop.openPopup("settings"));

window.desktop.onPopup((m) => {
  btnSearch.setAttribute("aria-expanded", String(m.kind === "search"));
  btnSettings.setAttribute("aria-expanded", String(m.kind === "settings"));
});
window.desktop.onPopupClosed(() => {
  btnSearch.setAttribute("aria-expanded", "false");
  btnSettings.setAttribute("aria-expanded", "false");
});
// keyboard shortcuts (Ctrl+K, Ctrl+T, Ctrl+W, Ctrl+Tab…) live in main.js
