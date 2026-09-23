/** How close a product is to publishable: its tags settled, and each piece
 *  of generated content approved. One number for triage, plus the checklist
 *  behind it so a reviewer knows what is left. */

import { defaultSettings, type GenerationSettings } from './enrich';
import type { CorrectionMap } from './exportResults';
import type { Product } from './types';

export type Section = 'tags' | 'copy' | 'seo' | 'images' | 'languages' | 'channels' | 'pim';

/** The approvable fields in each content section. Languages and channels
 *  follow the settings, so switching one off doesn't leave it outstanding. */
export function sectionFields(
  product: Product, section: Exclude<Section, 'tags'>, settings: GenerationSettings = defaultSettings(),
): string[] {
  switch (section) {
    case 'copy': return ['title', 'description', 'bullets'];
    case 'seo': return ['meta_title', 'meta_description', 'slug', 'keywords', 'search_tags', 'faqs'];
    case 'images': return product.imageIds.map((id) => `alt:${id}`);
    case 'languages': return settings.languages.map((l) => `lang:${l}`);
    case 'channels': return (Object.entries(settings.channels) as Array<[string, { enabled: boolean }]>)
      .filter(([, c]) => c.enabled).map(([id]) => `channel:${id}`);
    case 'pim': return ['pim', 'smart'];
  }
}

export interface SectionState { done: number; total: number }

export interface Readiness {
  /** 0–100, weighted so settled tags count most: every other section is built from them. */
  score: number;
  sections: Record<Section, SectionState>;
  /** Tags still waiting on a person. */
  pendingTags: number;
}

const WEIGHT: Record<Section, number> = {
  tags: 40, copy: 15, seo: 15, images: 12, languages: 6, channels: 6, pim: 6,
};

export function readinessOf(
  product: Product, corrections: CorrectionMap, approved: Record<string, boolean>,
  settings: GenerationSettings = defaultSettings(),
): Readiness {
  let tagTotal = 0, tagDone = 0;
  for (const g of product.garments) {
    for (const a of g.attributes) {
      tagTotal++;
      if (a.status === 'auto_accept' || corrections[`${g.id}:${a.attribute}`]) tagDone++;
    }
  }

  const sections = { tags: { done: tagDone, total: tagTotal } } as Record<Section, SectionState>;
  for (const s of ['copy', 'seo', 'images', 'languages', 'channels', 'pim'] as const) {
    const fields = sectionFields(product, s, settings);
    sections[s] = { done: fields.filter((f) => approved[`${product.id}:${f}`]).length, total: fields.length };
  }

  let score = 0, weight = 0;
  for (const [s, st] of Object.entries(sections) as Array<[Section, SectionState]>) {
    if (st.total === 0) continue;
    score += WEIGHT[s] * (st.done / st.total);
    weight += WEIGHT[s];
  }
  return {
    score: weight ? Math.round((score / weight) * 100) : 0,
    sections,
    pendingTags: tagTotal - tagDone,
  };
}

export type ReadinessBand = 'ready' | 'close' | 'early';

export const bandOf = (score: number): ReadinessBand =>
  score >= 90 ? 'ready' : score >= 50 ? 'close' : 'early';

export const BAND_META: Record<ReadinessBand, { label: string; text: string; bar: string; soft: string }> = {
  ready: { label: 'Ready to publish', text: 'text-ok', bar: 'bg-ok', soft: 'bg-ok-soft' },
  close: { label: 'Almost there', text: 'text-warn', bar: 'bg-warn', soft: 'bg-warn-soft' },
  early: { label: 'Needs review', text: 'text-ink-2', bar: 'bg-accent', soft: 'bg-accent-soft' },
};
