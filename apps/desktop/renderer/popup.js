// Overlay with the quick search and the settings dropdown.
const $ = (id) => document.getElementById(id);
const searchEl = $("search");
const settingsEl = $("settings");
const backdrop = $("backdrop");
const q = $("q");
const results = $("results");

let kind = null;
let state = {};
let items = [];
let active = 0;

const close = () => window.desktop.closePopup();
const act = (a) => window.desktop.action(a);

// ---------- shared

backdrop.addEventListener("mousedown", close);
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape") {
    e.preventDefault();
    close();
  }
});

window.desktop.onTheme(applyThemeVars);
window.desktop.getTheme().then(applyThemeVars);

window.desktop.onPopup((msg) => {
  kind = msg.kind;
  state = msg.state;
  searchEl.hidden = kind !== "search";
  settingsEl.hidden = kind !== "settings";
  backdrop.classList.toggle("dim", kind === "search");
  backdrop.classList.toggle("search", kind === "search");
  // restart the open animation
  for (const el of [searchEl, settingsEl]) {
    el.style.animation = "none";
    void el.offsetWidth;
    el.style.animation = "";
  }
  if (kind === "search") openSearch();
  if (kind === "settings") renderSettings();
});

window.desktop.onPopupState((s) => {
  state = s;
  if (kind === "settings") renderSettings();
});

// ---------- search

const norm = (s) =>
  s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

const GO = '<span class="go">Abrir <kbd>↵</kbd></span>';

/** Writes text into el, wrapping the first match of any term in <mark>. */
function highlight(el, text, terms) {
  const chars = [...text];
  const flat = chars.map((c) => norm(c));
  if (!terms.length || flat.some((c) => c.length !== 1)) {
    el.textContent = text;
    return;
  }
  const hay = flat.join("");
  let start = -1;
  let len = 0;
  for (const t of terms) {
    const i = hay.indexOf(t);
    if (i !== -1 && (start === -1 || i < start)) {
      start = i;
      len = t.length;
    }
  }
  if (start === -1) {
    el.textContent = text;
    return;
  }
  const mark = document.createElement("mark");
  mark.textContent = chars.slice(start, start + len).join("");
  el.append(chars.slice(0, start).join(""), mark, chars.slice(start + len).join(""));
}

// Fallback icons (24x24, stroke) for entries without one from the dashboard
const STROKE = 'stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" fill="none"';
const FALLBACK = {
  page: `<path d="M6 2.75h8l4 4v14.5H6z" ${STROKE}/><path d="M14 2.75v4h4" ${STROKE}/>`,
  reload: `<path d="M20.25 12a8.25 8.25 0 1 1-2.6-6l2.6 2.25M20.25 3.75v4.5h-4.5" ${STROKE}/>`,
};
const actionIcons = window.ACTION_ICONS || {};

function allItems() {
  const pages = window.DASHBOARD_PAGES.map((p) => ({
    group: "Páginas",
    title: p.label,
    desc: p.description,
    icon: p.icon || FALLBACK.page,
    run: () => act({ type: "navigate", href: p.href }),
  }));
  const actions = [
    ["dark", "Tema escuro"],
    ["beige", "Tema bege"],
    ["light", "Tema claro"],
  ].map(([name, title]) => ({
    group: "Ações",
    title,
    desc: "Trocar o tema do app",
    icon: actionIcons[name] || FALLBACK.page,
    run: () => act({ type: "theme", name, close: true }),
  }));
  actions.push({
    group: "Ações",
    title: "Recarregar",
    desc: "Recarrega a página atual (F5)",
    icon: FALLBACK.reload,
    run: () => act({ type: "reload" }),
  });
  return [...pages, ...actions];
}

/** Icon markup comes from our own generated pages.js (dashboard icon set). */
function iconTile(markup) {
  const tile = document.createElement("span");
  tile.className = "tile";
  tile.innerHTML = `<svg viewBox="0 0 24 24" fill="none" aria-hidden="true">${markup}</svg>`;
  return tile;
}

function openSearch() {
  q.value = "";
  renderResults();
  requestAnimationFrame(() => q.focus());
}

function renderResults() {
  const terms = norm(q.value.trim()).split(/\s+/).filter(Boolean);
  items = allItems().filter((it) => {
    const hay = norm(`${it.title} ${it.desc}`);
    return terms.every((t) => hay.includes(t));
  });
  // titles that start with the query first
  if (terms.length) {
    items.sort((a, b) => norm(b.title).startsWith(terms[0]) - norm(a.title).startsWith(terms[0]));
    // keep each group together, in the order its best match appears
    const order = [...new Set(items.map((it) => it.group))];
    items.sort((a, b) => order.indexOf(a.group) - order.indexOf(b.group));
  }
  active = 0;
  results.replaceChildren();
  $("clear").hidden = !q.value;
  $("count").textContent =
    items.length === 1 ? "1 resultado" : `${items.length} resultados`;
  if (!items.length) {
    const empty = document.createElement("div");
    empty.className = "empty";
    empty.innerHTML =
      '<svg class="i" viewBox="0 0 24 24"><circle cx="11" cy="11" r="7"/><path d="m20 20-4-4M8.5 8.5l5 5M13.5 8.5l-5 5"/></svg>';
    const msg = document.createElement("div");
    msg.textContent = `Nada encontrado para “${q.value.trim()}”`;
    empty.append(msg);
    results.append(empty);
    return;
  }
  let lastGroup = null;
  items.forEach((it, i) => {
    if (it.group !== lastGroup) {
      lastGroup = it.group;
      const g = document.createElement("div");
      g.className = "group";
      g.textContent = it.group;
      results.append(g);
    }
    const row = document.createElement("div");
    row.className = "item";
    row.setAttribute("role", "option");
    row.dataset.index = String(i);
    const txt = document.createElement("div");
    txt.className = "txt";
    const t = document.createElement("div");
    t.className = "t";
    highlight(t, it.title, terms);
    const d = document.createElement("div");
    d.className = "d";
    d.textContent = it.desc;
    txt.append(t, d);
    row.append(iconTile(it.icon), txt);
    row.insertAdjacentHTML("beforeend", GO);
    row.addEventListener("mousemove", () => setActive(i));
    row.addEventListener("click", () => it.run());
    results.append(row);
  });
  setActive(0);
}

function setActive(i) {
  active = i;
  for (const el of results.querySelectorAll(".item")) {
    el.classList.toggle("active", Number(el.dataset.index) === i);
  }
  results.querySelector(".item.active")?.scrollIntoView({ block: "nearest" });
}

q.addEventListener("input", renderResults);
$("clear").addEventListener("click", () => {
  q.value = "";
  renderResults();
  q.focus();
});
q.addEventListener("keydown", (e) => {
  if (e.key === "ArrowDown") {
    e.preventDefault();
    if (items.length) setActive((active + 1) % items.length);
  } else if (e.key === "ArrowUp") {
    e.preventDefault();
    if (items.length) setActive((active - 1 + items.length) % items.length);
  } else if (e.key === "Enter") {
    e.preventDefault();
    items[active]?.run();
  }
});

// ---------- settings

function renderSettings() {
  settingsEl.style.right = `${state.anchorRight ?? 8}px`;
  for (const b of $("themes").querySelectorAll("button")) {
    b.setAttribute("aria-pressed", String(b.dataset.theme === state.themeName));
  }
  $("zoomVal").textContent = `${Math.round((state.zoom || 1) * 100)}%`;
  $("swIcon").classList.toggle("on", !!state.animateIcon);
  $("swLogin").classList.toggle("on", !!state.openAtLogin);
  $("toggleLogin").disabled = !state.canOpenAtLogin;
  $("toggleLogin").style.opacity = state.canOpenAtLogin ? "" : ".5";
  $("loginHint").textContent = state.canOpenAtLogin ? "" : "Disponível no app instalado";
  $("about").textContent = `Casa Brasa ${state.version || ""} · ${state.url || ""}`;
}

for (const b of $("themes").querySelectorAll("button")) {
  b.addEventListener("click", () => act({ type: "theme", name: b.dataset.theme }));
}
$("zoomIn").addEventListener("click", () => act({ type: "zoom", step: 1 }));
$("zoomOut").addEventListener("click", () => act({ type: "zoom", step: -1 }));
$("toggleIcon").addEventListener("click", () => act({ type: "toggle-icon" }));
$("toggleLogin").addEventListener("click", () => act({ type: "toggle-login" }));
for (const b of settingsEl.querySelectorAll("[data-action]")) {
  b.addEventListener("click", () => act({ type: b.dataset.action }));
}
