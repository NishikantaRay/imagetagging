'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { deleteSet, listSets, renameSet, type SaveTo, type SetListing } from '@/lib/apiClient';

const when = (iso: string) =>
  new Date(iso).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });

/** Every saved result set, so a user can keep several catalogues or batches
 *  apart and come back to any of them later. */
export function SetsPanel({ onOpen, onClose }: {
  onOpen: (id: string) => void;
  onClose: () => void;
}) {
  const [sets, setSets] = useState<SetListing[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState<string | null>(null);
  const [draft, setDraft] = useState('');
  /** Set by Escape, so the blur that follows closing the input doesn't save. */
  const cancelled = useRef(false);

  const reload = useCallback(async () => {
    try {
      setSets(await listSets());
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load your sets.');
    }
  }, []);
  useEffect(() => { void reload(); }, [reload]);

  const commitRename = async (id: string, current: string) => {
    const name = draft.trim();
    setEditing(null);
    if (cancelled.current) { cancelled.current = false; return; }
    if (!name || name === current) return;
    try {
      await renameSet(id, name);
      setError(null);
      await reload();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not rename that set.');
    }
  };

  const remove = async (s: SetListing) => {
    if (!window.confirm(`Delete "${s.name}"? Its ${s.product_count} products, corrections and images are removed for good.`)) return;
    try {
      await deleteSet(s.id);
      await reload();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not delete that set.');
    }
  };

  return (
    <div className="mx-auto max-w-[760px]">
      <div className="mb-5 flex items-center gap-3">
        <h1 className="font-serif text-[28px] leading-tight">Saved sets</h1>
        <button
          type="button" onClick={onClose}
          className="ml-auto rounded-full border border-line px-3 py-1.5 text-[11.5px] text-ink-2 transition-colors hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
        >
          New upload
        </button>
      </div>

      {error ? (
        <p role="status" className="mb-4 rounded-xl border border-warn/40 bg-warn-soft px-4 py-2.5 text-[12.5px] text-warn">
          {error}
        </p>
      ) : null}

      {sets === null && !error ? (
        <p className="py-10 text-center text-[13px] text-ink-3">Loading…</p>
      ) : null}

      {sets?.length === 0 ? (
        <p className="rounded-xl border border-dashed border-line px-4 py-10 text-center text-[13px] text-ink-3">
          No saved sets yet. Tag some photos while signed in and they are saved here.
        </p>
      ) : null}

      {sets && sets.length > 0 ? (
        <ul className="flex flex-col divide-y divide-line overflow-hidden rounded-2xl border border-line bg-panel">
          {sets.map((s) => (
            <li key={s.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3">
              <div className="min-w-0 flex-1">
                {editing === s.id ? (
                  <input
                    autoFocus value={draft} maxLength={120}
                    aria-label="Set name"
                    onChange={(e) => setDraft(e.target.value)}
                    // Saving happens on blur only; Enter blurs, so it can't save twice.
                    onBlur={() => void commitRename(s.id, s.name)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') e.currentTarget.blur();
                      if (e.key === 'Escape') { cancelled.current = true; e.currentTarget.blur(); }
                    }}
                    className="w-full rounded-lg border border-accent bg-raised px-2 py-1 text-[13.5px] outline-none"
                  />
                ) : (
                  <button
                    type="button" onClick={() => onOpen(s.id)}
                    className="block max-w-full truncate text-left text-[13.5px] font-medium text-ink hover:text-accent focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
                  >
                    {s.name}
                  </button>
                )}
                <p className="mt-0.5 text-[11.5px] text-ink-3">
                  {s.product_count} product{s.product_count === 1 ? '' : 's'} · {s.image_count} image{s.image_count === 1 ? '' : 's'} · updated {when(s.updated_at)}
                </p>
              </div>

              <div className="text-right">
                <div className="tnum font-mono text-[13px] font-medium">{s.summary.coverage_pct}%</div>
                <div className="text-[10px] uppercase tracking-[0.07em] text-ink-3">auto-accepted</div>
              </div>

              <div className="flex items-center gap-1.5">
                <button
                  type="button" onClick={() => onOpen(s.id)}
                  className="rounded-lg bg-accent px-2.5 py-1.5 text-[11.5px] font-medium text-accent-ink transition-opacity hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
                >
                  Open
                </button>
                <button
                  type="button" onClick={() => { setEditing(s.id); setDraft(s.name); }}
                  className="rounded-lg border border-line px-2.5 py-1.5 text-[11.5px] text-ink-2 transition-colors hover:bg-raised focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
                >
                  Rename
                </button>
                <button
                  type="button" onClick={() => void remove(s)}
                  aria-label={`Delete ${s.name}`}
                  className="rounded-lg border border-line px-2.5 py-1.5 text-[11.5px] text-danger transition-colors hover:bg-raised focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
                >
                  Delete
                </button>
              </div>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}

/** Choose where a signed-in run is saved: a new set, or one that exists. */
export function SaveToPicker({ value, onChange }: {
  value: SaveTo;
  onChange: (v: SaveTo) => void;
}) {
  const [sets, setSets] = useState<SetListing[]>([]);
  useEffect(() => {
    listSets().then(setSets).catch(() => setSets([]));
  }, []);

  return (
    <div className="mt-6 flex flex-wrap items-center gap-2 rounded-xl border border-line bg-raised/60 px-3 py-2.5">
      <label htmlFor="save-to" className="text-[12px] text-ink-2">Save to</label>
      <select
        id="save-to"
        value={value.kind === 'existing' ? value.id : ''}
        onChange={(e) => onChange(e.target.value ? { kind: 'existing', id: e.target.value } : { kind: 'new', name: '' })}
        className="rounded-lg border border-line bg-panel px-2 py-1 text-[12.5px] text-ink focus-visible:outline-2 focus-visible:outline-accent"
      >
        <option value="">New set</option>
        {sets.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
        {value.kind === 'existing' && !sets.some((s) => s.id === value.id) ? (
          <option value={value.id}>Current set</option>
        ) : null}
      </select>
      {value.kind === 'new' ? (
        <input
          value={value.name} maxLength={120}
          onChange={(e) => onChange({ kind: 'new', name: e.target.value })}
          placeholder="Name it, e.g. AW24 dresses"
          aria-label="New set name"
          className="min-w-0 flex-1 rounded-lg border border-line bg-panel px-2 py-1 text-[12.5px] text-ink placeholder:text-ink-3 focus-visible:outline-2 focus-visible:outline-accent"
        />
      ) : null}
    </div>
  );
}
