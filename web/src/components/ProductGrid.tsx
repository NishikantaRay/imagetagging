'use client';

/* eslint-disable @next/next/no-img-element -- blob: object URLs can't use next/image */
import { useEffect, useMemo, useState } from 'react';
import { CatalogTable } from './CatalogTable';
import type { Corrections } from './AttributeList';
import type { Correction } from './EditableChip';
import { BAND_META, bandOf, type Readiness } from '@/lib/readiness';
import { attributeLabel } from '@/lib/taxonomy';
import type { OutputAttributeId, Product, UploadItem } from '@/lib/types';

/** The values a buyer scans first, in this order, when a card has room for a few. */
const CARD_KEYS: readonly OutputAttributeId[] = ['color', 'pattern', 'length', 'material', 'silhouette', 'neckline', 'sleeve_length'];

/** A product's headline values from its main garment, corrections applied. */
function keyValues(p: Product, corrections: Corrections, max = 4) {
  const g = p.garments[0];
  if (!g) return [];
  const out: Array<{ id: OutputAttributeId; label: string; value: string; tone: 'ok' | 'warn' | 'fixed' }> = [];
  for (const id of CARD_KEYS) {
    const a = g.attributes.find((x) => x.attribute === id);
    const fix = corrections[`${g.id}:${id}`];
    if (fix?.value === null || (!a && !fix)) continue;
    const value = fix ? (fix.display ?? '') : a!.kind === 'multi' ? a!.values.map((v) => v.display).join(', ') : a!.display;
    if (!value || (!fix && a!.status === 'abstain')) continue;
    out.push({ id, label: attributeLabel(id), value, tone: fix ? 'fixed' : a!.status === 'auto_accept' ? 'ok' : 'warn' });
    if (out.length === max) break;
  }
  return out;
}

type Filter = 'all' | 'attention' | 'ready';
type Sort = 'least_ready' | 'name';
type Layout = 'cards' | 'table';
const LAYOUT_KEY = 'ce-catalog-layout';

/** Batch view: every product, ordered so the ones that still need a person
 *  come first, with how close each is to publishable. */
export function ProductGrid({ page, products, items, readiness, corrections, onCorrect, onOpen, onOpenCatalog }: {
  /** The Catalog page offers cards or a table; the Workspace shows cards only. */
  page: 'workspace' | 'catalog';
  products: readonly Product[];
  items: readonly UploadItem[];
  readiness: Readonly<Record<string, Readiness>>;
  corrections: Corrections;
  onCorrect: (key: string, c: Correction) => void;
  onOpen: (id: string) => void;
  onOpenCatalog?: () => void;
}) {
  const [filter, setFilter] = useState<Filter>('all');
  const [sort, setSort] = useState<Sort>('least_ready');
  const [query, setQuery] = useState('');
  const [chosen, setLayoutState] = useState<Layout>('table');
  useEffect(() => {
    try { if (localStorage.getItem(LAYOUT_KEY) === 'cards') setLayoutState('cards'); } catch { /* table */ }
  }, []);
  const layout: Layout = page === 'catalog' ? chosen : 'cards';
  const setLayout = (l: Layout) => {
    setLayoutState(l);
    try { localStorage.setItem(LAYOUT_KEY, l); } catch { /* per-browser only */ }
  };

  const score = (p: Product) => readiness[p.id]?.score ?? 0;
  const counts = {
    all: products.length,
    attention: products.filter((p) => score(p) < 90).length,
    ready: products.filter((p) => score(p) >= 90).length,
  };
  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = products.filter((p) =>
      (filter === 'all' ? true : filter === 'ready' ? score(p) >= 90 : score(p) < 90)
      // In the table, search also matches values, so it filters rows itself.
      && (layout === 'table' || !q || p.name.toLowerCase().includes(q)
        || p.garments.some((g) => g.label.toLowerCase().includes(q))));
    return [...list].sort((a, b) =>
      sort === 'name' ? a.name.localeCompare(b.name) : score(a) - score(b));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- score reads readiness
  }, [products, filter, sort, readiness, query, layout]);

  return (
    <section aria-labelledby="catalog-title">
      <div className="mb-3 flex flex-wrap items-end gap-3">
        {page === 'catalog' ? (
          <h1 id="catalog-title" className="font-serif text-[30px] leading-tight">Catalog</h1>
        ) : (
          <h2 id="catalog-title" className="font-serif text-[22px] leading-tight">Products</h2>
        )}
        <span className="pb-0.5 text-[11.5px] text-ink-3">
          {products.length} product{products.length === 1 ? '' : 's'} · {products.reduce((n, p) => n + p.garments.length, 0)} garments
        </span>
        {page === 'catalog' ? (
          <div className="ml-auto flex rounded-lg border border-line p-0.5" role="group" aria-label="Layout">
            {(['table', 'cards'] as const).map((l) => (
              <button key={l} type="button" aria-pressed={layout === l} onClick={() => setLayout(l)}
                className={`rounded-md px-3 py-1 text-[12px] capitalize transition-colors focus-visible:outline-2 focus-visible:outline-accent ${
                  layout === l ? 'bg-raised font-medium text-ink' : 'text-ink-3 hover:text-ink'}`}>
                {l}
              </button>
            ))}
          </div>
        ) : onOpenCatalog ? (
          <button type="button" onClick={onOpenCatalog}
            className="ml-auto rounded-lg border border-line px-3 py-1 text-[12px] text-ink-2 transition-colors hover:border-accent hover:text-ink focus-visible:outline-2 focus-visible:outline-accent">
            Open catalog table →
          </button>
        ) : null}
      </div>
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <input id="catalog-search" type="search" value={query} onChange={(e) => setQuery(e.target.value)}
          placeholder={layout === 'table' ? 'Search SKU, garment or value…' : 'Search SKU or garment…'}
          aria-label="Search the catalog"
          className="w-full rounded-lg border border-line bg-panel px-3 py-1.5 text-[12.5px] text-ink placeholder:text-ink-3 focus-visible:border-accent focus-visible:outline-none sm:w-[260px]" />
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

      {layout === 'table' ? (
        <CatalogTable products={shown} items={items} readiness={readiness}
          corrections={corrections} onCorrect={onCorrect} onOpen={onOpen} query={query} />
      ) : shown.length === 0 ? (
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

                    <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-2.5 gap-y-0.5 text-[11.5px]">
                      {keyValues(p, corrections).map((kv) => (
                        <div key={kv.id} className="contents">
                          <dt className="text-ink-3">{kv.label}</dt>
                          <dd className={`flex min-w-0 items-center gap-1 truncate ${kv.tone === 'fixed' ? 'font-medium text-accent' : 'text-ink'}`}>
                            <span className="truncate">{kv.value}</span>
                            {kv.tone === 'warn' ? <span aria-label="needs review" title="Needs review" className="h-1.5 w-1.5 shrink-0 rounded-full bg-warn" /> : null}
                          </dd>
                        </div>
                      ))}
                    </dl>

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
