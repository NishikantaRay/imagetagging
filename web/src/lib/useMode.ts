'use client';

import { useCallback, useEffect, useState } from 'react';

/** 'demo' runs the deterministic local engine; 'real' calls a provider with
 *  the user's own key. Persisted so the console opens where they left off. */
export type RunMode = 'demo' | 'real';

const KEY = 'ce-mode';

function read(): RunMode {
  try {
    return localStorage.getItem(KEY) === 'real' ? 'real' : 'demo';
  } catch {
    return 'demo';
  }
}

export function useMode() {
  const [mode, setModeState] = useState<RunMode>('demo');
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    setModeState(read());
    setLoaded(true);
  }, []);

  const setMode = useCallback((m: RunMode) => {
    setModeState(m);
    try {
      localStorage.setItem(KEY, m);
    } catch {
      // Not fatal — the mode still applies for this session.
    }
  }, []);

  return { mode, setMode, loaded };
}

/** Read the mode once, outside React (e.g. from a landing-page link handler). */
export function setStoredMode(m: RunMode): void {
  try {
    localStorage.setItem(KEY, m);
  } catch {
    /* ignore */
  }
}
