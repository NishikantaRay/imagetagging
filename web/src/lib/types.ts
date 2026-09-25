/** Domain types for the Catalog Enrichment Engine demo. */

export type AttributeId =
  | 'silhouette' | 'neckline' | 'sleeve_length' | 'sleeve_style' | 'length'
  | 'pattern' | 'material' | 'closure' | 'occasion' | 'detailing';

/** `color` is derived from pixels rather than the mocked taxonomy, so it sits
 *  outside AttributeId but still appears in output. */
export type OutputAttributeId = AttributeId | 'color';

export type Source = 'classifier' | 'vlm' | 'human' | 'inherited';
export type Status = 'auto_accept' | 'needs_review' | 'abstain';
export type ImageRole =
  | 'primary' | 'alternate' | 'back' | 'detail' | 'on_model' | 'flat_lay' | 'packaging';

export type QualityFlag =
  | 'size_chart' | 'packaging' | 'swatch_only'
  | 'multi_product' | 'low_resolution' | 'near_duplicate';

export interface TaxonomyValue {
  readonly value: string;
  readonly display: string;
}

export interface SingleValuedDef {
  readonly label: string;
  readonly card: 'single';
  readonly values: readonly TaxonomyValue[];
}

export interface MultiValuedDef {
  readonly label: string;
  readonly card: 'multi';
  readonly cap: number;
  readonly values: readonly TaxonomyValue[];
}

export type AttributeDef = SingleValuedDef | MultiValuedDef;

/** A single uploaded image plus the metadata the pipeline needs. */
export interface UploadItem {
  readonly id: string;
  /** For a saved-set image (`remote`), an empty placeholder carrying the name. */
  readonly file: File;
  readonly hash: number;
  /** A blob: URL for a local upload, or the API URL of a saved-set image. */
  readonly url: string;
  /** 0 for saved-set images, which are never downloaded up front. */
  readonly width: number;
  readonly height: number;
  /** A saved-set image, served by the API. Its bytes aren't held in the page,
   *  so it can be shown but not re-tagged. */
  readonly remote?: boolean;
}

export interface SecondaryColor {
  readonly value: string;
  readonly display: string;
  readonly hex: string;
}

/** Per-image prediction, before product-level aggregation. */
export type ImagePrediction =
  | {
      readonly kind: 'single';
      readonly attribute: OutputAttributeId;
      readonly value: string;
      readonly display: string;
      readonly confidence: number;
      readonly source: Source;
      readonly hex?: string;
      readonly secondary?: SecondaryColor | null;
    }
  | {
      readonly kind: 'multi';
      readonly attribute: AttributeId;
      readonly values: readonly TaxonomyValue[];
      readonly confidence: number;
      readonly source: Source;
    };

export interface ImageResult {
  readonly imageId: string;
  readonly filename: string;
  readonly role: ImageRole;
  readonly width: number;
  readonly height: number;
  readonly qualityFlags: readonly QualityFlag[];
  readonly routed: Source | 'excluded_from_aggregation';
  readonly predictions: readonly ImagePrediction[];
}

export interface Conflict {
  readonly with: string;
  readonly margin: number;
  readonly note: string;
}

/** Product-level attribute after confidence-weighted merge across images. */
export type AggregatedAttribute =
  | {
      readonly kind: 'single';
      readonly attribute: OutputAttributeId;
      readonly value: string;
      readonly display: string;
      readonly confidence: number;
      readonly source: Source;
      readonly evidenceImageId: string;
      readonly status: Status;
      readonly conflict: Conflict | null;
      readonly candidates: number;
      readonly hex?: string;
      readonly secondary?: SecondaryColor | null;
    }
  | {
      readonly kind: 'multi';
      readonly attribute: AttributeId;
      readonly values: readonly TaxonomyValue[];
      readonly cap: number;
      readonly confidence: number;
      readonly source: Source;
      readonly evidenceImageId: string;
      readonly status: Status;
      readonly conflict: null;
      readonly candidates: number;
    };

export interface RunSummary {
  readonly attributes: number;
  readonly autoAccept: number;
  readonly needsReview: number;
  readonly abstain: number;
  readonly coveragePct: number;
  readonly imagesSubmitted: number;
  readonly imagesGated: number;
  readonly latencyMs: number;
}

export interface ExtractionResult {
  readonly perImage: readonly ImageResult[];
  readonly attributes: readonly AggregatedAttribute[];
  readonly summary: RunSummary;
}

export type { SortMode } from './taxonomy';

/* ---------- per-garment detection (Pixyle-style) ---------- */

import type { Box, GarmentCategory } from './garments';

/** One garment found inside one image, with its own scoped attribute set. */
export interface Detection {
  readonly id: string;
  readonly imageId: string;
  readonly category: GarmentCategory;
  readonly label: string;
  /** Normalized box over the source image. */
  readonly box: Box;
  /** Detector confidence for the region itself, distinct from attribute confidence. */
  readonly confidence: number;
  readonly attributes: readonly AggregatedAttribute[];
  /** Dominant colour sampled from inside the box. */
  readonly swatch: string | null;
}

export interface DetectionResult {
  readonly perImage: readonly ImageResult[];
  readonly detections: readonly Detection[];
  readonly summary: RunSummary;
}

/* ---------- product-level merge across images ---------- */

/** One garment identity, tracked across every image it appears in. */
export interface ProductGarment {
  readonly id: string;
  readonly category: GarmentCategory;
  readonly label: string;
  /** Every detection of this garment, one per image it was found in. */
  readonly detections: readonly Detection[];
  /** Merged attributes: best evidence across images wins. */
  readonly attributes: readonly AggregatedAttribute[];
  readonly swatch: string | null;
  /** Mean region confidence across detections. */
  readonly confidence: number;
}

export interface Product {
  readonly id: string;
  readonly name: string;
  readonly imageIds: readonly string[];
  readonly garments: readonly ProductGarment[];
  readonly summary: RunSummary;
}
