'use client';

import type { FieldDef, UserSchema } from './apiClient';

/** Field sets for signed-out users. Kept in the browser so the demo is fully
 *  configurable without an account, then pushed to the server on sign-in. */
const KEY = 'ce-schema';

interface Stored { fields: FieldDef[]; prompt: string | null }

export function readLocalSchema(): Stored | null {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Stored;
    return Array.isArray(parsed.fields) ? parsed : null;
  } catch {
    return null;
  }
}

export function writeLocalSchema(fields: FieldDef[], prompt: string | null): void {
  try {
    localStorage.setItem(KEY, JSON.stringify({ fields, prompt }));
  } catch {
    // Storage blocked — the edits still apply for this session.
  }
}

export function clearLocalSchema(): void {
  try {
    localStorage.removeItem(KEY);
  } catch {
    /* ignore */
  }
}

/** Merge a locally-edited set over whatever the server returns, so work done
 *  before signing in is not silently lost. */
export function mergeLocalInto(server: UserSchema): UserSchema {
  const local = readLocalSchema();
  if (!local) return server;
  return { ...server, fields: local.fields, prompt: local.prompt };
}
