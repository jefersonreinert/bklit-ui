try {
  const t = JSON.parse(new URLSearchParams(location.search).get("theme"));
  if (t) applyThemeVars(t);
} catch {
  // keep the default colours
}
window.desktop.onTheme(applyThemeVars);
