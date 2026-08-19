// ============================================================================
// theme.js — light/dark mode toggle, shared across every page.
// Mirrors the pattern used on alienweb.in: an explicit choice is stored in
// localStorage and stamped as `data-theme` on <html>; with no explicit
// choice, `prefers-color-scheme` (handled in CSS) takes over.
// ============================================================================

const THEME_STORAGE_KEY = 'aw_social_theme';

function applyStoredTheme() {
  const stored = localStorage.getItem(THEME_STORAGE_KEY);
  if (stored === 'light' || stored === 'dark') {
    document.documentElement.setAttribute('data-theme', stored);
  }
}

export function initThemeToggle() {
  applyStoredTheme();

  const toggleButtons = document.querySelectorAll('[data-theme-toggle]');
  toggleButtons.forEach((btn) => {
    btn.addEventListener('click', () => {
      const current = document.documentElement.getAttribute('data-theme');
      const isDark =
        current === 'dark' ||
        (!current && window.matchMedia('(prefers-color-scheme: dark)').matches);
      const next = isDark ? 'light' : 'dark';
      document.documentElement.setAttribute('data-theme', next);
      localStorage.setItem(THEME_STORAGE_KEY, next);
    });
  });
}

// Apply immediately on import so there's no flash of the wrong theme.
applyStoredTheme();
