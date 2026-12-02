/** Light (default) / dark theme; preserves a user-selected preference. */
// v2 resets stale pre-refresh dark preferences once so the redesigned light UI is visible.
const STORAGE_KEY = "easygame-theme-v2";

export function currentTheme() {
  try {
    const stored = localStorage.getItem(STORAGE_KEY);
    if (stored === "light" || stored === "dark") return stored;
  } catch { /* ignore */ }
  return "light";
}

export function applyTheme(theme) {
  const next = theme === "light" ? "light" : "dark";
  document.documentElement.setAttribute("data-theme", next);
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute("content", next === "light" ? "#f6f7fc" : "#0a0d18");
  return next;
}

export function setTheme(theme) {
  const next = applyTheme(theme);
  try { localStorage.setItem(STORAGE_KEY, next); } catch { /* ignore */ }
  return next;
}

export function toggleTheme() {
  return setTheme(currentTheme() === "dark" ? "light" : "dark");
}

export function initTheme() {
  applyTheme(currentTheme());
}
