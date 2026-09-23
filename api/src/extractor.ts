import Anthropic from '@anthropic-ai/sdk';
import { applicableTo } from './schema.js';
import {
  GARMENT_ATTRIBUTES, classify, displayOf,
  type AttributeId, type GarmentCategory, type Status,
} from './taxonomy.js';
import type { FieldDef } from './schemaStore.js';

export interface ExtractedAttribute {
  attribute: AttributeId;
  value?: string;
  values?: string[];
  display: string;
  confidence: number;
  status: Status;
  source: 'vlm';
}

export interface ExtractedGarment {
  category: GarmentCategory;
  label: string;
  confidence: number;
  box: { x: number; y: number; w: number; h: number };
  attributes: ExtractedAttribute[];
}

export interface ImageExtraction {
  usable: boolean;
  qualityFlags: string[];
  garments: ExtractedGarment[];
  usage: { inputTokens: number; outputTokens: number };
}

const MEDIA_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/gif']);

const SYSTEM = `You are a catalog enrichment engine for apparel e-commerce. You extract structured, \
taxonomy-constrained attributes from product photography.

Rules:
- Detect every distinct garment worn or shown. Give each a tight normalized bounding box.
- Only return attributes that apply to that garment's category. Never return a neckline for trousers.
- Values must come from the provided enums. You cannot invent values.
- Confidence must be calibrated, not flattering. If a view does not show an attribute \
(a front shot cannot show the back neckline), either omit the attribute or give it low confidence. \
A wrong attribute is more expensive than a missing one, because it poisons catalog search.
- Omit an attribute entirely rather than guessing.
- If the image is a size chart, packaging shot, swatch crop, or a lifestyle scene with several \
different products, set image_quality.usable to false and return no garments.`;

interface RawAttribute { value: string | string[]; confidence: number }
interface RawGarment {
  category: GarmentCategory;
  confidence: number;
  box: { x: number; y: number; w: number; h: number };
  attributes: Record<string, RawAttribute>;
}

/** Validate and shape the model's output. The schema constrains it, but we still
 *  drop category-inapplicable attributes and clamp boxes defensively. */
export function normalize(fields: readonly FieldDef[], raw: unknown): Omit<ImageExtraction, 'usage'> {
  const r = raw as {
    image_quality?: { usable?: boolean; flags?: string[] };
    garments?: RawGarment[];
  };

  const usable = r.image_quality?.usable !== false;
  const qualityFlags = Array.isArray(r.image_quality?.flags) ? r.image_quality.flags : [];
  if (!usable) return { usable: false, qualityFlags, garments: [] };

  const garments: ExtractedGarment[] = [];
  for (const g of r.garments ?? []) {
    if (!g?.category || !GARMENT_ATTRIBUTES[g.category]) continue;
    const allowed = applicableTo(fields, g.category);
    const byId = new Map(fields.filter((f) => f.enabled).map((f) => [f.id, f]));
    const attributes: ExtractedAttribute[] = [];

    for (const [key, entry] of Object.entries(g.attributes ?? {})) {
      const id = key as AttributeId;
      const def = byId.get(key);
      if (!allowed.has(key) || !def || !entry) continue;
      const confidence = clamp01(entry.confidence);

      if (def.cardinality === 'multi') {
        const values = (Array.isArray(entry.value) ? entry.value : [entry.value])
          .filter((v): v is string => typeof v === 'string' && def.values.includes(v))
          .slice(0, def.cap ?? 3);
        if (values.length === 0) continue;
        attributes.push({
          attribute: id, values, display: values.map((v) => displayOf(id, v)).join(', '),
          confidence, status: classify(id, confidence), source: 'vlm',
        });
      } else {
        const value = Array.isArray(entry.value) ? entry.value[0] : entry.value;
        if (typeof value !== 'string' || !def.values.includes(value)) continue;
        attributes.push({
          attribute: id, value, display: displayOf(id, value),
          confidence, status: classify(id, confidence), source: 'vlm',
        });
      }
    }

    // Present in the order the user arranged their fields.
    const order = fields.map((f) => f.id);
    attributes.sort((a, b) => order.indexOf(a.attribute) - order.indexOf(b.attribute));

    garments.push({
      category: g.category,
      label: g.category.charAt(0).toUpperCase() + g.category.slice(1),
      confidence: clamp01(g.confidence),
      box: clampBox(g.box),
      attributes,
    });
  }

  return { usable: true, qualityFlags, garments };
}

const clamp01 = (n: unknown): number =>
  typeof n === 'number' && Number.isFinite(n) ? Math.min(1, Math.max(0, n)) : 0.5;

function clampBox(b: unknown): { x: number; y: number; w: number; h: number } {
  const box = b as Record<string, number> | undefined;
  const x = clamp01(box?.x), y = clamp01(box?.y);
  return { x, y, w: Math.min(1 - x, clamp01(box?.w) || 0.5), h: Math.min(1 - y, clamp01(box?.h) || 0.5) };
}
