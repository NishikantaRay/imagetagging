'use client';

import { attributeLabel } from './taxonomy';
import type { Product } from './types';

/** Corrections applied by a reviewer, keyed `${garmentId}:${attribute}`. */
export type CorrectionMap = Record<string, { value: string | null; display: string | null }>;

interface Row {
  product: string;
  garment: string;
  attribute: string;
  value: string;
  confidence: string;
  status: string;
  source: string;
  evidence: string;
  corrected: string;
}

function toRows(products: readonly Product[], corrections: CorrectionMap): Row[] {
  const rows: Row[] = [];
  for (const p of products) {
    for (const g of p.garments) {
      for (const a of g.attributes) {
        const fix = corrections[`${g.id}:${a.attribute}`];
        // A rejected value is exported as empty rather than dropped, so a PIM
        // import can clear the field rather than silently leave a stale value.
        if (fix?.value === null) {
          rows.push({
            product: p.name, garment: g.label, attribute: attributeLabel(a.attribute),
            value: '', confidence: a.confidence.toFixed(2), status: 'rejected',
            source: 'human', evidence: a.evidenceImageId, corrected: 'yes',
          });
          continue;
        }
        const value = fix?.display
          ?? (a.kind === 'multi' ? a.values.map((v) => v.display).join('; ') : a.display);
        rows.push({
          product: p.name, garment: g.label, attribute: attributeLabel(a.attribute),
          value, confidence: a.confidence.toFixed(2),
          status: fix ? 'corrected' : a.status,
          source: fix ? 'human' : a.source,
          evidence: a.evidenceImageId,
          corrected: fix ? 'yes' : 'no',
        });
      }
    }
  }
  return rows;
}

const HEADERS: ReadonlyArray<[keyof Row, string]> = [
  ['product', 'product'], ['garment', 'garment'], ['attribute', 'attribute'],
  ['value', 'value'], ['confidence', 'confidence'], ['status', 'status'],
  ['source', 'source'], ['evidence', 'evidence_image'], ['corrected', 'corrected'],
];

/** RFC 4180 quoting: wrap when the cell holds a comma, quote or newline. */
function cell(v: string): string {
  return /[",\n\r]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v;
}

export function toCsv(products: readonly Product[], corrections: CorrectionMap): string {
  const rows = toRows(products, corrections);
  const head = HEADERS.map(([, label]) => label).join(',');
  const body = rows.map((r) => HEADERS.map(([key]) => cell(r[key])).join(',')).join('\n');
  return `${head}\n${body}\n`;
}

/** One object per product, with corrections folded in — the shape a PIM
 *  integration would actually consume. */
export function toJson(products: readonly Product[], corrections: CorrectionMap): string {
  return JSON.stringify({
    generated_at: new Date().toISOString(),
    products: products.map((p) => ({
      product: p.name,
      images: p.imageIds,
      coverage_pct: p.summary.coveragePct,
      garments: p.garments.map((g) => ({
        category: g.category,
        detected_in: g.detections.map((d) => d.imageId),
        attributes: g.attributes.map((a) => {
          const fix = corrections[`${g.id}:${a.attribute}`];
          const base = {
            attribute: a.attribute,
            confidence: a.confidence,
            status: fix ? (fix.value === null ? 'rejected' : 'corrected') : a.status,
            source: fix ? 'human' : a.source,
            evidence_image: a.evidenceImageId,
            merged_from: a.candidates,
          };
          if (fix?.value === null) return { ...base, value: null };
          if (fix?.display) return { ...base, value: fix.value, display: fix.display };
          return a.kind === 'multi'
            ? { ...base, values: a.values.map((v) => ({ value: v.value, display: v.display })) }
            : { ...base, value: a.value, display: a.display };
        }),
      })),
    })),
  }, null, 2);
}

/** Trigger a download without a server round trip. */
export function download(filename: string, contents: string, mime: string): void {
  const blob = new Blob([contents], { type: `${mime};charset=utf-8` });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  // Revoke on the next tick so the download has certainly started.
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
