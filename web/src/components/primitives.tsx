import type { ReactNode } from 'react';
import type { Status } from '@/lib/types';

/* Status is the page's core signal, so it gets one shared definition:
   color, label, and the stripe that encodes it in form as well as text. */
export const STATUS_META: Record<Status, {
  label: string; pill: string; stripe: string; bar: string;
}> = {
  auto_accept: {
    label: 'Auto-accept',
    pill: 'bg-ok-soft text-ok',
    stripe: 'bg-ok',
    bar: 'var(--color-ok)',
  },
  needs_review: {
    label: 'Needs review',
    pill: 'bg-warn-soft text-warn',
    stripe: 'bg-warn',
    bar: 'var(--color-warn)',
  },
  abstain: {
    label: 'Abstain',
    pill: 'bg-mute-soft text-mute',
    stripe: 'bg-mute',
    bar: 'var(--color-mute)',
  },
};

export function StatusPill({ status }: { status: Status }) {
  const meta = STATUS_META[status];
  return (
    <span className={`inline-block whitespace-nowrap rounded px-1.5 py-0.5 text-[11px] font-medium ${meta.pill}`}>
      {meta.label}
    </span>
  );
}

/** Confidence as a meter. Color comes from status, so it can never disagree
 *  with the pill (thresholds are per-attribute, not a fixed cutoff). */
export function ConfidenceMeter({ value, status }: { value: number; status: Status }) {
  return (
    <div className="flex items-center gap-2.5">
      <div className="h-1 w-full min-w-[52px] overflow-hidden rounded-full bg-line">
        <div
          className="h-full rounded-full transition-[width] duration-300"
          style={{ width: `${Math.round(value * 100)}%`, background: STATUS_META[status].bar }}
        />
      </div>
      <span className="tnum w-[30px] shrink-0 text-right font-mono text-[12px] text-ink-2">
        {value.toFixed(2)}
      </span>
    </div>
  );
}

export function Swatch({ hex, size = 12 }: { hex: string; size?: number }) {
  return (
    <span
      aria-hidden
      className="inline-block shrink-0 rounded-[2px] ring-1 ring-inset ring-black/15"
      style={{ background: hex, width: size, height: size }}
    />
  );
}

/** Small caps label used for section eyebrows and stat keys. */
export function Eyebrow({ children, className = '' }: { children: ReactNode; className?: string }) {
  return (
    <span className={`text-[10.5px] font-medium uppercase tracking-[0.09em] text-ink-3 ${className}`}>
      {children}
    </span>
  );
}
