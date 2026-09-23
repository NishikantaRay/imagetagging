import type { AttributeDef, AttributeId, OutputAttributeId, QualityFlag } from './types';

export const TAXONOMY_VERSION = 'apparel-v1.4.2';
export const MODEL_VERSION = 'heads-2026.09-r3';

const v = (value: string, display: string) => ({ value, display });

/** Versioned taxonomy (FEATURES.md §2.1/§2.2) — values are ids, never free text. */
export const TAXONOMY: Readonly<Record<AttributeId, AttributeDef>> = {
  silhouette: { label: 'Silhouette / fit', card: 'single', values: [
    v('slim','Slim'), v('regular','Regular'), v('relaxed','Relaxed'),
    v('oversized','Oversized'), v('bodycon','Bodycon'), v('a_line','A-Line')] },
  neckline: { label: 'Neckline', card: 'single', values: [
    v('crew','Crew'), v('v_neck','V-Neck'), v('scoop','Scoop'), v('boat','Boat'),
    v('halter','Halter'), v('turtleneck','Turtleneck'), v('square','Square'), v('collared','Collared')] },
  sleeve_length: { label: 'Sleeve length', card: 'single', values: [
    v('sleeveless','Sleeveless'), v('cap','Cap'), v('short','Short'),
    v('elbow','Elbow'), v('three_quarter','Three-Quarter'), v('long','Long')] },
  sleeve_style: { label: 'Sleeve style', card: 'single', values: [
    v('set_in','Set-In'), v('puff','Puff'), v('bishop','Bishop'),
    v('raglan','Raglan'), v('bell','Bell'), v('dolman','Dolman')] },
  length: { label: 'Length', card: 'single', values: [
    v('cropped','Cropped'), v('hip','Hip'), v('tunic','Tunic'),
    v('mini','Mini'), v('midi','Midi'), v('maxi','Maxi')] },
  pattern: { label: 'Pattern', card: 'single', values: [
    v('solid','Solid'), v('stripe','Stripe'), v('check','Check'), v('floral','Floral'),
    v('polka_dot','Polka Dot'), v('animal','Animal'), v('geometric','Geometric'),
    v('tie_dye','Tie-Dye'), v('colorblock','Colorblock')] },
  material: { label: 'Material appearance', card: 'single', values: [
    v('denim','Denim'), v('knit','Knit'), v('leather_look','Leather-Look'), v('satin','Satin'),
    v('lace','Lace'), v('corduroy','Corduroy'), v('fleece','Fleece'), v('mesh','Mesh'), v('woven','Woven')] },
  closure: { label: 'Closure', card: 'single', values: [
    v('pullover','Pullover'), v('button','Button'), v('zip','Zip'),
    v('wrap','Wrap'), v('tie','Tie'), v('snap','Snap')] },
  occasion: { label: 'Occasion', card: 'single', values: [
    v('casual','Casual'), v('workwear','Workwear'), v('formal','Formal'), v('athleisure','Athleisure'),
    v('loungewear','Loungewear'), v('party','Party'), v('outerwear','Outerwear')] },
  detailing: { label: 'Detailing', card: 'multi', cap: 3, values: [
    v('pockets','Pockets'), v('ruffles','Ruffles'), v('pleats','Pleats'), v('embroidery','Embroidery'),
    v('sequins','Sequins'), v('distressing','Distressing'), v('cutouts','Cutouts')] },
};

export const ATTRIBUTE_IDS = Object.keys(TAXONOMY) as AttributeId[];

/** Display grouping only — has no bearing on extraction. */
export const GROUPS: ReadonlyArray<{ name: string; keys: readonly OutputAttributeId[] }> = [
  { name: 'Form', keys: ['silhouette','neckline','sleeve_length','sleeve_style','length'] },
  { name: 'Surface', keys: ['pattern','color','material'] },
  { name: 'Construction & use', keys: ['closure','occasion','detailing'] },
];

export const DISPLAY_ORDER: readonly OutputAttributeId[] = GROUPS.flatMap((g) => g.keys);

/** Labels for fields the user defined, so their own wording is shown rather
 *  than a title-cased id. Registered when a field set is loaded. */
const customLabels = new Map<string, string>();

export function registerFieldLabels(fields: ReadonlyArray<{ id: string; label: string }>): void {
  customLabels.clear();
  for (const f of fields) customLabels.set(f.id, f.label);
}

export function attributeLabel(id: OutputAttributeId): string {
  const custom = customLabels.get(id);
  if (custom) return custom;
  if (id === 'color') return 'Color';
  // Fall back to a humanised id when nothing else names the field.
  return TAXONOMY[id]?.label
    ?? id.split('_').map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join(' ');
}

/** Per-attribute auto-accept / abstain thresholds (§2.5, customer-configurable). */
interface Threshold { readonly auto: number; readonly abstain: number }
const DEFAULT_THRESHOLD: Threshold = { auto: 0.88, abstain: 0.55 };
const THRESHOLDS: Partial<Record<OutputAttributeId, Threshold>> = {
  color:         { auto: 0.85, abstain: 0.50 },
  pattern:       { auto: 0.86, abstain: 0.55 },
  sleeve_length: { auto: 0.86, abstain: 0.55 },
  silhouette:    { auto: 0.92, abstain: 0.62 }, // judgment attributes are stricter
  occasion:      { auto: 0.92, abstain: 0.62 },
  detailing:     { auto: 0.90, abstain: 0.60 },
};
export const thresholdFor = (id: OutputAttributeId): Threshold =>
  THRESHOLDS[id] ?? DEFAULT_THRESHOLD;

export const QUALITY_FLAG_LABELS: Readonly<Record<QualityFlag, string>> = {
  size_chart: 'Size chart / infographic',
  packaging: 'Packaging shot',
  swatch_only: 'Swatch-only crop',
  multi_product: 'Multi-product scene',
  low_resolution: 'Below resolution threshold',
  near_duplicate: 'Near-duplicate of earlier image',
};

/** Rows either read as a spec sheet (taxonomy order) or as a review queue
 *  (confidence-ascending, §2.7). The queue is the default. */
export type SortMode = 'queue' | 'taxonomy';
