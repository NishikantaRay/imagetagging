import type { Health, ImageInput, ProviderId, Schema, TagResponse } from './types.js';
export interface HangerOptions {
    /** `hng_live_…`, from the console. Falls back to HANGER_API_KEY. */
    apiKey?: string;
    /** Defaults to HANGER_BASE_URL, then http://localhost:4000. */
    baseUrl?: string;
    /** Per-request timeout in milliseconds. Default 120_000. */
    timeout?: number;
    /** Retries on 429 and 5xx. Default 2. */
    maxRetries?: number;
    /** Swap in a custom fetch, e.g. one with a proxy agent. */
    fetch?: typeof globalThis.fetch;
}
export interface TagOptions {
    /** Which engine runs the extraction. Defaults to the account's provider. */
    provider?: ProviderId;
    /** A specific model id; defaults to the provider's own default. */
    model?: string;
    signal?: AbortSignal;
}
export declare class Hanger {
    readonly baseUrl: string;
    private readonly apiKey;
    private readonly timeout;
    private readonly maxRetries;
    private readonly doFetch;
    constructor(options?: HangerOptions);
    /** Tag one or more products. Images are grouped into products by filename
     *  stem, so `SKU_front.jpg` and `SKU_back.jpg` merge into one result. */
    tag(images: readonly ImageInput[], options?: TagOptions): Promise<TagResponse>;
    /** Service status, the active model, and which providers are usable. */
    health(signal?: AbortSignal): Promise<Health>;
    /** The account's current field set and instructions. */
    getSchema(signal?: AbortSignal): Promise<Schema>;
    private request;
}
