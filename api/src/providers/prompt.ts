import { categoryBrief, valueBrief } from '../schema.js';
import { TAXONOMY_VERSION } from '../taxonomy.js';
import type { FieldDef } from '../schemaStore.js';

/** Default system instructions. Users may replace this text; the JSON schema
 *  is always generated from their fields, so no edit can let the model invent
 *  a value outside the taxonomy. */
export const DEFAULT_PROMPT = `You are a catalog enrichment engine for apparel e-commerce. You extract structured, \
taxonomy-constrained attributes from product photography.

Rules:
- Detect every distinct garment worn or shown. Give each a tight normalized bounding box (0-1).
- Only return attributes that apply to that garment's category. Never return a neckline for trousers.
- Values must come from the provided enums. You cannot invent values.
- Confidence must be calibrated, not flattering. If a view does not show an attribute \
(a front shot cannot show the back neckline), either omit the attribute or give it low confidence. \
A wrong attribute is more expensive than a missing one, because it poisons catalog search.
- Omit an attribute entirely rather than guessing.
- If the image is a size chart, packaging shot, swatch crop, or a lifestyle scene with several \
different products, set image_quality.usable to false and return no garments.
- Respond with JSON only. No prose, no code fences.`;

/** The instructions plus the field vocabulary. The vocabulary is appended
 *  automatically so a custom prompt never has to restate it. */
export function systemPrompt(fields: readonly FieldDef[], custom?: string | null): string {
  return `${custom?.trim() || DEFAULT_PROMPT}

Taxonomy version ${TAXONOMY_VERSION}.

Applicable fields per garment category:
${categoryBrief(fields)}

Allowed values:
${valueBrief(fields)}`;
}

export const USER_PROMPT = 'Extract the garments and their attributes from this product photo.';

/** Providers differ in how strictly they honour a schema; some wrap JSON in
 *  fences despite instructions. Strip that before parsing. */
export function parseJson(text: string): unknown {
  const cleaned = text.trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/, '');
  return JSON.parse(cleaned);
}
