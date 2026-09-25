/** Wire types for the Hanger API. These mirror the server's response shape
 *  exactly; nothing here is reshaped, so what you log is what was returned. */
export type GarmentCategory = 'shirt' | 'dress' | 'trousers' | 'skirt' | 'jacket' | 'shoes' | 'bag';
export type AttributeStatus = 'auto_accept' | 'needs_review' | 'abstain';
export type AttributeSource = 'classifier' | 'vlm' | 'human' | 'inherited';
export type ProviderId = 'anthropic' | 'openai' | 'gemini' | 'mock';
export interface BoundingBox {
    /** Normalized 0–1 against the source image. */
    readonly x: number;
    readonly y: number;
    readonly w: number;
    readonly h: number;
}
export interface Attribute {
    readonly attribute: string;
    /** Present on single-valued attributes. */
    readonly value?: string;
    /** Present on multi-valued attributes: taxonomy ids, e.g. `['pockets', 'pleats']`.
     *  `display` holds the joined display names. */
    readonly values?: readonly string[];
    readonly display: string;
    /** Calibrated 0–1. Compare against your thresholds, not a fixed number. */
    readonly confidence: number;
    readonly status: AttributeStatus;
    readonly source: AttributeSource;
    readonly evidenceImageId: string;
    /** How many images contributed to this value. */
    readonly mergedFrom: number;
    /** Set when a near-tie was flagged rather than silently resolved. */
    readonly conflict: {
        readonly with: string;
        readonly margin: number;
    } | null;
}
export interface Garment {
    readonly category: GarmentCategory;
    readonly label: string;
    readonly detectedIn: readonly string[];
    readonly regionConfidence: number;
    readonly boxes: Readonly<Record<string, BoundingBox>>;
    readonly attributes: readonly Attribute[];
}
export interface ImageRecord {
    readonly image_id: string;
    readonly filename: string;
    readonly usable: boolean;
    readonly quality_flags: readonly string[];
    /** Set when this one image failed; the rest of the product still returns. */
    readonly error?: string;
}
export interface ProductSummary {
    readonly attributes: number;
    readonly auto_accept: number;
    readonly needs_review: number;
    readonly abstain: number;
    readonly coverage_pct: number;
    readonly images_submitted: number;
    readonly images_gated: number;
    readonly images_failed: number;
}
export interface Product {
    readonly product_id: string;
    readonly name: string;
    readonly images: readonly ImageRecord[];
    readonly garments: readonly Garment[];
    readonly summary: ProductSummary;
}
export interface TagResponse {
    readonly request_id: string;
    readonly taxonomy_version: string;
    readonly provider: ProviderId;
    readonly model: string;
    readonly generated_at: string;
    readonly latency_ms: number;
    /** The set the results were saved to; null when not saved (no set requested, anonymous, or `save: false`). */
    readonly set: {
        readonly id: string;
        readonly name: string;
    } | null;
    readonly products: readonly Product[];
}
export interface ResultSet {
    readonly id: string;
    readonly name: string;
    readonly created_at: string;
    readonly updated_at: string;
}
export interface ResultSetSummary extends ResultSet {
    readonly product_count: number;
    readonly image_count: number;
    readonly summary: {
        readonly attributes: number;
        readonly auto_accept: number;
        readonly needs_review: number;
        readonly abstain: number;
        readonly coverage_pct: number;
    };
}
/** A product as saved in a set, with the run that produced it. */
export interface SavedProduct extends Product {
    readonly request_id: string;
    readonly provider: ProviderId;
    readonly model: string;
    readonly taxonomy_version: string;
    readonly created_at: string;
}
export interface Correction {
    readonly product_id: string;
    readonly category: GarmentCategory;
    readonly attribute: string;
    /** null means the reviewer rejected the value. */
    readonly value: string | null;
    readonly display: string | null;
    readonly updated_at: string;
}
export interface ResultSetDetail extends ResultSet {
    readonly products: readonly SavedProduct[];
    readonly corrections: readonly Correction[];
}
export interface FieldDef {
    readonly id: string;
    readonly label: string;
    readonly enabled: boolean;
    readonly cardinality: 'single' | 'multi';
    readonly cap?: number;
    readonly values: readonly string[];
    /** Empty means the field applies to every category. */
    readonly categories: readonly GarmentCategory[];
    readonly custom: boolean;
}
export interface Schema {
    readonly fields: readonly FieldDef[];
    readonly prompt: string | null;
    readonly default_prompt: string;
    readonly categories: readonly GarmentCategory[];
}
/** What `updateSchema()` and `resetSchema()` return: the stored fields and prompt. */
export interface SavedSchema {
    readonly fields: readonly FieldDef[];
    readonly prompt: string | null;
    readonly updated_at: string;
}
export interface Health {
    readonly status: string;
    readonly model: string;
    readonly taxonomy_version: string;
    readonly default_provider: ProviderId;
    /** False when the server has no MASTER_KEY: no accounts or stored keys. */
    readonly key_storage: boolean;
    /** The caller's account, or null when anonymous. */
    readonly user: {
        readonly id: string;
        readonly email: string;
        readonly name: string;
        readonly created_at: string;
    } | null;
    readonly providers: ReadonlyArray<{
        readonly id: ProviderId;
        readonly label: string;
        readonly keyUrl?: string;
        readonly keyPrefix?: string;
        readonly models: ReadonlyArray<{
            readonly id: string;
            readonly label: string;
        }>;
        readonly defaultModel: string;
        /** Usable by this caller right now. */
        readonly ready: boolean;
        /** Where the usable key comes from: the server's env, or your stored key. */
        readonly source: 'env' | 'byok' | null;
    }>;
    /** True when at least one real (non-mock) provider is ready. */
    readonly inference: boolean;
}
/** An image to tag. Accepts anything Node or the browser can produce. */
export interface ImageInput {
    /** Used to group images into products and returned on the record. */
    readonly filename: string;
    readonly data: Uint8Array | ArrayBuffer | Blob;
    /** Defaults to a guess from the filename extension. */
    readonly contentType?: string;
}
export type JobStatus = 'queued' | 'running' | 'completed' | 'failed' | 'canceled';
export interface SubmittedJob {
    readonly job_id: string;
    readonly status: JobStatus;
    readonly total_images: number;
    /** The set results are saved to; null when not saved (no set requested, anonymous, or `save: false`). */
    readonly set: {
        readonly id: string;
        readonly name: string;
    } | null;
}
export interface Job {
    readonly job_id: string;
    readonly status: JobStatus;
    readonly created_at: string;
    readonly updated_at: string;
    readonly progress: {
        readonly processed: number;
        readonly total: number;
        readonly failed: number;
        readonly pct: number;
    };
    readonly usage: {
        readonly input_tokens: number;
        readonly output_tokens: number;
    };
    /** Products finished so far; grows while the job runs. */
    readonly products: readonly Product[];
    /** Present only when status is `failed`. */
    readonly error?: string;
}
export interface JobSummary {
    readonly job_id: string;
    readonly status: JobStatus;
    readonly created_at: string;
    readonly processed_images: number;
    readonly total_images: number;
}
export interface Taxonomy {
    readonly taxonomy_version: string;
    readonly attributes: Readonly<Record<string, {
        readonly label: string;
        readonly cardinality: 'single' | 'multi';
        readonly cap?: number;
        readonly values: readonly string[];
    }>>;
    /** Which attributes apply to each garment category. */
    readonly categories: Readonly<Record<GarmentCategory, readonly string[]>>;
}
export interface SetImage {
    readonly data: ArrayBuffer;
    readonly contentType: string;
}
