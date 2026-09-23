'use client';

/* eslint-disable @next/next/no-img-element -- blob: object URLs can't use next/image */
import type { Product, UploadItem } from '@/lib/types';

/** Batch view: every product in the upload, with the numbers a reviewer
 *  triages on — coverage, and how many values still need a human. */
export function ProductGrid({ products, items, onOpen }: {
  products: readonly Product[];
  items: readonly UploadItem[];
  onOpen: (id: string) => void;
}) {
  return (
    <ul className="grid grid-cols-[repeat(auto-fill,minmax(212px,1fr))] items-stretch gap-3">
      {products.map((p) => {
        const cover = items.find((i) => i.id === p.imageIds[0]);
        const needs = p.summary.needsReview + p.summary.abstain;
        return (
          <li key={p.id} className="h-full">
            <button
              type="button"
              onClick={() => onOpen(p.id)}
              className="group flex h-full w-full flex-col overflow-hidden rounded-2xl border border-line bg-panel text-left transition-colors hover:border-accent focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
            >
              <div className="relative aspect-[3/4] w-full overflow-hidden bg-raised">
                {cover ? (
                  <img src={cover.url} alt="" className="h-full w-full object-cover object-top" />
                ) : null}
                <span className="absolute left-2 top-2 rounded bg-ink/70 px-1.5 py-px font-mono text-[10px] text-panel">
                  {p.imageIds.length} img
                </span>
                {needs > 0 ? (
                  <span className="absolute right-2 top-2 rounded-full bg-warn px-1.5 py-px font-mono text-[10px] text-white">
                    {needs}
                  </span>
                ) : null}
              </div>

              <div className="flex flex-1 flex-col gap-2 p-3">
                <div className="truncate text-[13px] font-medium text-ink" title={p.name}>
                  {p.name}
                </div>

                <div className="flex flex-wrap gap-1">
                  {p.garments.slice(0, 3).map((g) => (
                    <span key={g.id} className="inline-flex items-center gap-1 rounded-full border border-line px-1.5 py-px text-[10.5px] text-ink-2">
                      {g.swatch ? (
                        <span aria-hidden className="h-2 w-2 rounded-full ring-1 ring-inset ring-black/20"
                          style={{ background: g.swatch }} />
                      ) : null}
                      {g.label}
                    </span>
                  ))}
                  {p.garments.length > 3 ? (
                    <span className="inline-flex items-center rounded-full border border-line px-1.5 py-px text-[10.5px] text-ink-3">
                      +{p.garments.length - 3}
                    </span>
                  ) : null}
                </div>

                <div className="mt-auto flex items-baseline justify-between gap-2 border-t border-line-2 pt-2">
                  <span className="text-[10px] uppercase tracking-[0.07em] text-ink-3">Coverage</span>
                  <span className={`tnum font-mono text-[13px] font-medium ${
                    p.summary.coveragePct >= 70 ? 'text-ok' : p.summary.coveragePct >= 40 ? 'text-warn' : 'text-danger'
                  }`}>
                    {p.summary.coveragePct}%
                  </span>
                </div>
                {/* Coverage as a bar, so a batch scans without reading numbers. */}
                <div className="h-1 overflow-hidden rounded-full bg-line">
                  <div
                    className={`h-full rounded-full ${
                      p.summary.coveragePct >= 70 ? 'bg-ok' : p.summary.coveragePct >= 40 ? 'bg-warn' : 'bg-danger'
                    }`}
                    style={{ width: `${p.summary.coveragePct}%` }}
                  />
                </div>
              </div>
            </button>
          </li>
        );
      })}
    </ul>
  );
}
