'use client';

import { useMemo } from 'react';
import { Eyebrow } from './primitives';
import type { ContentState } from './ContentStudio';
import { supplierFillRate } from '@/lib/enrich';
import { attributeLabel } from '@/lib/taxonomy';
import type { OutputAttributeId, Product } from '@/lib/types';

/** Minutes a person typically spends tagging and writing copy for one
 *  product by hand. A planning figure for the sample dashboard, not a measurement. */
const MANUAL_MINUTES_PER_PRODUCT = 6;
/** Content fields a product can have approved: copy, SEO, FAQs and PIM. */
const APPROVABLE = ['title', 'description', 'bullets', 'meta_title', 'meta_description', 'slug', 'keywords', 'search_tags', 'faqs', 'pim', 'smart'];

/** Catalog health for the whole batch: what was missing before, what the
 *  tags fill now, and how far review has got. */
export function CatalogDashboard({ products, content }: {
  products: readonly Product[];
  content: ContentState;
}) {
  const stats = useMemo(() => {
    const catalogKey = products.map((p) => p.name).join('|');
    const attrs = new Map<string, number>();
    let attributes = 0, auto = 0, review = 0, images = 0;
    for (const p of products) {
      images += p.imageIds.length;
      attributes += p.summary.attributes;
      auto += p.summary.autoAccept;
      review += p.summary.needsReview + p.summary.abstain;
      const seen = new Set<string>();
      for (const g of p.garments) {
        for (const a of g.attributes) {
          if (a.status !== 'abstain') seen.add(a.attribute);
        }
      }
      for (const a of seen) attrs.set(a, (attrs.get(a) ?? 0) + 1);
    }
    const fill = [...attrs.entries()]
      .map(([id, n]) => ({
        id, label: attributeLabel(id as OutputAttributeId),
        before: supplierFillRate(id, catalogKey),
        after: Math.round((n / products.length) * 100),
      }))
      .sort((a, b) => (b.after - b.before) - (a.after - a.before));
    const approvedCount = products.reduce((sum, p) =>
      sum + APPROVABLE.filter((f) => content.approved[`${p.id}:${f}`]).length, 0);
    return {
      images, attributes, auto, review, fill,
      approvedPct: products.length ? Math.round((approvedCount / (products.length * APPROVABLE.length)) * 100) : 0,
      savedHours: Math.round((products.length * MANUAL_MINUTES_PER_PRODUCT) / 6) / 10,
    };
  }, [products, content]);

  const kpis: Array<[string, string]> = [
    ['Products', String(products.length)],
    ['Images', String(stats.images)],
    ['Tags filled', String(stats.attributes)],
    ['Auto-accepted', stats.attributes ? `${Math.round((stats.auto / stats.attributes) * 100)}%` : '—'],
    ['Needs a person', String(stats.review)],
    ['Content approved', `${stats.approvedPct}%`],
    ['Time saved (est.)', `${stats.savedHours} h`],
  ];

  return (
    <section className="mb-8 rounded-2xl border border-line bg-panel p-4 sm:p-5">
      <div className="mb-4 flex items-baseline gap-2">
        <h2 className="font-serif text-[22px] leading-tight">Catalog health</h2>
        <span className="text-[11.5px] text-ink-3">Sample figures for this batch</span>
      </div>

      <dl className="grid grid-cols-2 gap-x-6 gap-y-3 sm:grid-cols-4 lg:grid-cols-7">
        {kpis.map(([k, v]) => (
          <div key={k}>
            <dt className="text-[10px] uppercase tracking-[0.08em] text-ink-3">{k}</dt>
            <dd className="tnum mt-0.5 font-mono text-[15px] font-medium">{v}</dd>
          </div>
        ))}
      </dl>

      {stats.fill.length ? (
        <div className="mt-5">
          <div className="mb-2 flex flex-wrap items-center gap-3">
            <Eyebrow>Gap fill by attribute</Eyebrow>
            <span className="flex items-center gap-1.5 text-[11px] text-ink-3">
              <span className="inline-block h-2 w-3 rounded-sm bg-line" /> supplier feed (sample)
            </span>
            <span className="flex items-center gap-1.5 text-[11px] text-ink-3">
              <span className="inline-block h-2 w-3 rounded-sm bg-accent" /> after tagging
            </span>
          </div>
          <ul className="grid grid-cols-1 gap-x-8 gap-y-2 md:grid-cols-2">
            {stats.fill.map((f) => (
              <li key={f.id} className="grid grid-cols-[110px_minmax(0,1fr)_64px] items-center gap-3 text-[12px]">
                <span className="truncate text-ink-2" title={f.label}>{f.label}</span>
                <span className="relative h-2 overflow-hidden rounded-full bg-raised">
                  <span className="absolute inset-y-0 left-0 rounded-full bg-accent" style={{ width: `${f.after}%` }} />
                  <span className="absolute inset-y-0 left-0 rounded-full bg-line" style={{ width: `${Math.min(f.before, f.after)}%` }} />
                </span>
                <span className="tnum text-right font-mono text-[11.5px] text-ink-3">{f.before}→<span className="text-ink">{f.after}%</span></span>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </section>
  );
}
