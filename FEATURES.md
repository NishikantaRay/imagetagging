# Catalog Enrichment Engine — Feature Specification

Extract structured, normalized attributes from product photography. Sold as an API
and a batch service to brands, marketplaces, and PIM/PXM vendors whose catalog
metadata is missing, inconsistent, or wrong — which wrecks search, filtering, and
recommendations.

- **Status:** pre-implementation spec
- **Last updated:** 2026-09-13

---

## 1. The Problem

A marketplace with 400,000 SKUs typically has:

- Attributes present on 20–40% of products, and only where a supplier bothered to fill a field
- The same concept spelled a dozen ways — `V-Neck`, `v neck`, `vneck`, `V Neckline`, `deep v`
- Free-text colors (`midnight`, `ocean`, `stone blue`) with no mapping to a filterable family
- Attributes copy-pasted from a sibling SKU and simply wrong
- No practical way to backfill — human tagging runs $0.15–$0.60 per SKU and takes months

Downstream damage: faceted search returns nothing, "filter by sleeve length" is unusable,
recommendation models train on noise, and merchandisers can't answer "how many
sleeveless midi dresses do we carry?"

This engine backfills and normalizes that metadata from the one asset every catalog
always has: the product photo.

---

## 2. Core Capabilities

### 2.1 Attribute Extraction

Given one or more product images, return a structured attribute set constrained to a
versioned taxonomy. No free-text invention — every value is a taxonomy id.

Attribute families at launch (apparel-first):

| Family | Examples |
|---|---|
| Silhouette / fit | slim, regular, relaxed, oversized, bodycon, a-line |
| Neckline | crew, v-neck, scoop, boat, halter, turtleneck, square, collared |
| Sleeve length | sleeveless, cap, short, elbow, three-quarter, long |
| Sleeve style | puff, bishop, raglan, bell, dolman, set-in |
| Length | cropped, hip, tunic, mini, midi, maxi |
| Pattern | solid, stripe, check, floral, polka dot, animal, geometric, tie-dye, colorblock |
| Color | dominant + secondary, mapped to a color family |
| Material appearance | denim, knit, leather-look, satin, lace, corduroy, fleece, mesh |
| Closure | pullover, button, zip, wrap, tie, snap |
| Occasion | casual, workwear, formal, athleisure, loungewear, party, outerwear |
| Detailing | pockets, ruffles, pleats, embroidery, sequins, distressing, cutouts |

Each returned attribute carries:

```json
{
  "attribute": "neckline",
  "value": "v_neck",
  "display": "V-Neck",
  "confidence": 0.94,
  "source": "classifier",
  "evidence_image_id": "img_002"
}
```

`source` is one of `classifier`, `vlm`, `human`, `inherited` — so a buyer can audit
where every value came from and set different trust policies per source.

### 2.2 Taxonomy & Normalization

The taxonomy is a first-class, versioned artifact — not hardcoded constants.

- **Category-scoped applicability.** `neckline` applies to tops and dresses, never to
  trousers. The engine never asks, and never returns, an inapplicable attribute.
- **Cardinality rules.** `neckline` is single-valued; `detailing` is multi-valued with a cap.
- **Synonym ingestion.** Map a customer's existing messy values onto canonical ids so
  their legacy data merges with new extractions instead of fighting it.
- **Color family binning.** Dominant color extracted in Lab space and binned to a
  configurable family set (12–16 families), so `#2F4B6E` and `midnight` both land on `blue`.
- **Per-tenant overrides.** A customer whose PIM calls it `Sleeve_Len` with values
  `SL/SS/LS` gets an output mapping applied at serialization time. Internals stay canonical.
- **Versioning.** Every result records `taxonomy_version`. A taxonomy change is a
  migration with a defined retag path, not a silent behavior change.

### 2.3 Multi-Image Product Aggregation

A product is not an image. A product is 3–8 images, and the attribute evidence is spread
across them — the back view knows the neckline the front view hides.

- Per-image extraction, then product-level aggregation
- Image role detection: primary / alternate / back / detail / on-model / flat-lay / packaging
- Confidence-weighted merge with conflict resolution (highest-confidence wins; near-ties
  are flagged for review rather than silently picked)
- Per-attribute provenance back to the specific image that supported it

### 2.4 Input Quality Gating

Catalogs with bad metadata also have bad images. The engine detects and routes them
rather than hallucinating attributes from a size chart.

Detected and flagged: size charts and infographics, packaging shots, swatch-only crops,
multi-product/lifestyle scenes, watermarked stock, severe crops, near-duplicates of an
already-processed image, and resolution below threshold.

### 2.5 Calibrated Confidence & Auto-Accept

The entire commercial pitch is "auto-accept above threshold, human-review the rest."
That is worthless if scores are uncalibrated, so confidence is fit against a held-out
labeled set (temperature / isotonic), per attribute — not taken raw from a softmax or
from a model asserting `0.9`.

Customers configure per-attribute thresholds. Output partitions into `auto_accept`,
`needs_review`, and `abstain`. **The engine abstains rather than guesses.** A wrong
attribute is more expensive than a missing one — it actively poisons search.

### 2.6 Batch Processing

The real volume. Nobody backfills 400k SKUs through a synchronous endpoint.

- Submit via CSV/JSONL manifest or S3/GCS/R2 prefix
- Async job with progress, ETA, and partial results while running
- Resumable, idempotent on image content hash — a re-run of a completed job costs nothing
- Per-row error reporting; one bad URL never fails a job
- Output as JSONL, CSV, or Parquet; optional direct write-back to a destination bucket
- Configurable concurrency and spend ceiling per job

### 2.7 Review & Correction UI

Where trust is actually earned, and where the data flywheel lives.

- Confidence-ascending work queue — reviewers see the least certain predictions first
- Keyboard-driven accept/correct/reject; image and prediction side by side
- Bulk operations over a filtered slice ("all items predicted `floral` under 0.7")
- Every correction is stored as labeled training data with reviewer attribution
- Inter-annotator agreement tracking on a sampled overlap set
- Per-attribute accuracy dashboards, sliced by category and confidence bucket

### 2.8 Incremental Learning

The cascade that makes unit economics improve over time:

1. A VLM labels a bootstrap set against the taxonomy
2. Lightweight heads train on frozen image embeddings using those labels
3. Production serves the cheap heads — milliseconds, near-zero marginal cost
4. Low-confidence cases route to the VLM
5. Human corrections feed back into the next training round

Competitors that only wrap a VLM stay pinned at VLM pricing forever. This does not.

### 2.9 Embedding-Derived Extras

Image embeddings are computed anyway. They unlock adjacent features at no extra
inference cost:

- Near-duplicate and exact-duplicate detection across the catalog
- Visual similarity search ("more like this")
- Catalog-wide consistency audit — find products whose stored attributes disagree with
  visually near-identical neighbors
- Outlier detection for images that belong to no known category cluster

---

## 3. Delivery Surfaces

### 3.1 Synchronous API
Single product, one or more image URLs or uploads, structured JSON back. For
PDP-time enrichment and new-product onboarding flows.

### 3.2 Batch API
Job submit / status / results. For backfills and nightly catalog syncs.

### 3.3 Webhooks
Job lifecycle events, and per-product events when a review decision changes a value.

### 3.4 Console
Batch job management, review queue, taxonomy editor, accuracy dashboards, API keys,
usage and spend.

### 3.5 Integrations (post-launch)
Shopify, Akeneo, Salsify, commercetools, BigCommerce — read products, write enriched
attributes back. Integration presence is what turns this from a tool into a purchase.

---

## 4. Cross-Cutting Requirements

**Multi-tenancy.** Hard tenant isolation on data, taxonomy overrides, models, and keys.

**Auditability.** Every attribute traces to model version, taxonomy version, source image,
and timestamp. Merchandising teams will ask "why does this say halter" and need an answer.

**Reproducibility.** Pinned model + taxonomy version means the same image yields the same
output. Version changes are explicit, announced, and separately addressable.

**Cost controls.** Per-tenant and per-job spend ceilings; cost attribution per request.

**Privacy.** Product imagery is commercially sensitive pre-launch. No cross-tenant training
without explicit opt-in. Configurable retention with hard delete.

**Rate limiting and backpressure.** Per-key quotas; batch jobs yield to synchronous traffic.

---

## 5. Explicitly Out of Scope (v1)

- Text/description-based extraction — image-only is the differentiator and the hard part
- Description or SEO copy generation — adjacent product, different buyer
- Size, measurement, or fit prediction from images
- Virtual try-on and garment transfer
- Counterfeit or brand-logo detection
- Non-apparel verticals (furniture, beauty, electronics) — architecture stays
  vertical-agnostic, but taxonomy and eval sets ship apparel-first

---

## 6. Success Criteria

**Quality.** Per-attribute accuracy measured against a hand-labeled eval set, reported
per attribute and per category — never as a single aggregate, which hides the failures
that matter. Target: ≥90% on high-signal attributes (color family, sleeve length, pattern),
≥80% on judgment attributes (fit, occasion), with calibration error under 5%.

**Coverage.** Percentage of catalog auto-accepted at the customer's threshold. This is
the number that actually gets bought — "we filled 78% of your empty neckline fields
without a human" is the sale.

**Cost.** Blended cost per product, trending down as the cascade shifts load off the VLM.

**Throughput.** Sustained products/hour per GPU on batch workloads.

---

## 7. Build Order

| Phase | Deliverable |
|---|---|
| 0 | Taxonomy schema, normalization layer, color binning, eval set |
| 1 | VLM extractor with schema-constrained output; sync API; eval harness |
| 2 | Embeddings + zero-shot heads; pgvector store; cascade routing |
| 3 | Batch service — manifests, workers, resumability, output formats |
| 4 | Review UI; correction capture; fine-tuned heads from collected labels |
| 5 | Quality gating, category gating, multi-image aggregation, tenant overrides |
| 6 | Console, webhooks, first platform integration |

Phase 0 is not optional and not a formality. Every phase after it is shaped by the
taxonomy, and retagging a full catalog because the schema shifted is the failure mode
that kills projects like this.
