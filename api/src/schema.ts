import { GARMENT_CATEGORIES, type GarmentCategory } from './taxonomy.js';
import type { FieldDef } from './schemaStore.js';

/** JSON Schema for structured output. Every attribute is constrained to its
 *  taxonomy enum, so the model cannot invent a value — the "no free-text
 *  invention" requirement in §2.1 is enforced by the schema, not by prompting. */
/** Build the output schema from the active field set, so a user's custom
 *  fields are enforced exactly like the built-in ones. */
export function buildSchema(fields: readonly FieldDef[]) {
  const attributeProps: Record<string, unknown> = {};
  for (const def of fields) {
    if (!def.enabled) continue;
    const valueSchema = { type: 'string', enum: [...def.values] };
    attributeProps[def.id] = {
      type: 'object',
      additionalProperties: false,
      required: ['value', 'confidence'],
      properties: {
        value: def.cardinality === 'multi'
          ? { type: 'array', items: valueSchema, maxItems: def.cap ?? 3 }
          : valueSchema,
        confidence: {
          type: 'number', minimum: 0, maximum: 1,
          description: 'Calibrated probability this value is correct. Be honest: use <0.6 when the view does not show this attribute clearly.',
        },
      },
    };
  }

  return {
    type: 'object',
    additionalProperties: false,
    required: ['garments', 'image_quality'],
    properties: {
      image_quality: {
        type: 'object',
        additionalProperties: false,
        required: ['usable', 'flags'],
        properties: {
          usable: { type: 'boolean', description: 'False for size charts, packaging, swatch-only crops, or multi-product scenes.' },
          flags: {
            type: 'array',
            items: { type: 'string', enum: ['size_chart','packaging','swatch_only','multi_product','low_resolution'] },
          },
        },
      },
      garments: {
        type: 'array',
        maxItems: 6,
        items: {
          type: 'object',
          additionalProperties: false,
          required: ['category', 'confidence', 'box', 'attributes'],
          properties: {
            category: { type: 'string', enum: [...GARMENT_CATEGORIES] },
            confidence: { type: 'number', minimum: 0, maximum: 1 },
            box: {
              type: 'object',
              additionalProperties: false,
              required: ['x', 'y', 'w', 'h'],
              description: 'Normalized 0-1 bounding box over the image.',
              properties: {
                x: { type: 'number', minimum: 0, maximum: 1 },
                y: { type: 'number', minimum: 0, maximum: 1 },
                w: { type: 'number', minimum: 0, maximum: 1 },
                h: { type: 'number', minimum: 0, maximum: 1 },
              },
            },
            attributes: {
              type: 'object',
              additionalProperties: false,
              properties: attributeProps,
            },
          },
        },
      },
    },
  } as const;
}

/** Only keep attributes that apply to the detected category (§2.2). An empty
 *  category list means the field applies everywhere. */
export function applicableTo(
  fields: readonly FieldDef[], category: GarmentCategory,
): ReadonlySet<string> {
  return new Set(
    fields
      .filter((f) => f.enabled && (f.categories.length === 0 || f.categories.includes(category)))
      .map((f) => f.id),
  );
}

/** Per-category applicability, rendered for the prompt. */
export function categoryBrief(fields: readonly FieldDef[]): string {
  return GARMENT_CATEGORIES
    .map((c) => {
      const ids = fields
        .filter((f) => f.enabled && (f.categories.length === 0 || f.categories.includes(c)))
        .map((f) => f.id);
      return ids.length ? `${c}: ${ids.join(', ')}` : null;
    })
    .filter(Boolean)
    .join('\n');
}

/** Allowed values, so the model sees the vocabulary as well as the schema. */
export function valueBrief(fields: readonly FieldDef[]): string {
  return fields
    .filter((f) => f.enabled)
    .map((f) => `${f.id} (${f.cardinality}): ${f.values.join(', ')}`)
    .join('\n');
}

/** Claude's structured outputs reject numeric bounds and array length caps
 *  (`minimum`, `maximum`, `maxItems`), and a raw `json_schema` sent through
 *  `messages.create` is not cleaned up by the SDK. Strip them here. normalize()
 *  already clamps confidences and boxes to 0-1 and caps multi-value lists, so
 *  the result is unchanged. */
const UNSUPPORTED_BY_CLAUDE = new Set(['minimum', 'maximum', 'maxItems']);

export function claudeSchema(schema: unknown): Record<string, unknown> {
  const strip = (node: unknown): unknown => {
    if (Array.isArray(node)) return node.map(strip);
    if (!node || typeof node !== 'object') return node;
    return Object.fromEntries(Object.entries(node)
      .filter(([k]) => !UNSUPPORTED_BY_CLAUDE.has(k))
      .map(([k, v]) => [k, strip(v)]));
  };
  return strip(schema) as Record<string, unknown>;
}
