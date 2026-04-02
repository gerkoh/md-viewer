import { isPrimaryModifierPressed } from "./keyboard.mjs";

const THEMES = ["light", "sepia", "dark"];
const THEME_STORAGE_KEY = "md-viewer-theme";
const ZOOM_STORAGE_KEY = "md-viewer-zoom";
const DEFAULT_ZOOM = 1;
const ZOOM_STEP = 0.1;
const MIN_ZOOM = 0.5;
const MAX_ZOOM = 2;

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

function normalizeZoom(value) {
  return Math.round(value * 100) / 100;
}

function getInitialTheme() {
  try {
    const stored = localStorage.getItem(THEME_STORAGE_KEY);
    if (THEMES.includes(stored)) return stored;
  } catch {
    // Ignore localStorage access failures.
  }

  if (window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches) {
    return "dark";
  }
  return "light";
}

function getInitialZoom() {
  try {
    const stored = Number.parseFloat(localStorage.getItem(ZOOM_STORAGE_KEY) ?? "");
    if (Number.isFinite(stored)) return clamp(stored, MIN_ZOOM, MAX_ZOOM);
  } catch {
    // Ignore localStorage access failures.
  }
  return DEFAULT_ZOOM;
}

function isZoomInShortcut(e) {
  if (!isPrimaryModifierPressed(e) || e.altKey) return false;
  return e.key === "+" || e.key === "=" || e.code === "NumpadAdd";
}

function isZoomOutShortcut(e) {
  if (!isPrimaryModifierPressed(e) || e.altKey) return false;
  return e.key === "-" || e.key === "_" || e.code === "NumpadSubtract";
}

function isZoomResetShortcut(e) {
  if (!isPrimaryModifierPressed(e) || e.altKey || e.shiftKey) return false;
  return e.key === "0" || e.code === "Numpad0";
}

/**
 * Manages theme selection and zoom level, persisting both to localStorage.
 *
 * @param {object} options
 * @param {object} options.state - Shared app state (`theme`, `zoom`).
 * @param {HTMLElement} options.themeSwitcher - Container with theme option buttons.
 */
export function createPreferencesController({ state, themeSwitcher }) {
  function applyTheme(theme, persist = false) {
    if (!THEMES.includes(theme)) return;

    state.theme = theme;
    document.documentElement.dataset.theme = theme;

    themeSwitcher.querySelectorAll(".theme-option").forEach((button) => {
      const selected = button.dataset.theme === theme;
      button.classList.toggle("active", selected);
      button.setAttribute("aria-pressed", String(selected));
    });

    if (!persist) return;
    try {
      localStorage.setItem(THEME_STORAGE_KEY, theme);
    } catch {
      // Ignore localStorage access failures.
    }
  }

  function applyZoom(zoom, persist = false) {
    const nextZoom = normalizeZoom(clamp(zoom, MIN_ZOOM, MAX_ZOOM));
    state.zoom = nextZoom;
    document.body.style.zoom = String(nextZoom);

    if (!persist) return;
    try {
      localStorage.setItem(ZOOM_STORAGE_KEY, String(nextZoom));
    } catch {
      // Ignore localStorage access failures.
    }
  }

  function handleThemeClick(e) {
    const button = e.target.closest(".theme-option");
    if (!button) return;
    applyTheme(button.dataset.theme, true);
  }

  function init() {
    applyTheme(getInitialTheme());
    applyZoom(getInitialZoom());
  }

  function handleZoomShortcut(e) {
    if (isZoomInShortcut(e)) {
      e.preventDefault();
      applyZoom(state.zoom + ZOOM_STEP, true);
      return true;
    }
    if (isZoomOutShortcut(e)) {
      e.preventDefault();
      applyZoom(state.zoom - ZOOM_STEP, true);
      return true;
    }
    if (isZoomResetShortcut(e)) {
      e.preventDefault();
      applyZoom(DEFAULT_ZOOM, true);
      return true;
    }
    return false;
  }

  return {
    init,
    handleThemeClick,
    handleZoomShortcut,
  };
}
