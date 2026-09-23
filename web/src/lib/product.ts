import { GARMENTS } from './garments';
import { TAXONOMY, thresholdFor } from './taxonomy';
import type {
  AggregatedAttribute, Detection, ImageResult, Product, ProductGarment,
  RunSummary, Status, TaxonomyValue,
} from './types';
import type { GarmentCategory } from './garments';

const round2 = (n: number) => Math.round(n * 100) / 100;

function classify(attr: AggregatedAttribute['attribute'], confidence: number): Status {
  const t = thresholdFor(attr);
  if (confidence >= t.auto) return 'auto_accept';
  if (confidence < t.abstain) return 'abstain';
  return 'needs_review';
}

/** Merge one attribute across every image that evidenced it.
 *  A product is not an image — the back view knows the neckline the front hides
 *  (FEATURES.md §2.3), so evidence is pooled rather than taken from one shot. */
function mergeAttribute(
  attr: AggregatedAttribute['attribute'],
  candidates: readonly AggregatedAttribute[],
): AggregatedAttribute {
  const multi = candidates.filter((c) => c.kind === 'multi');

  if (multi.length > 0) {
    const def = TAXONOMY[multi[0].attribute];
    // A custom field has no taxonomy entry; fall back to the merged cap.
    const cap = def?.card === 'multi' ? def.cap : (multi[0].cap ?? 3);
    const best = new Map<string, { v: TaxonomyValue; confidence: number; imageId: string }>();
    for (const c of multi) {
      if (c.kind !== 'multi') continue;
      for (const v of c.values) {
        const prev = best.get(v.value);
        if (!prev || c.confidence > prev.confidence) {
          best.set(v.value, { v, confidence: c.confidence, imageId: c.evidenceImageId });
        }
      }
    }
    const ranked = [...best.values()].sort((a, b) => b.confidence - a.confidence).slice(0, cap);
    const confidence = round2(ranked.reduce((s, r) => s + r.confidence, 0) / ranked.length);
    return {
      kind: 'multi', attribute: multi[0].attribute, values: ranked.map((r) => r.v), cap,
      confidence, source: multi[0].source, evidenceImageId: ranked[0].imageId,
      status: classify(attr, confidence), conflict: null, candidates: multi.length,
    };
  }

  // Single-valued: confidence-weighted vote, highest total weight wins.
  const singles = candidates.filter((c) => c.kind === 'single');
  interface Vote { value: string; display: string; weight: number; best: AggregatedAttribute }
  const votes = new Map<string, Vote>();
  for (const c of singles) {
    if (c.kind !== 'single') continue;
    const e = votes.get(c.value) ?? { value: c.value, display: c.display, weight: 0, best: c };
    e.weight += c.confidence;
    if (c.confidence > e.best.confidence) e.best = c;
    votes.set(c.value, e);
  }
  const ranked = [...votes.values()].sort((a, b) => b.weight - a.weight);
  const win = ranked[0];
  const up = ranked[1];
  const winBest = win.best;
  if (winBest.kind !== 'single') throw new Error('unreachable');

  // Near-ties go to a human rather than being silently picked (§2.3).
  const margin = up ? (win.weight - up.weight) / win.weight : 1;
  const conflict = up && margin < 0.15
    ? { with: up.display, margin: round2(margin), note: 'near-tie across images' }
    : null;

  // Agreement across images is real evidence, so it lifts confidence.
  let confidence = winBest.confidence;
  if (singles.length > 1) {
    confidence = Math.min(0.99, confidence + Math.min(0.06, 0.02 * (singles.length - 1)));
  }
  if (conflict) confidence = Math.min(confidence, thresholdFor(attr).auto - 0.04);
  confidence = round2(confidence);

  return {
    kind: 'single', attribute: winBest.attribute, value: winBest.value, display: winBest.display,
    confidence, source: winBest.source, evidenceImageId: winBest.evidenceImageId,
    status: classify(attr, confidence), conflict, candidates: singles.length,
    hex: winBest.hex, secondary: winBest.secondary ?? null,
  };
}

/** Group detections by garment category — the same shirt seen in four shots is
 *  one garment, not four. */
export function buildProduct(
  id: string, name: string, perImage: readonly ImageResult[],
  detections: readonly Detection[], latencyMs: number,
): Product {
  const byCategory = new Map<GarmentCategory, Detection[]>();
  for (const d of detections) {
    const list = byCategory.get(d.category) ?? [];
    list.push(d);
    byCategory.set(d.category, list);
  }

  const garments: ProductGarment[] = [];
  for (const [category, dets] of byCategory) {
    const byAttr = new Map<AggregatedAttribute['attribute'], AggregatedAttribute[]>();
    for (const d of dets) {
      for (const a of d.attributes) {
        const list = byAttr.get(a.attribute) ?? [];
        list.push(a);
        byAttr.set(a.attribute, list);
      }
    }

    const order = ['color', ...GARMENTS[category].attributes];
    const attributes = [...byAttr.entries()]
      .map(([attr, cands]) => mergeAttribute(attr, cands))
      .sort((a, b) => order.indexOf(a.attribute) - order.indexOf(b.attribute));

    garments.push({
      id: `${id}_${category}`,
      category,
      label: GARMENTS[category].label,
      detections: dets,
      attributes,
      swatch: dets.find((d) => d.swatch)?.swatch ?? null,
      confidence: round2(dets.reduce((s, d) => s + d.confidence, 0) / dets.length),
    });
  }

  const all = garments.flatMap((g) => g.attributes);
  const autoAccept = all.filter((a) => a.status === 'auto_accept').length;
  const gated = perImage.filter((i) => i.qualityFlags.length > 0).length;
  const summary: RunSummary = {
    attributes: all.length,
    autoAccept,
    needsReview: all.filter((a) => a.status === 'needs_review').length,
    abstain: all.filter((a) => a.status === 'abstain').length,
    coveragePct: all.length ? Math.round((autoAccept / all.length) * 100) : 0,
    imagesSubmitted: perImage.length,
    imagesGated: gated,
    latencyMs,
  };

  return { id, name, imageIds: perImage.map((p) => p.imageId), garments, summary };
}
