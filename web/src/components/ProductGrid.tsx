'use client';

/* eslint-disable @next/next/no-img-element -- blob: object URLs can't use next/image */
import { useMemo, useState } from 'react';
import { BAND_META, bandOf, type Readiness } from '@/lib/readiness';
import type { Product, UploadItem } from '@/lib/types';

type Filter = 'all' | 'attention' | 'ready';
type Sort = 'least_ready' | 'name';

/** Batch view: every product, ordered so the ones that still need a person
 *  come first, with how close each is to publishable. */
export function ProductGrid({ products, items, readiness, onOpen }: {
  products: readonly Product[];
  items: readonly UploadItem[];
  readiness: Readonly<Record<string, Readiness>>;
  onOpen: (id: string) => void;
}) {
  const [filter, setFilter] = useState<Filter>('all');
  const [sort, setSort] = useState<Sort>('least_ready');

  const score = (p: Product) => readiness[p.id]?.score ?? 0;
  const counts = {
    all: products.length,
    attention: products.filter((p) => score(p) < 90).length,
    ready: products.filter((p) => score(p) >= 90).length,
  };
  const shown = useMemo(() => {
    const list = products.filter((p) =>
      filter === 'all' ? true : filter === 'ready' ? score(p) >= 90 : score(p) < 90);
    return [...list].sort((a, b) =>
      sort === 'name' ? a.name.localeCompare(b.name) : score(a) - score(b));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- score reads readiness
  }, [products, filter, sort, readiness]);

  return (
    <section aria-label="Products">
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <div className="flex rounded-full border border-line p-0.5" role="group" aria-label="Filter products">
          {([['all', 'All'], ['attention', 'Needs attention'], ['ready', 'Ready']] as const).map(([id, label]) => (
            <button key={id} type="button" aria-pressed={filter === id} onClick={() => setFilter(id)}
              className={`flex items-center gap-1.5 rounded-full px-3 py-1 text-[12px] transition-colors focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent ${
                filter === id ? 'bg-ink font-medium text-panel' : 'text-ink-3 hover:text-ink'}`}>
              {label}<span className="tnum font-mono text-[10.5px] opacity-70">{counts[id]}</span>
            </button>
          ))}
        </div>
        <label className="ml-auto flex items-center gap-2 text-[12px] text-ink-3">
          Sort
          <select id="grid-sort" value={sort} onChange={(e) => setSort(e.target.value as Sort)}
            className="rounded-lg border border-line bg-panel px-2 py-1 text-[12px] text-ink focus-visible:outline-2 focus-visible:outline-accent">
            <option value="least_ready">Least ready first</option>
            <option value="name">SKU A–Z</option>
          </select>
        </label>
      </div>

      {shown.length === 0 ? (
        <p className="rounded-xl border border-dashed border-line px-4 py-10 text-center text-[13px] text-ink-3">
          {filter === 'ready' ? 'Nothing is ready yet. Approve the content on a product to finish it.' : 'Every product is ready.'}
        </p>
      ) : (
        <ul className="grid grid-cols-[repeat(auto-fill,minmax(212px,1fr))] items-stretch gap-3">
          {shown.map((p) => {
            const cover = items.find((i) => i.id === p.imageIds[0]);
            const r = readiness[p.id];
            const band = BAND_META[bandOf(r?.score ?? 0)];
            return (
              <li key={p.id} className="h-full">
                <button
                  type="button"
                  onClick={() => onOpen(p.id)}
                  className="group flex h-full w-full flex-col overflow-hidden rounded-2xl border border-line bg-panel text-left transition-[border-color,box-shadow] hover:border-accent hover:shadow-[0_6px_24px_-12px_rgba(74,78,196,0.35)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
                >
                  <div className="relative aspect-[3/4] w-full overflow-hidden bg-raised">
                    {cover ? (
                      <img src={cover.url} alt="" className="h-full w-full object-cover object-top transition-transform duration-300 group-hover:scale-[1.02] motion-reduce:transition-none" />
                    ) : null}
                    <span className="absolute left-2 top-2 rounded bg-ink/70 px-1.5 py-px font-mono text-[10px] text-panel">
                      {p.imageIds.length} photo{p.imageIds.length === 1 ? '' : 's'}
                    </span>
                    {r?.pendingTags ? (
                      <span className="absolute right-2 top-2 rounded-full bg-warn px-1.5 py-px font-mono text-[10px] text-white"
                        title={`${r.pendingTags} tags need a person`}>
                        {r.pendingTags} to review
                      </span>
                    ) : null}
                  </div>

                  <div className="flex flex-1 flex-col gap-2 p-3">
                    <div className="truncate font-serif text-[16px] leading-tight text-ink" title={p.name}>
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

                    <div className="mt-auto border-t border-line-2 pt-2">
                      <div className="flex items-baseline justify-between gap-2">
                        <span className={`text-[11px] ${band.text}`}>{band.label}</span>
                        <span className="tnum font-mono text-[13px] font-medium">{r?.score ?? 0}%</span>
                      </div>
                      <div className="mt-1.5 h-1 overflow-hidden rounded-full bg-line">
                        <div className={`h-full rounded-full ${band.bar}`} style={{ width: `${r?.score ?? 0}%` }} />
                      </div>
                      <p className="mt-1.5 text-[10.5px] text-ink-3">
                        {p.summary.coveragePct}% of tags auto-accepted
                      </p>
                    </div>
                  </div>
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
