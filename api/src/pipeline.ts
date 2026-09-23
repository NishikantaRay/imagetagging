import type { ImageExtraction } from './extractor.js';
import type { VisionProvider } from './providers/index.js';
import { mergeProduct, summarize, type ImageRecord } from './merge.js';
import type { ProductResult } from './jobs.js';

export interface InputImage {
  imageId: string;
  filename: string;
  buffer: Buffer;
  mediaType: string;
}

export interface ProductInput {
  productId: string;
  name: string;
  images: InputImage[];
}

/** Run at most `limit` extractions at once — batch jobs must yield to
 *  synchronous traffic rather than saturating the API (§4 backpressure). */
async function mapLimit<T, R>(
  items: readonly T[], limit: number, fn: (item: T, i: number) => Promise<R>,
): Promise<R[]> {
  const results = new Array<R>(items.length);
  let next = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    for (;;) {
      const i = next++;
      if (i >= items.length) return;
      results[i] = await fn(items[i]!, i);
    }
  });
  await Promise.all(workers);
  return results;
}

export interface RunOptions {
  concurrency?: number;
  model?: string;
  apiKey?: string;
  fields: readonly import('./schemaStore.js').FieldDef[];
  prompt?: string | null;
  onImageDone?: (failed: boolean, usage: { inputTokens: number; outputTokens: number }) => void;
}

/** Extract every image of a product, then merge. One bad image never fails the
 *  product — its error is recorded per row (§2.6). */
export async function runProduct(
  provider: VisionProvider, product: ProductInput, opts: RunOptions,
): Promise<ProductResult> {
  const records = await mapLimit(product.images, opts.concurrency ?? 4, async (img) => {
    const record: ImageRecord = { imageId: img.imageId, filename: img.filename, extraction: null };
    try {
      record.extraction = await provider.extract({
        buffer: img.buffer, mediaType: img.mediaType,
        model: opts.model, apiKey: opts.apiKey,
        // Seeded by name, not id: ids are random, and the mock must stay deterministic.
        productSeed: product.name,
        fields: opts.fields, prompt: opts.prompt,
      });
      opts.onImageDone?.(false, record.extraction.usage);
    } catch (err) {
      record.error = err instanceof Error ? err.message : String(err);
      opts.onImageDone?.(true, { inputTokens: 0, outputTokens: 0 });
    }
    return record;
  });

  const garments = mergeProduct(records, opts.fields);
  return {
    product_id: product.productId,
    name: product.name,
    images: records.map((r) => ({
      image_id: r.imageId,
      filename: r.filename,
      usable: r.extraction?.usable ?? false,
      quality_flags: r.extraction?.qualityFlags ?? [],
      ...(r.error ? { error: r.error } : {}),
    })),
    garments,
    summary: summarize(garments, records),
  };
}

export type { ImageExtraction };
