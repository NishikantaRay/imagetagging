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
export declare function toRows(response: TagResponse): AttributeRow[];
/** Every attribute across the response, with its product and garment kept. */
export declare function collectAttributes(response: TagResponse): Array<{
    product: Product;
    garment: string;
    attribute: Attribute;
}>;
/** Values that did not clear the auto-accept threshold. Route these to a
 *  human rather than writing them to the catalog. */
export declare function needsReview(response: TagResponse): AttributeRow[];
