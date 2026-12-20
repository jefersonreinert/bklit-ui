// Casa Brasa mark (24x24 viewBox) — same path as apps/dashboard/app/icon.svg
window.LOGO_PATH =
  "M11.503.131 1.891 5.678a.84.84 0 0 0-.42.726v11.188c0 .3.162.575.42.724l9.609 5.55a1 1 0 0 0 .998 0l9.61-5.55a.84.84 0 0 0 .42-.724V6.404a.84.84 0 0 0-.42-.726L12.497.131a1.01 1.01 0 0 0-.996 0M2.657 6.338h18.55c.263 0 .43.287.297.515L12.23 22.918c-.062.107-.229.064-.229-.06V12.335a.59.59 0 0 0-.295-.51l-9.11-5.257c-.109-.063-.064-.23.061-.23";

// Ember colours: brighter on dark, deeper on light backgrounds
window.emberColors = (themeName) =>
  themeName === "dark" ? ["#f97316", "#fbbf24"] : ["#ea580c", "#f59e0b"];

/** Applies a theme object (from main) to the page's CSS variables. */
window.applyThemeVars = (t) => {
  const s = document.documentElement.style;
  const [e1, e2] = window.emberColors(t.name);
  s.setProperty("--bg", t.bg || t.bgHex);
  s.setProperty("--fg", t.fg || t.fgHex);
  s.setProperty("--muted", t.muted || t.fgHex);
  s.setProperty("--border", t.border || "transparent");
  s.setProperty("--ember1", e1);
  s.setProperty("--ember2", e2);
};

document.addEventListener("DOMContentLoaded", () => {
  for (const p of document.querySelectorAll("path[data-logo]")) {
    p.setAttribute("d", window.LOGO_PATH);
  }
});
