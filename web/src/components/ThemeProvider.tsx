'use client';

import {
  createContext, useCallback, useContext, useEffect, useMemo, useState,
  type ReactNode,
} from 'react';

/** Three states, not two: an explicit choice, or "system" which follows the OS. */
export type ThemeChoice = 'light' | 'dark' | 'system';
export type ResolvedTheme = 'light' | 'dark';

export const THEME_KEY = 'ce-theme';

interface ThemeContextValue {
  choice: ThemeChoice;
  resolved: ResolvedTheme;
  setChoice: (c: ThemeChoice) => void;
  /** Cycles light → dark → system, matching the visible control. */
  cycle: () => void;
}

const ThemeContext = createContext<ThemeContextValue | null>(null);

function readStored(): ThemeChoice {
  try {
    const v = localStorage.getItem(THEME_KEY);
    if (v === 'light' || v === 'dark' || v === 'system') return v;
  } catch {
    // Private mode or blocked storage — fall back to following the OS.
  }
  return 'system';
}

const systemPrefersDark = (): boolean =>
  typeof window !== 'undefined'
  && window.matchMedia('(prefers-color-scheme: dark)').matches;

/** Stamp the root so CSS can resolve tokens. "system" stamps nothing, letting
 *  the prefers-color-scheme media query decide. */
function apply(choice: ThemeChoice): void {
  const root = document.documentElement;
  if (choice === 'system') root.removeAttribute('data-theme');
  else root.setAttribute('data-theme', choice);
  // Keeps form controls, scrollbars and caret in the right theme.
  root.style.colorScheme = choice === 'system'
    ? (systemPrefersDark() ? 'dark' : 'light')
    : choice;
}

export function ThemeProvider({ children }: { children: ReactNode }) {
  // Start from 'system' so server and first client render agree; the real
  // choice is read in an effect, while the pre-paint script prevents a flash.
  const [choice, setChoiceState] = useState<ThemeChoice>('system');
  const [systemDark, setSystemDark] = useState(false);

  useEffect(() => {
    setChoiceState(readStored());
    setSystemDark(systemPrefersDark());
  }, []);

  // Track OS changes so "system" stays live without a reload.
  useEffect(() => {
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const onChange = (e: MediaQueryListEvent) => setSystemDark(e.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  useEffect(() => { apply(choice); }, [choice, systemDark]);

  // Another tab changing the theme should update this one too.
  useEffect(() => {
    const onStorage = (e: StorageEvent) => {
      if (e.key === THEME_KEY) setChoiceState(readStored());
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, []);

  const setChoice = useCallback((c: ThemeChoice) => {
    setChoiceState(c);
    try {
      localStorage.setItem(THEME_KEY, c);
    } catch {
      // Not fatal — the choice still applies for this page view.
    }
  }, []);

  const cycle = useCallback(() => {
    setChoice(choice === 'light' ? 'dark' : choice === 'dark' ? 'system' : 'light');
  }, [choice, setChoice]);

  const value = useMemo<ThemeContextValue>(() => ({
    choice,
    resolved: choice === 'system' ? (systemDark ? 'dark' : 'light') : choice,
    setChoice,
    cycle,
  }), [choice, systemDark, setChoice, cycle]);

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

export function useTheme(): ThemeContextValue {
  const ctx = useContext(ThemeContext);
  if (!ctx) throw new Error('useTheme must be used inside ThemeProvider');
  return ctx;
}

/** Runs before first paint, so a stored choice never flashes the other theme.
 *  Inlined in <head> and deliberately tiny. */
export const THEME_SCRIPT = `(function(){try{var c=localStorage.getItem('${THEME_KEY}');var d=window.matchMedia('(prefers-color-scheme: dark)').matches;if(c==='light'||c==='dark'){document.documentElement.setAttribute('data-theme',c);document.documentElement.style.colorScheme=c;}else{document.documentElement.style.colorScheme=d?'dark':'light';}}catch(e){}})();`;
