import { createHash } from 'node:crypto';
import { normalize, type ImageExtraction } from '../extractor.js';
import { GARMENT_CATEGORIES, type GarmentCategory } from '../taxonomy.js';
import type { ExtractRequest, ProviderInfo, VisionProvider } from './types.js';

/** Deterministic offline engine so the demo runs with no keys at all.
 *  Seeded from the image bytes: the same photo always tags the same way. */
export class MockProvider implements VisionProvider {
  readonly info: ProviderInfo = {
    id: 'mock',
    label: 'Local mock (no key)',
    models: [{ id: 'deterministic-v1', label: 'Deterministic v1' }],
    defaultModel: 'deterministic-v1',
  };

  isConfigured(): boolean {
    return true;
  }

  async extract({ buffer, productSeed, fields }: ExtractRequest): Promise<ImageExtraction> {
    const seed = createHash('sha256').update(buffer).digest();
    // Outfit comes from the product, values from the image.
    const outfitSeed = createHash('sha256').update(productSeed ?? buffer).digest();
    let i = 0;
    const next = (): number => {
      const v = seed[i % seed.length]! / 255;
      i++;
      return v;
    };
    const pick = <T,>(arr: readonly T[]): T => arr[Math.floor(next() * arr.length) % arr.length]!;

    const outfits: GarmentCategory[][] = [
      ['shirt', 'trousers'], ['dress'], ['shirt', 'skirt'], ['jacket', 'shirt', 'trousers'],
    ];
    const outfit = outfits[outfitSeed[0]! % outfits.length]!;

    const garments = outfit.map((category, n) => {
      const attrs: Record<string, { value: string | string[]; confidence: number }> = {};
      // Honour whatever fields the user configured, including custom ones.
      for (const def of fields) {
        if (!def.enabled) continue;
        if (def.categories.length > 0 && !def.categories.includes(category)) continue;
        if (next() < 0.12) continue;
        const confidence = Math.round((0.7 + next() * 0.29) * 100) / 100;
        attrs[def.id] = def.cardinality === 'multi'
          ? { value: [pick(def.values), pick(def.values)].filter((v, k, a) => a.indexOf(v) === k), confidence }
          : { value: pick(def.values), confidence };
      }
      const top = n * 0.34;
      return {
        category,
        confidence: Math.round((0.8 + next() * 0.19) * 100) / 100,
        box: { x: 0.2 + next() * 0.06, y: 0.12 + top, w: 0.55, h: 0.36 },
        attributes: attrs,
      };
    });

    return {
      ...normalize(fields, { image_quality: { usable: true, flags: [] }, garments }),
      usage: { inputTokens: 0, outputTokens: 0 },
    };
  }
}
