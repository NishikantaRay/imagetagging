'use client';

import { PANES, type Pane } from './ContentStudio';
import { BAND_META, bandOf, type Readiness, type Section } from '@/lib/readiness';
import type { Product } from '@/lib/types';

/** Product name, what it is, and how far it is from publishable, before
 *  any of the detail below it. */
export function ProductHeader({ product, readiness, onJump }: {
  product: Product;
  readiness: Readiness;
  onJump: (pane: Pane) => void;
}) {
  const band = BAND_META[bandOf(readiness.score)];
  const garments = product.garments.map((g) => g.label).join(' + ') || 'No garment found';
  return (
    <header className="mb-6 flex flex-col gap-4 border-b border-line pb-5 sm:flex-row sm:items-end sm:justify-between">
      <div className="min-w-0">
        <p className="font-mono text-[11px] uppercase tracking-[0.08em] text-ink-3">
          SKU · {product.imageIds.length} photo{product.imageIds.length === 1 ? '' : 's'}
        </p>
        <h1 className="mt-1 truncate font-serif text-[30px] leading-[1.1] tracking-[-0.01em]" title={product.name}>
          {product.name}
        </h1>
        <p className="mt-1 text-[13px] text-ink-2">{garments}</p>
      </div>

      <div className="w-full sm:w-[300px]">
        <div className="flex items-baseline justify-between">
          <span className={`text-[12px] font-medium ${band.text}`}>{band.label}</span>
          <span className="tnum font-mono text-[20px] font-medium">{readiness.score}<span className="text-[12px] text-ink-3">%</span></span>
        </div>
        <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-line"
          role="meter" aria-valuemin={0} aria-valuemax={100} aria-valuenow={readiness.score} aria-label="Ready to publish">
          <div className={`h-full rounded-full ${band.bar} transition-[width] duration-300`} style={{ width: `${readiness.score}%` }} />
        </div>
        <ul className="mt-2.5 flex flex-wrap gap-1">
          {PANES.map((p) => {
            const st = readiness.sections[p.id as Section];
            const done = st.total > 0 && st.done === st.total;
            return (
              <li key={p.id}>
                <button type="button" onClick={() => onJump(p.id)}
                  title={`${p.label}: ${st.done} of ${st.total} ${p.id === 'tags' ? 'settled' : 'approved'}`}
                  className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10.5px] transition-colors focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent ${
                    done ? 'bg-ok-soft text-ok' : 'bg-raised text-ink-3 hover:text-ink'}`}>
                  <span aria-hidden>{done ? '✓' : '○'}</span>{p.label}
                </button>
              </li>
            );
          })}
        </ul>
      </div>
    </header>
  );
}

/** Tabs that carry their own state, so the one needing attention stands out. */
export function PaneTabs({ pane, readiness, onPane }: {
  pane: Pane;
  readiness: Readiness;
  onPane: (p: Pane) => void;
}) {
  return (
    <div role="tablist" aria-label="Product views"
      className="-mx-1 mb-5 flex gap-0.5 overflow-x-auto border-b border-line px-1">
      {PANES.map((p) => {
        const st = readiness.sections[p.id as Section];
        const active = pane === p.id;
        const done = st.total > 0 && st.done === st.total;
        const badge = p.id === 'tags'
          ? (readiness.pendingTags ? { text: `${readiness.pendingTags} to review`, cls: 'bg-warn-soft text-warn' } : null)
          : done ? { text: '✓', cls: 'bg-ok-soft text-ok' }
            : st.done ? { text: `${st.done}/${st.total}`, cls: 'bg-raised text-ink-3' } : null;
        return (
          <button key={p.id} type="button" role="tab" aria-selected={active}
            onClick={() => onPane(p.id)}
            className={`-mb-px flex shrink-0 items-center gap-1.5 border-b-2 px-3 py-2.5 text-[12.5px] transition-colors focus-visible:outline-2 focus-visible:outline-accent ${
              active ? 'border-accent font-medium text-ink' : 'border-transparent text-ink-3 hover:text-ink'}`}>
            {p.label}
            {badge ? <span className={`tnum rounded-full px-1.5 py-px font-mono text-[10px] ${badge.cls}`}>{badge.text}</span> : null}
          </button>
        );
      })}
    </div>
  );
}
