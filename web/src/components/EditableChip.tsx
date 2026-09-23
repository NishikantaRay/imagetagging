'use client';

import { useEffect, useRef, useState } from 'react';
import { Swatch } from './primitives';
import { HUE_CHIP, hueFor } from '@/lib/hues';
import { TAXONOMY } from '@/lib/taxonomy';
import type { AttributeId } from '@/lib/types';

export interface Correction {
  /** null means the value was rejected outright. */
  value: string | null;
  display: string | null;
}

/** A value chip that a reviewer can correct in place. Every correction is the
 *  labelled training data the spec's flywheel depends on (§2.7). */
export function EditableChip({
  attribute, label, hex, flagged, confidence, showDetails, corrected, choices, onCorrect,
}: {
  attribute: AttributeId | 'color';
  label: string;
  hex?: string;
  flagged: boolean;
  confidence: number;
  showDetails: boolean;
  corrected: boolean;
  /** Allowed values for a custom field, which has no taxonomy entry. */
  choices?: readonly string[];
  onCorrect: (c: Correction) => void;
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onAway = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('mousedown', onAway);
    window.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onAway);
      window.removeEventListener('keydown', onKey);
    };
  }, [open]);

  const def = attribute === 'color' ? null : TAXONOMY[attribute];
  // Custom fields aren't in the shipped taxonomy, so the caller supplies
  // their allowed values instead.
  const options = def?.values
    ?? (choices ?? []).map((v) => ({
      value: v,
      display: v.split('_').map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join(' '),
    }));
  // Hue encodes which family the value belongs to; state still overrides it,
  // because "corrected" and "uncertain" matter more than category.
  const hue = HUE_CHIP[hueFor(attribute)];

  return (
    <div ref={ref} className="relative inline-block">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        aria-haspopup="listbox"
        title={flagged ? `Low confidence · ${confidence.toFixed(2)} — click to correct` : 'Click to correct'}
        className={`inline-flex items-center gap-2 rounded-full border px-3.5 py-[6px] text-[13px] leading-none transition-colors hover:border-accent focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent ${
          corrected
            ? 'border-ok/50 bg-ok-soft text-ink'
            : flagged
              ? 'border-warn/50 bg-warn-soft text-ink'
              : hue
        }`}
      >
        {hex ? <Swatch hex={hex} size={11} /> : null}
        {label}
        {corrected ? (
          <span aria-label="corrected" className="text-[10px] text-ok">✓</span>
        ) : null}
        {showDetails ? (
          <span className="tnum font-mono text-[10.5px] text-ink-3">{confidence.toFixed(2)}</span>
        ) : null}
      </button>

      {open ? (
        <div
          role="listbox"
          className="absolute left-0 top-[calc(100%+6px)] z-30 max-h-[260px] w-[200px] overflow-y-auto rounded-xl border border-line bg-panel p-1 shadow-xl"
        >
          {options.length > 0 ? (
            options.map((v) => (
              <button
                key={v.value}
                type="button"
                role="option"
                aria-selected={v.display === label}
                onClick={() => { onCorrect({ value: v.value, display: v.display }); setOpen(false); }}
                className={`block w-full rounded-lg px-2.5 py-1.5 text-left text-[12.5px] transition-colors hover:bg-raised focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent ${
                  v.display === label ? 'font-medium text-accent' : 'text-ink-2'
                }`}
              >
                {v.display}
              </button>
            ))
          ) : (
            <p className="px-2.5 py-2 text-[12px] text-ink-3">
              {attribute === 'color'
                ? 'Colour is measured from pixels, so it has no preset list.'
                : 'This field has no allowed values yet.'}
            </p>
          )}
          <button
            type="button"
            onClick={() => { onCorrect({ value: null, display: null }); setOpen(false); }}
            className="mt-1 block w-full rounded-lg border-t border-line px-2.5 py-1.5 text-left text-[12.5px] text-danger transition-colors hover:bg-danger-soft focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent"
          >
            Reject this value
          </button>
        </div>
      ) : null}
    </div>
  );
}
