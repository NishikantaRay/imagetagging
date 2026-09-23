import type { Attribute, Product, TagResponse } from './types.js';

/** Flatten a response into attribute rows — the shape most pipelines want
 *  before writing to a PIM or a warehouse. */
export interface AttributeRow {
  readonly product: string;
  readonly garment: string;
  readonly attribute: string;
  readonly value: string;
  readonly confidence: number;
  readonly status: Attribute['status'];
  readonly evidenceImage: string;
}

export function toRows(response: TagResponse): AttributeRow[] {
  const rows: AttributeRow[] = [];
  for (const product of response.products) {
    for (const garment of product.garments) {
      for (const attr of garment.attributes) {
        rows.push({
          product: product.name,
          garment: garment.label,
          attribute: attr.attribute,
          // For multi-valued attributes the server already joins the display names.
          value: attr.display,
          confidence: attr.confidence,
          status: attr.status,
          evidenceImage: attr.evidenceImageId,
        });
      }
    }
  }
  return rows;
}

/** Every attribute across the response, with its product and garment kept. */
export function collectAttributes(
  response: TagResponse,
): Array<{ product: Product; garment: string; attribute: Attribute }> {
  return response.products.flatMap((product) =>
    product.garments.flatMap((garment) =>
      garment.attributes.map((attribute) => ({
        product, garment: garment.label, attribute,
      }))));
}

/** Values that did not clear the auto-accept threshold. Route these to a
 *  human rather than writing them to the catalog. */
export function needsReview(response: TagResponse): AttributeRow[] {
  return toRows(response).filter((r) => r.status !== 'auto_accept');
}
