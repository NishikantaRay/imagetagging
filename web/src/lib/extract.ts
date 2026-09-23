import { binToFamily, extractColors, toHex } from './color';
import {
  ATTRIBUTE_IDS, DISPLAY_ORDER, TAXONOMY, thresholdFor,
} from './taxonomy';
import type {
  AggregatedAttribute, AttributeId, ExtractionResult, ImagePrediction, ImageResult,
  ImageRole, QualityFlag, Source, Status, TaxonomyValue, UploadItem,
} from './types';

/* ---------- deterministic pseudo-randomness ---------- */

/** FNV-1a over (sampled) image bytes — a stable per-image seed, so the same
 *  image always yields the same mocked tags (§4 reproducibility). */
export function hashBytes(bytes: Uint8Array): number {
  let h = 0x811c9dc5;
  const step = Math.max(1, Math.floor(bytes.length / 4096));
  for (let i = 0; i < bytes.length; i += step) {
    h ^= bytes[i];
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return (Math.imul(h ^ bytes.length, 0x01000193) >>> 0) >>> 0;
}

/** mulberry32 */
export function makeRng(seed: number): () => number {
  let t = seed >>> 0;
  return () => {
    t = (t + 0x6d2b79f5) >>> 0;
    let x = Math.imul(t ^ (t >>> 15), 1 | t);
    x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x;
    return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
  };
}

const pick = <T,>(rng: () => number, arr: readonly T[]): T => arr[Math.floor(rng() * arr.length)];
const round2 = (n: number): number => Math.round(n * 100) / 100;

const ROLES: readonly ImageRole[] = ['alternate','back','detail','on_model','flat_lay'];

/* ---------- quality gating (§2.4) ---------- */

export function gateImage(
  item: UploadItem, rng: () => number, seen: ReadonlySet<number>,
): QualityFlag[] {
  const flags: QualityFlag[] = [];
  const ratio = item.width / item.height;
  // Shape-based verdicts win, so a wide banner reads as a size chart rather
  // than being mislabelled low-resolution.
  if (ratio > 2.2 || ratio < 0.4) flags.push('size_chart');
  else if (Math.min(item.width, item.height) < 256) flags.push('low_resolution');
  if (seen.has(item.hash)) flags.push('near_duplicate');
  // Mocked detectors only fire when nothing deterministic already did.
  if (flags.length === 0 && rng() > 0.9) {
    flags.push((['swatch_only','multi_product','packaging'] as const)[Math.floor(rng() * 3)]);
  }
  return flags;
}

/* ---------- per-image extraction ---------- */

export function extractFromImage(
  item: UploadItem, index: number, el: HTMLImageElement, seen: Set<number>,
): ImageResult {
  const rng = makeRng(item.hash);
  const qualityFlags = gateImage(item, rng, seen);
  seen.add(item.hash);

  const role: ImageRole = index === 0 ? 'primary' : pick(rng, ROLES);
  const base = {
    imageId: item.id, filename: item.file.name, role,
    width: item.width, height: item.height, qualityFlags,
  };
  if (qualityFlags.length > 0) {
    return { ...base, routed: 'excluded_from_aggregation', predictions: [] };
  }

  // Low-confidence work escalates from the cheap head to the VLM (§2.8).
  const routed: Source = rng() > 0.78 ? 'vlm' : 'classifier';
  const predictions: ImagePrediction[] = [];

  for (const attr of ATTRIBUTE_IDS) {
    if (rng() < 0.22) continue; // not every image evidences every attribute
    if (role === 'detail' && (['silhouette','length','occasion'] as AttributeId[]).includes(attr)) continue;
    if (role === 'back' && attr === 'closure' && rng() < 0.6) continue;

    const def = TAXONOMY[attr];
    const confidence = round2(0.55 + Math.pow(rng(), 0.42) * 0.44);

    if (def.card === 'multi') {
      const pool = [...def.values];
      const n = 1 + Math.floor(rng() * def.cap);
      const values: TaxonomyValue[] = [];
      for (let i = 0; i < n && pool.length > 0; i++) {
        values.push(pool.splice(Math.floor(rng() * pool.length), 1)[0]);
      }
      predictions.push({ kind: 'multi', attribute: attr, values, confidence, source: routed });
    } else {
      const chosen = pick(rng, def.values);
      predictions.push({
        kind: 'single', attribute: attr, value: chosen.value,
        display: chosen.display, confidence, source: routed,
      });
    }
  }

  // Color, from the actual pixels.
  const colors = extractColors(el);
  if (colors) {
    const dom = binToFamily(colors.dominant.rgb);
    const sec = colors.secondary ? binToFamily(colors.secondary.rgb) : null;
    predictions.push({
      kind: 'single', attribute: 'color',
      value: dom.family.id, display: dom.family.label,
      confidence: round2(Math.min(0.98, dom.confidence)),
      source: 'classifier', hex: toHex(colors.dominant.rgb),
      secondary: sec && colors.secondary
        ? { value: sec.family.id, display: sec.family.label, hex: toHex(colors.secondary.rgb) }
        : null,
    });
  }

  return { ...base, routed, predictions };
}

/* ---------- product-level aggregation (§2.3) ---------- */

function classify(attr: AggregatedAttribute['attribute'], confidence: number): Status {
  const t = thresholdFor(attr);
  if (confidence >= t.auto) return 'auto_accept';
  if (confidence < t.abstain) return 'abstain';
  return 'needs_review';
}

type Candidate = ImagePrediction & { readonly imageId: string };

export function aggregate(perImage: readonly ImageResult[]): AggregatedAttribute[] {
  const usable = perImage.filter((i) => i.qualityFlags.length === 0);
  const byAttr = new Map<string, Candidate[]>();
  for (const img of usable) {
    for (const p of img.predictions) {
      const list = byAttr.get(p.attribute) ?? [];
      list.push({ ...p, imageId: img.imageId });
      byAttr.set(p.attribute, list);
    }
  }

  const out: AggregatedAttribute[] = [];
  for (const [, cands] of byAttr) {
    const multi = cands.filter((c): c is Candidate & { kind: 'multi' } => c.kind === 'multi');

    if (multi.length > 0) {
      // Union values; each value keeps its highest confidence across images.
      const attr = multi[0].attribute;
      const def = TAXONOMY[attr];
      const cap = def.card === 'multi' ? def.cap : 3;
      const merged = new Map<string, { v: TaxonomyValue; confidence: number; imageId: string; source: Source }>();
      for (const c of multi) {
        for (const val of c.values) {
          const prev = merged.get(val.value);
          if (!prev || c.confidence > prev.confidence) {
            merged.set(val.value, { v: val, confidence: c.confidence, imageId: c.imageId, source: c.source });
          }
        }
      }
      const ranked = [...merged.values()].sort((a, b) => b.confidence - a.confidence).slice(0, cap);
      const confidence = round2(ranked.reduce((s, r) => s + r.confidence, 0) / ranked.length);
      out.push({
        kind: 'multi', attribute: attr, values: ranked.map((r) => r.v), cap,
        confidence, source: ranked[0].source, evidenceImageId: ranked[0].imageId,
        status: classify(attr, confidence), conflict: null, candidates: multi.length,
      });
      continue;
    }

    // Single-valued: confidence-weighted vote across images.
    const singles = cands.filter((c): c is Candidate & { kind: 'single' } => c.kind === 'single');
    if (singles.length === 0) continue;
    const attr = singles[0].attribute;

    interface Vote {
      value: string; display: string; weight: number;
      best: Candidate & { kind: 'single' };
    }
    const votes = new Map<string, Vote>();
    for (const c of singles) {
      const e = votes.get(c.value) ?? { value: c.value, display: c.display, weight: 0, best: c };
      e.weight += c.confidence;
      if (c.confidence > e.best.confidence) e.best = c;
      votes.set(c.value, e);
    }
    const ranked = [...votes.values()].sort((a, b) => b.weight - a.weight);
    const win = ranked[0], up = ranked[1];

    // A near-tie is flagged for review rather than silently picked (§2.3).
    const margin = up ? (win.weight - up.weight) / win.weight : 1;
    const conflict = up && margin < 0.15
      ? { with: up.display, margin: round2(margin), note: 'near-tie — flagged for review' }
      : null;

    let confidence = win.best.confidence;
    if (singles.length > 1) {
      confidence = Math.min(0.99, confidence + Math.min(0.06, 0.02 * (singles.length - 1)));
    }
    if (conflict) confidence = Math.min(confidence, thresholdFor(attr).auto - 0.04);
    confidence = round2(confidence);

    out.push({
      kind: 'single', attribute: attr, value: win.value, display: win.display,
      confidence, source: win.best.source, evidenceImageId: win.best.imageId,
      status: classify(attr, confidence), conflict, candidates: singles.length,
      hex: win.best.hex, secondary: win.best.secondary ?? null,
    });
  }

  out.sort((a, b) => DISPLAY_ORDER.indexOf(a.attribute) - DISPLAY_ORDER.indexOf(b.attribute));
  return out;
}

/** Least-certain first, so what needs a human sits at the top (§2.7).
 *  Abstains outrank reviews, which outrank settled rows; confidence breaks ties. */
const STATUS_RANK: Record<Status, number> = { abstain: 0, needs_review: 1, auto_accept: 2 };

export function sortForQueue(
  attributes: readonly AggregatedAttribute[],
): AggregatedAttribute[] {
  return [...attributes].sort((a, b) => {
    const byStatus = STATUS_RANK[a.status] - STATUS_RANK[b.status];
    if (byStatus !== 0) return byStatus;
    if (a.confidence !== b.confidence) return a.confidence - b.confidence;
    return DISPLAY_ORDER.indexOf(a.attribute) - DISPLAY_ORDER.indexOf(b.attribute);
  });
}

export function summarize(
  perImage: readonly ImageResult[], attributes: readonly AggregatedAttribute[], latencyMs: number,
): ExtractionResult['summary'] {
  const autoAccept = attributes.filter((a) => a.status === 'auto_accept').length;
  const gated = perImage.filter((i) => i.qualityFlags.length > 0).length;
  return {
    attributes: attributes.length,
    autoAccept,
    needsReview: attributes.filter((a) => a.status === 'needs_review').length,
    abstain: attributes.filter((a) => a.status === 'abstain').length,
    coveragePct: attributes.length ? Math.round((autoAccept / attributes.length) * 100) : 0,
    imagesSubmitted: perImage.length,
    imagesGated: gated,
    latencyMs,
  };
}
