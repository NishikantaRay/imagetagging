import type { FieldDef } from './apiClient';

/** Ready-made fields a catalog commonly needs but the default set omits.
 *  One click adds them fully formed, which is far faster than authoring an
 *  enum by hand and avoids the mistakes that come with it. */
export interface FieldTemplate extends Omit<FieldDef, 'enabled' | 'custom'> {
  /** Why someone would want it — shown under the name. */
  hint: string;
}

export const FIELD_TEMPLATES: readonly FieldTemplate[] = [
  {
    id: 'fabric_weight', label: 'Fabric weight', cardinality: 'single',
    values: ['lightweight', 'mid_weight', 'heavyweight'],
    categories: ['shirt', 'dress', 'jacket', 'trousers', 'skirt'],
    hint: 'Sorts summer stock from winter stock',
  },
  {
    id: 'season', label: 'Season', cardinality: 'multi', cap: 2,
    values: ['spring', 'summer', 'autumn', 'winter', 'all_season'],
    categories: [],
    hint: 'Drives seasonal merchandising',
  },
  {
    id: 'fit_block', label: 'Fit block', cardinality: 'single',
    values: ['true_to_size', 'runs_small', 'runs_large', 'petite', 'tall', 'curve'],
    categories: ['shirt', 'dress', 'jacket', 'trousers', 'skirt'],
    hint: 'The most common returns driver',
  },
  {
    id: 'sustainability', label: 'Sustainability', cardinality: 'multi', cap: 3,
    values: ['organic_cotton', 'recycled', 'fair_trade', 'vegan', 'none'],
    categories: [],
    hint: 'Powers an eco filter',
  },
  {
    id: 'care', label: 'Care', cardinality: 'multi', cap: 2,
    values: ['machine_wash', 'hand_wash', 'dry_clean', 'delicate', 'tumble_dry'],
    categories: [],
    hint: 'Often missing from supplier feeds',
  },
  {
    id: 'neckline_depth', label: 'Neckline depth', cardinality: 'single',
    values: ['high', 'moderate', 'deep'],
    categories: ['shirt', 'dress'],
    hint: 'Modesty filtering for some markets',
  },
  {
    id: 'heel_height', label: 'Heel height', cardinality: 'single',
    values: ['flat', 'low', 'mid', 'high', 'platform'],
    categories: ['shoes'],
    hint: 'Footwear catalogs filter on this first',
  },
  {
    id: 'waist_rise', label: 'Waist rise', cardinality: 'single',
    values: ['low_rise', 'mid_rise', 'high_rise'],
    categories: ['trousers', 'skirt'],
    hint: 'Denim shoppers search by rise',
  },
  {
    id: 'print_scale', label: 'Print scale', cardinality: 'single',
    values: ['micro', 'small', 'medium', 'large', 'oversized'],
    categories: [],
    hint: 'Distinguishes a ditsy floral from a bold one',
  },
  {
    id: 'price_tier', label: 'Look & feel tier', cardinality: 'single',
    values: ['everyday', 'elevated', 'premium', 'luxury'],
    categories: [],
    hint: 'Visual quality signal for merchandising',
  },
];

export const templateToField = (t: FieldTemplate): FieldDef => ({
  id: t.id, label: t.label, enabled: true, cardinality: t.cardinality,
  ...(t.cap ? { cap: t.cap } : {}),
  values: [...t.values], categories: [...t.categories], custom: true,
});
