import type { AttributeId } from './types';

/** Detected garment categories. Attributes are category-scoped: the engine
 *  never asks for a neckline on trousers (FEATURES.md §2.2). */
export type GarmentCategory =
  | 'shirt' | 'dress' | 'trousers' | 'skirt' | 'jacket' | 'shoes' | 'bag';

export interface GarmentDef {
  readonly label: string;
  /** Which attribute families apply, in the order they should be presented. */
  readonly attributes: readonly AttributeId[];
}

export const GARMENTS: Readonly<Record<GarmentCategory, GarmentDef>> = {
  shirt: {
    label: 'Shirt',
    attributes: ['neckline','silhouette','length','sleeve_length','sleeve_style',
                 'pattern','material','closure','detailing','occasion'],
  },
  dress: {
    label: 'Dress',
    attributes: ['neckline','silhouette','length','sleeve_length','sleeve_style',
                 'pattern','material','closure','detailing','occasion'],
  },
  jacket: {
    label: 'Jacket',
    attributes: ['neckline','silhouette','length','sleeve_length',
                 'pattern','material','closure','detailing','occasion'],
  },
  trousers: {
    label: 'Trousers',
    // No neckline, no sleeves — the engine never returns an inapplicable attribute.
    attributes: ['silhouette','length','pattern','material','closure','detailing','occasion'],
  },
  skirt: {
    label: 'Skirt',
    attributes: ['silhouette','length','pattern','material','closure','detailing','occasion'],
  },
  shoes: {
    label: 'Shoes',
    attributes: ['material','pattern','closure','occasion'],
  },
  bag: {
    label: 'Bag',
    attributes: ['material','pattern','closure','detailing','occasion'],
  },
};

/** Plausible co-occurrences — a photo shows an outfit, not a random bag of items. */
export const OUTFITS: ReadonlyArray<readonly GarmentCategory[]> = [
  ['shirt','trousers'],
  ['shirt','skirt'],
  ['dress'],
  ['jacket','shirt','trousers'],
  ['dress','jacket'],
  ['shirt','trousers','shoes'],
  ['dress','bag'],
];

/** Normalized box (0–1) over the source image. */
export interface Box {
  readonly x: number; readonly y: number;
  readonly w: number; readonly h: number;
}

/** Where each category typically sits on a full-body product shot. */
export const REGION: Readonly<Record<GarmentCategory, Box>> = {
  shirt:    { x: 0.22, y: 0.14, w: 0.56, h: 0.40 },
  dress:    { x: 0.20, y: 0.15, w: 0.60, h: 0.62 },
  jacket:   { x: 0.16, y: 0.13, w: 0.68, h: 0.46 },
  trousers: { x: 0.26, y: 0.50, w: 0.48, h: 0.44 },
  skirt:    { x: 0.24, y: 0.48, w: 0.52, h: 0.34 },
  shoes:    { x: 0.30, y: 0.88, w: 0.40, h: 0.11 },
  bag:      { x: 0.60, y: 0.42, w: 0.26, h: 0.22 },
};
