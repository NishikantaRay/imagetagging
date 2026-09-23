import { binToFamily, extractColorsInBox, toHex } from './color';
import { GARMENTS, OUTFITS, REGION, type Box, type GarmentCategory } from './garments';
import { TAXONOMY, thresholdFor } from './taxonomy';
import { makeRng } from './extract';
import type {
  AggregatedAttribute, AttributeId, Detection, ImageResult, Status,
  TaxonomyValue, UploadItem,
} from './types';

const round2 = (n: number) => Math.round(n * 100) / 100;
const pick = <T,>(rng: () => number, arr: readonly T[]): T => arr[Math.floor(rng() * arr.length)];

function classify(attr: AggregatedAttribute['attribute'], confidence: number): Status {
  const t = thresholdFor(attr);
  if (confidence >= t.auto) return 'auto_accept';
  if (confidence < t.abstain) return 'abstain';
  return 'needs_review';
}

/** Nudge a region box so stacked garments don't sit in identical positions. */
function jitter(base: Box, rng: () => number): Box {
  const d = (s: number) => (rng() - 0.5) * s;
  const x = Math.min(0.9, Math.max(0.02, base.x + d(0.05)));
  const y = Math.min(0.9, Math.max(0.02, base.y + d(0.04)));
  return {
    x, y,
    w: Math.min(0.96 - x, base.w + d(0.05)),
    h: Math.min(0.97 - y, base.h + d(0.05)),
  };
}

/** Detect garments in one image and tag each one independently. */
export interface LocalField {
  id: string;
  /** The user's own label, preferred over a derived one. */
  label: string;
  enabled: boolean;
  cardinality: 'single' | 'multi';
  cap?: number;
  values: string[];
  categories: string[];
}

export function detectInImage(
  item: UploadItem, index: number, el: HTMLImageElement, image: ImageResult,
  /** Stable per-product seed: every image of one product must agree on which
   *  garments are present, otherwise the merge invents a Dress and a Skirt
   *  from two shots of the same look. */
  productSeed?: number,
  /** The user's field set. When absent, the shipped taxonomy is used. */
  userFields?: readonly LocalField[],
): Detection[] {
  // Seeded off the image hash so a given photo always yields the same values.
  const rng = makeRng(item.hash ^ 0x9e3779b9);
  if (image.qualityFlags.length > 0) return []; // gated images are never tagged

  // A tall frame shows a full look; a square-ish crop is usually a single
  // garment, so don't invent a second one that isn't in shot.
  const aspect = item.height / item.width;
  const candidates = aspect >= 1.35
    ? OUTFITS
    : OUTFITS.filter((o) => o.length === 1);
  const pool = candidates.length > 0 ? candidates : OUTFITS;
  // The outfit is a property of the product; only its rendering varies per shot.
  const outfitRng = makeRng((productSeed ?? item.hash) ^ 0x85ebca6b);
  const outfit = pick(outfitRng, pool);
  const out: Detection[] = [];

  outfit.forEach((category: GarmentCategory, n) => {
    const def = GARMENTS[category];
    const base = outfit.length === 1 && aspect < 1.35
      ? { x: 0.12, y: 0.10, w: 0.76, h: 0.78 } // single item filling the crop
      : REGION[category];
    const box = jitter(base, rng);
    const attributes: AggregatedAttribute[] = [];

    // Either the user's configured fields, or the shipped taxonomy.
    const humanise = (v: string) =>
      v.split('_').map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join(' ');
    const active: LocalField[] = userFields
      ? userFields.filter((f) =>
          f.enabled && f.id !== 'color'
          && (f.categories.length === 0 || f.categories.includes(category)))
      : def.attributes.map((attr) => ({
          id: attr,
          label: TAXONOMY[attr].label,
          enabled: true,
          cardinality: TAXONOMY[attr].card,
          ...(TAXONOMY[attr].card === 'multi' ? { cap: TAXONOMY[attr].cap } : {}),
          values: TAXONOMY[attr].values.map((v) => v.value),
          categories: [],
        }));

    for (const field of active) {
      if (rng() < 0.12) continue; // occasionally no usable evidence
      if (field.values.length === 0) continue;
      const attr = field.id as AttributeId;
      const confidence = round2(0.74 + Math.pow(rng(), 0.7) * 0.25);

      if (field.cardinality === 'multi') {
        const pool = [...field.values];
        const count = 1 + Math.floor(rng() * Math.min(2, field.cap ?? 3));
        const values: TaxonomyValue[] = [];
        for (let i = 0; i < count && pool.length > 0; i++) {
          const v = pool.splice(Math.floor(rng() * pool.length), 1)[0];
          if (v) values.push({ value: v, display: humanise(v) });
        }
        if (values.length === 0) continue;
        attributes.push({
          kind: 'multi', attribute: attr, values, cap: field.cap ?? 3, confidence,
          source: 'classifier', evidenceImageId: item.id,
          status: classify(attr, confidence), conflict: null, candidates: 1,
        });
      } else {
        const v = pick(rng, field.values);
        attributes.push({
          kind: 'single', attribute: attr, value: v, display: humanise(v),
          confidence, source: rng() > 0.82 ? 'vlm' : 'classifier',
          evidenceImageId: item.id, status: classify(attr, confidence),
          conflict: null, candidates: 1,
        });
      }
    }

    // Colour comes from pixels inside this garment's box, not the whole frame.
    const sampled = extractColorsInBox(el, box);
    let swatch: string | null = null;
    if (sampled) {
      const dom = binToFamily(sampled.dominant.rgb);
      swatch = toHex(sampled.dominant.rgb);
      const conf = round2(Math.min(0.98, dom.confidence));
      attributes.unshift({
        kind: 'single', attribute: 'color', value: dom.family.id, display: dom.family.label,
        confidence: conf, source: 'classifier', evidenceImageId: item.id,
        status: classify('color', conf), conflict: null, candidates: 1,
        hex: swatch,
        secondary: sampled.secondary
          ? (() => {
              const s = binToFamily(sampled.secondary!.rgb);
              return { value: s.family.id, display: s.family.label, hex: toHex(sampled.secondary!.rgb) };
            })()
          : null,
      });
    }

    out.push({
      id: `${item.id}_g${n + 1}`,
      imageId: item.id,
      category,
      label: def.label,
      box,
      confidence: round2(0.78 + rng() * 0.21),
      attributes,
      swatch,
    });
  });

  return out;
}
