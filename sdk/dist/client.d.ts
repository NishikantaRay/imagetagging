import type { Correction, FieldDef, Health, ImageInput, Job, JobSummary, ProviderId, ResultSet, ResultSetDetail, ResultSetSummary, SavedSchema, Schema, SetImage, SubmittedJob, TagResponse, Taxonomy } from './types.js';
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
    /** Append the results to this saved set. */
    setId?: string;
    /** Name for a new set. Ignored when `setId` is given. */
    setName?: string;
    /** With an API key, results are saved only when you pass `setId`,
     *  `setName` or `save: true`. `save: false` never saves. */
    save?: boolean;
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
     *  stem, so `SKU_front.jpg` and `SKU_back.jpg` merge into one result.
     *  Retried only on a 429: after a 5xx or a timeout the server may already
     *  have run (and billed) some of the images. */
    tag(images: readonly ImageInput[], options?: TagOptions): Promise<TagResponse>;
    /** Start a batch job and return at once. Poll with `getJob()` or use
     *  `waitForJob()`. When saving (see `TagOptions.save`), each finished
     *  product is saved to the job's set as it completes. Not retried: a retry
     *  could start a second job. */
    submitJob(images: readonly ImageInput[], options?: TagOptions): Promise<SubmittedJob>;
    /** Status, progress, token usage, and the products finished so far. */
    getJob(id: string, signal?: AbortSignal): Promise<Job>;
    /** Your 25 most recent jobs. */
    listJobs(signal?: AbortSignal): Promise<JobSummary[]>;
    /** Poll a job until it completes or fails. Resolves with the final job
     *  either way; check `job.status`. */
    waitForJob(id: string, options?: {
        intervalMs?: number;
        timeoutMs?: number;
        signal?: AbortSignal;
        onProgress?: (job: Job) => void;
    }): Promise<Job>;
    /** The built-in taxonomy: every attribute, its values, and which garment
     *  categories it applies to. */
    taxonomy(signal?: AbortSignal): Promise<Taxonomy>;
    /** Replace the account's field set (send every field you want to keep)
     *  and, optionally, the system instructions. `prompt: null` restores the
     *  default instructions. */
    updateSchema(fields: readonly FieldDef[], prompt?: string | null, signal?: AbortSignal): Promise<SavedSchema>;
    /** Restore the default fields and instructions. */
    resetSchema(signal?: AbortSignal): Promise<SavedSchema>;
    private upload;
    /** Service status, the active model, and which providers are usable. */
    health(signal?: AbortSignal): Promise<Health>;
    /** The account's current field set and instructions. */
    getSchema(signal?: AbortSignal): Promise<Schema>;
    /** Saved result sets, most recently updated first. */
    listSets(signal?: AbortSignal): Promise<ResultSetSummary[]>;
    /** One set with every saved product and the reviewer corrections. */
    getSet(id: string, signal?: AbortSignal): Promise<ResultSetDetail>;
    createSet(name: string, signal?: AbortSignal): Promise<ResultSet>;
    renameSet(id: string, name: string, signal?: AbortSignal): Promise<ResultSet>;
    /** Deletes the set, its products, corrections and stored images. */
    deleteSet(id: string, signal?: AbortSignal): Promise<void>;
    /** Remove one product, with its images and corrections, from a set. */
    deleteProduct(setId: string, productId: string, signal?: AbortSignal): Promise<void>;
    /** The original bytes of an image saved in a set. */
    getSetImage(setId: string, imageId: string, signal?: AbortSignal): Promise<SetImage>;
    /** Record a reviewer decision on one attribute. `value: null` records a
     *  rejection: the value was wrong and should be cleared downstream. */
    saveCorrection(setId: string, correction: {
        productId: string;
        category: string;
        attribute: string;
        value: string | null;
        display?: string | null;
    }, signal?: AbortSignal): Promise<Correction>;
    /** Undo a correction. Resolves quietly when there was none. */
    clearCorrection(setId: string, target: {
        productId: string;
        category: string;
        attribute: string;
    }, signal?: AbortSignal): Promise<void>;
    private request;
}
