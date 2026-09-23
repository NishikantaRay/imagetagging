/** Versioned taxonomy — the contract the model is constrained to (FEATURES.md §2.1/§2.2).
 *  Values are ids, never free text, so output merges with existing catalog data. */

export const TAXONOMY_VERSION = 'apparel-v1.4.2';
export const MODEL_ID = 'claude-opus-5';

export type AttributeId =
  | 'silhouette' | 'neckline' | 'sleeve_length' | 'sleeve_style' | 'length'
  | 'pattern' | 'material' | 'closure' | 'occasion' | 'detailing' | 'color';

interface AttributeDef {
  readonly label: string;
  readonly cardinality: 'single' | 'multi';
  readonly cap?: number;
  readonly values: readonly string[];
}

export const TAXONOMY: Readonly<Record<AttributeId, AttributeDef>> = {
  silhouette: { label: 'Silhouette / fit', cardinality: 'single',
    values: ['slim','regular','relaxed','oversized','bodycon','a_line'] },
  neckline: { label: 'Neckline', cardinality: 'single',
    values: ['crew','v_neck','scoop','boat','halter','turtleneck','square','collared'] },
  sleeve_length: { label: 'Sleeve length', cardinality: 'single',
    values: ['sleeveless','cap','short','elbow','three_quarter','long'] },
  sleeve_style: { label: 'Sleeve style', cardinality: 'single',
    values: ['set_in','puff','bishop','raglan','bell','dolman'] },
  length: { label: 'Length', cardinality: 'single',
    values: ['cropped','hip','tunic','mini','midi','maxi'] },
  pattern: { label: 'Pattern', cardinality: 'single',
    values: ['solid','stripe','check','floral','polka_dot','animal','geometric','tie_dye','colorblock'] },
  material: { label: 'Material appearance', cardinality: 'single',
    values: ['denim','knit','leather_look','satin','lace','corduroy','fleece','mesh','woven'] },
  closure: { label: 'Closure', cardinality: 'single',
    values: ['pullover','button','zip','wrap','tie','snap'] },
  occasion: { label: 'Occasion', cardinality: 'single',
    values: ['casual','workwear','formal','athleisure','loungewear','party','outerwear'] },
  detailing: { label: 'Detailing', cardinality: 'multi', cap: 3,
    values: ['pockets','ruffles','pleats','embroidery','sequins','distressing','cutouts'] },
  color: { label: 'Colour', cardinality: 'single',
    values: ['black','white','grey','beige','brown','red','pink','orange',
             'yellow','green','teal','blue','navy','purple'] },
};

export type GarmentCategory =
  | 'shirt' | 'dress' | 'trousers' | 'skirt' | 'jacket' | 'shoes' | 'bag';

/** Attributes are category-scoped: the engine never asks for a neckline on
 *  trousers, and never returns an inapplicable attribute (§2.2). */
export const GARMENT_ATTRIBUTES: Readonly<Record<GarmentCategory, readonly AttributeId[]>> = {
  shirt:    ['color','neckline','silhouette','length','sleeve_length','sleeve_style','pattern','material','closure','detailing','occasion'],
  dress:    ['color','neckline','silhouette','length','sleeve_length','sleeve_style','pattern','material','closure','detailing','occasion'],
  jacket:   ['color','neckline','silhouette','length','sleeve_length','pattern','material','closure','detailing','occasion'],
  trousers: ['color','silhouette','length','pattern','material','closure','detailing','occasion'],
  skirt:    ['color','silhouette','length','pattern','material','closure','detailing','occasion'],
  shoes:    ['color','material','pattern','closure','occasion'],
  bag:      ['color','material','pattern','closure','detailing','occasion'],
};

export const GARMENT_CATEGORIES = Object.keys(GARMENT_ATTRIBUTES) as GarmentCategory[];

/** Per-attribute auto-accept / abstain thresholds (§2.5). */
interface Threshold { readonly auto: number; readonly abstain: number }
const DEFAULT: Threshold = { auto: 0.88, abstain: 0.55 };
const THRESHOLDS: Partial<Record<AttributeId, Threshold>> = {
  color:         { auto: 0.85, abstain: 0.50 },
  pattern:       { auto: 0.86, abstain: 0.55 },
  sleeve_length: { auto: 0.86, abstain: 0.55 },
  silhouette:    { auto: 0.92, abstain: 0.62 },
  occasion:      { auto: 0.92, abstain: 0.62 },
  detailing:     { auto: 0.90, abstain: 0.60 },
};
export const thresholdFor = (id: AttributeId): Threshold => THRESHOLDS[id] ?? DEFAULT;

export type Status = 'auto_accept' | 'needs_review' | 'abstain';

export function classify(id: AttributeId, confidence: number): Status {
  const t = thresholdFor(id);
  if (confidence >= t.auto) return 'auto_accept';
  if (confidence < t.abstain) return 'abstain';
  return 'needs_review';
}

export const displayOf = (id: AttributeId, value: string): string =>
  value.split('_').map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join(' ')
    .replace('V Neck', 'V-Neck').replace('A Line', 'A-Line')
    .replace('Three Quarter', 'Three-Quarter').replace('Tie Dye', 'Tie-Dye')
    .replace('Leather Look', 'Leather-Look').replace('Set In', 'Set-In')
    .replace('Polka Dot', 'Polka Dot');
