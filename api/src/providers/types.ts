import type { ImageExtraction } from '../extractor.js';
import type { FieldDef } from '../schemaStore.js';

export type ProviderId = 'anthropic' | 'openai' | 'gemini' | 'mock';

export interface ProviderModel {
  readonly id: string;
  readonly label: string;
}

export interface ProviderInfo {
  readonly id: ProviderId;
  readonly label: string;
  /** Where a user gets a key; shown in the BYOK dialog. */
  readonly keyUrl?: string;
  readonly keyPrefix?: string;
  readonly models: readonly ProviderModel[];
  readonly defaultModel: string;
}

export interface ExtractRequest {
  readonly buffer: Buffer;
  readonly mediaType: string;
  readonly model?: string;
  readonly apiKey?: string;
  /** Stable per-product seed. Only the mock uses it: every image of a product
   *  must agree on which garments are present, or the merge invents a Dress
   *  alongside a Shirt from two shots of the same look. */
  readonly productSeed?: string;
  /** The active field set; the schema and prompt are built from it. */
  readonly fields: readonly FieldDef[];
  /** User-authored system instructions, when they have overridden the default. */
  readonly prompt?: string | null;
}

export interface VisionProvider {
  readonly info: ProviderInfo;
  /** True when this provider can run without a user-supplied key. */
  isConfigured(): boolean;
  extract(req: ExtractRequest): Promise<ImageExtraction>;
}
