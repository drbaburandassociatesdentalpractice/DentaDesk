import { useCallback, useEffect, useState } from 'react';

export type AppTheme = 'light' | 'bw';

export const THEME_STORAGE_KEY = 'dentadesk_theme';

export function readStoredTheme(): AppTheme {
  try {
    if (typeof localStorage === 'undefined') return 'light';
    return localStorage.getItem(THEME_STORAGE_KEY) === 'bw' ? 'bw' : 'light';
  } catch {
    return 'light';
  }
}

export function applyDocumentTheme(theme: AppTheme): void {
  if (typeof document === 'undefined') return;
  document.documentElement.setAttribute('data-theme', theme);
  const metaTheme = document.querySelector('meta[name="theme-color"]');
  if (metaTheme) {
    metaTheme.setAttribute('content', theme === 'bw' ? '#0a0a0a' : '#173782');
  }
}

export function useTheme() {
  const [theme, setThemeState] = useState<AppTheme>(() => readStoredTheme());

  useEffect(() => {
    applyDocumentTheme(theme);
    try {
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem(THEME_STORAGE_KEY, theme);
      }
    } catch {
      // Ignore storage restrictions
    }
  }, [theme]);

  const toggleTheme = useCallback(() => {
    setThemeState((prev) => (prev === 'bw' ? 'light' : 'bw'));
  }, []);

  return {
    theme,
    isBw: theme === 'bw',
    setTheme: setThemeState,
    toggleTheme,
  };
}
