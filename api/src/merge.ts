import { classify, displayOf, type AttributeId, type GarmentCategory } from './taxonomy.js';
import type { FieldDef } from './schemaStore.js';
import type { ExtractedAttribute, ExtractedGarment, ImageExtraction } from './extractor.js';

export interface MergedAttribute extends ExtractedAttribute {
  evidenceImageId: string;
  mergedFrom: number;
  conflict: { with: string; margin: number } | null;
}

export interface MergedGarment {
  category: GarmentCategory;
  label: string;
  detectedIn: string[];
  regionConfidence: number;
  boxes: Record<string, { x: number; y: number; w: number; h: number }>;
  attributes: MergedAttribute[];
}

export interface ImageRecord {
  imageId: string;
  filename: string;
  extraction: ImageExtraction | null;
  error?: string;
}

const round2 = (n: number) => Math.round(n * 100) / 100;

/** Merge every image of a product into one attribute set. A product is not an
 *  image — the back view knows the neckline the front hides (§2.3). */
export function mergeProduct(
  images: readonly ImageRecord[], fields: readonly FieldDef[],
): MergedGarment[] {
  const byCategory = new Map<GarmentCategory, Array<{ imageId: string; g: ExtractedGarment }>>();

  for (const img of images) {
    if (!img.extraction?.usable) continue;
    for (const g of img.extraction.garments) {
      const list = byCategory.get(g.category) ?? [];
      list.push({ imageId: img.imageId, g });
      byCategory.set(g.category, list);
    }
  }

  const out: MergedGarment[] = [];
  for (const [category, entries] of byCategory) {
    const byAttr = new Map<AttributeId, Array<{ imageId: string; a: ExtractedAttribute }>>();
    for (const { imageId, g } of entries) {
      for (const a of g.attributes) {
        const list = byAttr.get(a.attribute) ?? [];
        list.push({ imageId, a });
        byAttr.set(a.attribute, list);
      }
    }

    const byId = new Map(fields.map((f) => [f.id, f]));
    const attributes: MergedAttribute[] = [];
    for (const [id, cands] of byAttr) {
      const def = byId.get(id);
      // A field the user removed since this run: drop rather than crash.
      if (!def) continue;
      const merged = mergeAttribute(def, cands);
      if (merged) attributes.push(merged);
    }
    // Present in the order the user arranged their fields.
    const order = fields.map((f) => f.id);
    attributes.sort((a, b) => order.indexOf(a.attribute) - order.indexOf(b.attribute));

    const boxes: MergedGarment['boxes'] = {};
    for (const { imageId, g } of entries) boxes[imageId] = g.box;

    out.push({
      category,
      label: category.charAt(0).toUpperCase() + category.slice(1),
      detectedIn: entries.map((e) => e.imageId),
      regionConfidence: round2(entries.reduce((s, e) => s + e.g.confidence, 0) / entries.length),
      boxes,
      attributes,
    });
  }
  return out;
}

function mergeAttribute(
  def: FieldDef,
  cands: ReadonlyArray<{ imageId: string; a: ExtractedAttribute }>,
): MergedAttribute | null {
  const id = def.id as AttributeId;

  if (def.cardinality === 'multi') {
    // Union values; each keeps its highest confidence across images.
    const best = new Map<string, { confidence: number; imageId: string }>();
    for (const { imageId, a } of cands) {
      for (const v of a.values ?? []) {
        const prev = best.get(v);
        if (!prev || a.confidence > prev.confidence) best.set(v, { confidence: a.confidence, imageId });
      }
    }
    const ranked = [...best.entries()]
      .sort((x, y) => y[1].confidence - x[1].confidence)
      .slice(0, def.cap ?? 3);
    if (ranked.length === 0) return null;
    const confidence = round2(ranked.reduce((s, r) => s + r[1].confidence, 0) / ranked.length);
    const values = ranked.map((r) => r[0]);
    return {
      attribute: id, values, display: values.map((v) => displayOf(id, v)).join(', '),
      confidence, status: classify(id, confidence), source: 'vlm',
      evidenceImageId: ranked[0]![1].imageId, mergedFrom: cands.length, conflict: null,
    };
  }

  // Single-valued: confidence-weighted vote.
  const votes = new Map<string, { weight: number; best: { imageId: string; a: ExtractedAttribute } }>();
  for (const c of cands) {
    if (!c.a.value) continue;
    const e = votes.get(c.a.value) ?? { weight: 0, best: c };
    e.weight += c.a.confidence;
    if (c.a.confidence > e.best.a.confidence) e.best = c;
    votes.set(c.a.value, e);
  }
  const ranked = [...votes.entries()].sort((x, y) => y[1].weight - x[1].weight);
  const win = ranked[0];
  if (!win) return null;
  const up = ranked[1];

  // A near-tie goes to a human rather than being silently picked (§2.3).
  const margin = up ? (win[1].weight - up[1].weight) / win[1].weight : 1;
  const conflict = up && margin < 0.15
    ? { with: displayOf(id, up[0]), margin: round2(margin) } : null;

  let confidence = win[1].best.a.confidence;
  if (cands.length > 1) confidence = Math.min(0.99, confidence + Math.min(0.06, 0.02 * (cands.length - 1)));
  if (conflict) confidence = Math.min(confidence, 0.84);
  confidence = round2(confidence);

  return {
    attribute: id, value: win[0], display: displayOf(id, win[0]),
    confidence, status: classify(id, confidence), source: 'vlm',
    evidenceImageId: win[1].best.imageId, mergedFrom: cands.length, conflict,
  };
}

export function summarize(garments: readonly MergedGarment[], images: readonly ImageRecord[]) {
  const all = garments.flatMap((g) => g.attributes);
  const autoAccept = all.filter((a) => a.status === 'auto_accept').length;
  const gated = images.filter((i) => i.extraction && !i.extraction.usable).length;
  return {
    attributes: all.length,
    auto_accept: autoAccept,
    needs_review: all.filter((a) => a.status === 'needs_review').length,
    abstain: all.filter((a) => a.status === 'abstain').length,
    coverage_pct: all.length ? Math.round((autoAccept / all.length) * 100) : 0,
    images_submitted: images.length,
    images_gated: gated,
    images_failed: images.filter((i) => i.error).length,
  };
}
