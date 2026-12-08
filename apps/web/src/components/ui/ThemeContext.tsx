'use client';

import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';

export type ThemeSurfaceMode = 'calm' | 'liquid';

export const QUEUE_COUNT_EVENT = 'trxverified:queue-count';

interface ThemeContextValue {
  mode: ThemeSurfaceMode;
  isLiquid: boolean;
  calmDark: boolean;
  setMode: (next: ThemeSurfaceMode) => void;
  toggleMode: () => void;
  toggleCalmDark: () => void;
}

const ThemeContext = createContext<ThemeContextValue>({
  mode: 'liquid',
  isLiquid: true,
  calmDark: true,
  setMode: () => {},
  toggleMode: () => {},
  toggleCalmDark: () => {},
});

function applyRootClasses(mode: ThemeSurfaceMode, calmDark: boolean) {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  if (mode === 'liquid') {
    root.classList.add('liquid-scope', 'dark');
  } else {
    root.classList.remove('liquid-scope');
    root.classList.toggle('dark', calmDark);
  }
}

export function ThemeModeProvider({ children }: { children: ReactNode }) {
  const [mode, setModeState] = useState<ThemeSurfaceMode>('liquid');
  const [calmDark, setCalmDark] = useState(true);

  useEffect(() => {
    const savedMode = window.localStorage.getItem('trxverified_theme_mode');
    const initialMode: ThemeSurfaceMode =
      savedMode === 'calm' || savedMode === 'liquid' ? savedMode : 'liquid';

    const savedCalm = window.localStorage.getItem('trxverified_theme');
    const initialCalmDark = savedCalm ? savedCalm === 'dark' : true;

    setModeState(initialMode);
    setCalmDark(initialCalmDark);
    applyRootClasses(initialMode, initialCalmDark);
  }, []);

  const setMode = (next: ThemeSurfaceMode) => {
    setModeState(next);
    if (typeof window !== 'undefined') {
      window.localStorage.setItem('trxverified_theme_mode', next);
    }
    applyRootClasses(next, calmDark);
  };

  const toggleMode = () => {
    setMode(mode === 'liquid' ? 'calm' : 'liquid');
  };

  const toggleCalmDark = () => {
    const next = !calmDark;
    setCalmDark(next);
    if (typeof window !== 'undefined') {
      window.localStorage.setItem('trxverified_theme', next ? 'dark' : 'light');
    }
    applyRootClasses(mode, next);
  };

  return (
    <ThemeContext.Provider
      value={{
        mode,
        isLiquid: mode === 'liquid',
        calmDark,
        setMode,
        toggleMode,
        toggleCalmDark,
      }}
    >
      {children}
    </ThemeContext.Provider>
  );
}

/**
 * Reads active Calm/Liquid mode safely even when a page renders standalone (e.g. SSR tests).
 */
export function useThemeMode(): ThemeContextValue {
  const ctx = useContext(ThemeContext);
  const [standaloneLiquid, setStandaloneLiquid] = useState(true);

  useEffect(() => {
    const saved = window.localStorage.getItem('trxverified_theme_mode');
    setStandaloneLiquid(saved !== 'calm');
    const observer = new MutationObserver(() => {
      setStandaloneLiquid(document.documentElement.classList.contains('liquid-scope'));
    });
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });
    return () => observer.disconnect();
  }, []);

  return {
    ...ctx,
    isLiquid: ctx.mode === 'liquid' && standaloneLiquid,
  };
}
