import type { UploadItem } from './types';

/** Catalog batches name files by SKU: `AW24-1042_front.jpg`, `AW24-1042_back.jpg`.
 *  Group on that stem so one upload can carry several products, the way a real
 *  backfill does. Files with no shared stem fall back to one product. */
export function groupIntoProducts(
  items: readonly UploadItem[],
): ReadonlyArray<{ key: string; name: string; items: UploadItem[] }> {
  if (items.length === 0) return [];

  const stemOf = (name: string): string | null => {
    const base = name.replace(/\.[a-z0-9]+$/i, '');
    // Split on the last separator that precedes a view word or index.
    const m = base.match(/^(.*?)[_\-\s]+(front|back|side|detail|alt|flat|model|\d{1,2})$/i);
    return m && m[1].length >= 2 ? m[1] : null;
  };

  const groups = new Map<string, UploadItem[]>();
  let anyStem = false;
  for (const it of items) {
    const stem = stemOf(it.file.name);
    if (stem) anyStem = true;
    const key = stem ?? '__single__';
    const list = groups.get(key) ?? [];
    list.push(it);
    groups.set(key, list);
  }

  // No recognizable SKU naming: treat the whole upload as one product.
  if (!anyStem) {
    return [{ key: 'product_1', name: 'Product 1', items: [...items] }];
  }

  // Ungrouped leftovers each become their own product rather than a junk bucket.
  const out: Array<{ key: string; name: string; items: UploadItem[] }> = [];
  for (const [key, list] of groups) {
    if (key === '__single__') {
      list.forEach((it, i) =>
        out.push({ key: `solo_${i}`, name: it.file.name.replace(/\.[a-z0-9]+$/i, ''), items: [it] }));
    } else {
      out.push({ key, name: key, items: list });
    }
  }
  return out;
}
