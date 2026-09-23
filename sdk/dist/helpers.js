export function toRows(response) {
    const rows = [];
    for (const product of response.products) {
        for (const garment of product.garments) {
            for (const attr of garment.attributes) {
                rows.push({
                    product: product.name,
                    garment: garment.label,
                    attribute: attr.attribute,
                    value: attr.values
                        ? attr.values.map((v) => v.display).join('; ')
                        : attr.display,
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
export function collectAttributes(response) {
    return response.products.flatMap((product) => product.garments.flatMap((garment) => garment.attributes.map((attribute) => ({
        product, garment: garment.label, attribute,
    }))));
}
/** Values that did not clear the auto-accept threshold. Route these to a
 *  human rather than writing them to the catalog. */
export function needsReview(response) {
    return toRows(response).filter((r) => r.status !== 'auto_accept');
}
