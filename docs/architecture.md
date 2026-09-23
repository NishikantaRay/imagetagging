# Architecture

This document follows one tagging request through the system, from uploaded
files to routed attributes. Section references (§) point to
[FEATURES.md](../FEATURES.md).

## Components

```
┌──────────────┐   cookie session    ┌──────────────────────────────────────────┐
│ web/ console │ ──────────────────► │ api/  (Express, :4000)                   │
│ (Next.js)    │                     │                                          │
└──────────────┘                     │  auth middleware ─► resolve() ─► route   │
┌──────────────┐   Bearer hng_live_… │        │                │                │
│ @hanger/sdk  │ ──────────────────► │   users.json      keys.json (AES-GCM)    │
└──────────────┘                     │   api-keys.json   schemas.json           │
┌──────────────┐   anonymous         │                                          │
│ curl / other │ ──────────────────► │  pipeline ─► provider.extract() ─► merge │
└──────────────┘                     └──────────────┬───────────────────────────┘
                                                    │ one call per image
                                   ┌────────────────┼────────────────┐
                                   ▼                ▼                ▼
                              Anthropic          OpenAI           Gemini     (+ mock, offline)
```

| Module | File | Responsibility |
|---|---|---|
| HTTP layer | [api/src/server.ts](../api/src/server.ts) | Routes, auth middleware, upload limits, filename grouping, request resolution, error envelope |
| Pipeline | [api/src/pipeline.ts](../api/src/pipeline.ts) | Runs extraction for every image of a product with bounded concurrency, isolates failures, then merges |
| Providers | [api/src/providers/](../api/src/providers/) | One adapter per vision model vendor, all behind `VisionProvider` |
| Prompt | [api/src/providers/prompt.ts](../api/src/providers/prompt.ts) | System prompt assembly (instructions plus field vocabulary), tolerant JSON parsing |
| Output schema | [api/src/schema.ts](../api/src/schema.ts) | Builds the JSON Schema that constrains model output from the active field set |
| Normalization | [api/src/extractor.ts](../api/src/extractor.ts) | `normalize()`: validates raw model output and drops anything off-taxonomy or inapplicable |
| Merge | [api/src/merge.ts](../api/src/merge.ts) | Pools per-image garments into product-level garments; conflict detection; summary |
| Taxonomy | [api/src/taxonomy.ts](../api/src/taxonomy.ts) | Built-in attributes, category applicability, thresholds, display names |
| Field store | [api/src/schemaStore.ts](../api/src/schemaStore.ts) | Per-user editable field set and custom prompt |
| Jobs | [api/src/jobs.ts](../api/src/jobs.ts) | In-memory batch job store with 1-hour TTL |
| Auth | [api/src/auth.ts](../api/src/auth.ts), [apiKeys.ts](../api/src/apiKeys.ts), [keystore.ts](../api/src/keystore.ts) | Accounts and sessions, SDK keys, encrypted provider keys |

## Request lifecycle (`POST /v1/tag`)

### 1. Authenticate

The global middleware runs **only when `MASTER_KEY` is set**. Otherwise every
request is anonymous.

- `Authorization: Bearer hng_live_…`: the key is SHA-256 hashed and compared in
  constant time against `api-keys.json`. An unknown key returns **401
  immediately**. It does not fall back to anonymous.
- Otherwise, if a `ce_session` cookie holds a valid JWT, `req.user` is set.
- Otherwise the request continues anonymously.

### 2. Resolve provider, key, fields and prompt

`resolve(req)` in [server.ts](../api/src/server.ts) decides what the request
runs with:

| Setting | Precedence (first match wins) |
|---|---|
| Provider | body `provider` → query `?provider=` → `DEFAULT_PROVIDER` |
| Model | body `model` → query `?model=` → the provider's `defaultModel` |
| Provider API key | `x-provider-key` header → the user's stored BYOK key → the server env var (read inside the provider SDK) |
| Fields and prompt | the signed-in user's saved schema → built-in defaults with the default prompt |

`DEFAULT_PROVIDER` is fixed at startup as the first of `anthropic`, `openai`
or `gemini` that has an env key, or `mock` if none does.

An unknown provider id fails with `400 invalid_request`. When `MASTER_KEY` is
set, **anonymous** callers may not fall back to env keys (`401`) unless the
provider is `mock` or they send `x-provider-key`. If there is no usable key at
all, the request fails with `503 missing_credentials`.

### 3. Group files into products

Uploads come in as `multipart/form-data` with repeated `images` fields (max 24
files, 8 MB each, in memory). `groupByStem()` splits the filename, minus its
extension, on a trailing view suffix:

```
^(.*?)[_\-\s]+(front|back|side|detail|alt|flat|model|\d{1,2})$     (case-insensitive)
```

| Filename | Stem | Product |
|---|---|---|
| `AW24-1042_front.jpg` | `AW24-1042` | A |
| `AW24-1042_back.png` | `AW24-1042` | A |
| `AW24-1042-3.jpg` | `AW24-1042` | A |
| `AW24-2288_side.jpg` | `AW24-2288` | B |
| `hero.jpg` | `hero` (no suffix, whole name) | C |

Image ids (`img_…`) and product ids (`prod_…`) are random, 12 hex characters
each, and unique across requests, so a saved set can collect many runs.
Products keep first-seen order.

### 4. Extract, one provider call per image

`runProduct()` runs `provider.extract()` for each image through `mapLimit`:

- concurrency is **4** for synchronous `/v1/tag` and **2** for batch jobs, so
  batch work yields to synchronous traffic (§4)
- products run **one after another**; images within a product run in parallel
- an exception on one image is recorded as `images[].error` and counted as
  failed. The product still merges from the other images (§2.6)

Each provider sends:

- **system**: the user's prompt (or `DEFAULT_PROMPT`), then the taxonomy
  version, per-category applicable fields and every allowed value. The
  vocabulary is always appended, so a custom prompt never has to restate it.
- **user**: the image (base64) and the line
  `Extract the garments and their attributes from this product photo.`
- **response format**: the JSON Schema from `buildSchema(fields)`, where every
  attribute value is an `enum`

The model returns, per image:

```json
{
  "image_quality": { "usable": true, "flags": [] },
  "garments": [
    {
      "category": "shirt",
      "confidence": 0.93,
      "box": { "x": 0.21, "y": 0.10, "w": 0.55, "h": 0.42 },
      "attributes": {
        "neckline":  { "value": "v_neck", "confidence": 0.91 },
        "detailing": { "value": ["pockets"], "confidence": 0.72 }
      }
    }
  ]
}
```

### 5. Normalize (defence in depth)

The schema constrains the model, but `normalize()` still checks everything,
because some providers treat schemas loosely (OpenAI runs with
`strict: false`):

- `image_quality.usable === false` → no garments, and the image is excluded
  from the merge (it is "gated", §2.4)
- unknown garment categories are dropped
- attributes are dropped when they are disabled, unknown, not applicable to
  the category, or valued outside the field's enum
- multi-valued fields keep only valid values, truncated to `cap` (default 3)
- confidences are clamped to [0, 1], and a non-numeric one becomes `0.5`
- boxes are clamped inside the unit square, and a zero width or height becomes `0.5`
- each attribute gets a `status` from `classify()` (see thresholds below) and
  `source: "vlm"`
- attributes are sorted in the user's field order

### 6. Merge the images into a product (§2.3)

`mergeProduct()` groups garments **by category across all usable images**.
Two shirts in one photo therefore collapse into a single `shirt` garment.
For each garment:

- `detectedIn`: the image ids where it appeared
- `boxes`: `{ imageId: box }`, the last box seen per image
- `regionConfidence`: the mean detection confidence

Then each attribute merges according to its cardinality.

**Single-valued fields: confidence-weighted vote**

1. Each candidate votes for its value with weight = its confidence.
2. The value with the highest total weight wins.
3. `margin = (w_winner − w_runner_up) / w_winner`. If a runner-up exists and
   `margin < 0.15`, the attribute gets `conflict: { with, margin }`.
4. Confidence starts at the **highest single-image confidence for the winning
   value**, then:
   - it gains `min(0.06, 0.02 × (n − 1))`, where `n` is the number of images
     that reported this attribute, capped at `0.99`
   - it is capped at `0.84` when there is a conflict, which keeps a near-tie
     out of `auto_accept`
5. The status is recomputed from the final confidence.
6. `evidenceImageId` is the image with the highest confidence for the winning value.

Worked example, `neckline` across three shots:

| Image | Value | Confidence |
|---|---|---|
| image 1 (front) | `v_neck` | 0.90 |
| image 2 (back) | `v_neck` | 0.80 |
| image 3 (detail) | `scoop` | 0.85 |

Weights: `v_neck` = 1.70, `scoop` = 0.85. Margin = 0.5, so there is no
conflict. Confidence = 0.90 + min(0.06, 0.04) = **0.94** → `auto_accept`
(neckline threshold 0.88). Evidence: image 1. `mergedFrom: 3`.

**Multi-valued fields: union**

The values from every image are unioned. Each value keeps its highest
confidence across images, and the top `cap` values by confidence are kept.
The merged confidence is the **mean** of the kept values' confidences.
Multi-valued fields never get a conflict.

### 7. Summarize

For each product, `summarize()` returns counts of `auto_accept`,
`needs_review` and `abstain`, plus `coverage_pct` (the share of attributes
auto-accepted, the §6 "coverage" metric), `images_submitted`, `images_gated`
(the model marked them unusable) and `images_failed` (the call threw).

## Confidence routing (§2.5)

`classify(attribute, confidence)`:

```
confidence ≥ auto     → auto_accept
confidence < abstain  → abstain
otherwise             → needs_review
```

The per-attribute thresholds are in [taxonomy-and-fields.md](taxonomy-and-fields.md#thresholds).
Custom fields use the default (0.88 / 0.55).

> Confidence is currently the model's self-reported number, steered by the
> prompt. The spec's per-attribute calibration against a held-out set (§2.5)
> is not implemented yet.

## Batch jobs (`POST /v1/jobs`)

The route takes the same input as `/v1/tag`. It responds `202` immediately
and then runs the products in a detached async loop in the same process:

```
queued ──► running ──► completed
                  └──► failed      (only if something outside per-image handling throws)
```

After every image it increments `processed_images` and `failed_images` and
adds up token `usage`. After every product it appends the result to
`products`, so `GET /v1/jobs/:id` returns partial results while the job is
running. Each job records its creator (`owner`, a user id or `null`), and the job
routes only show a caller their own jobs. Jobs are kept in a `Map` and swept
an hour after creation, and
**all jobs are lost on restart**. The `canceled` status exists in the type,
but nothing sets it.

## Saved result sets

Signed-in runs are saved to a **set**, a named collection that a user can keep
adding to ([api/src/sets.ts](../api/src/sets.ts), [api/src/db.ts](../api/src/db.ts)).

```
sets ─┬─< set_products   one row per product: the full ProductResult JSON, the run
      │                  that made it (request_id, provider, model, taxonomy_version)
      │                  and summary counts for fast listing
      ├─< set_images     id, filename, media type, sha256, size → file at IMAGES_DIR/<sha256>
      └─< corrections    (product_id, category, attribute) → value | null (rejected)
```

- Deletes cascade: set → products → images and corrections. Image files are
  removed once no row references their hash, so a photo shared by two sets
  survives deleting one of them.
- The files are written before the row that points at them. A crash can leave
  an orphan file, but never a row pointing at a missing file.
- The schema is migrated on startup through `PRAGMA user_version`. To change
  it, append to `MIGRATIONS` in `db.ts`; never edit an existing entry.
- This uses Node's built-in `node:sqlite`, so it needs Node **22.5+** and has
  no native dependency. Node prints an `ExperimentalWarning` at startup.

## Sample content (outside the API)

Titles, copy, SEO fields, FAQs, alt text, shot details, translations, channel
titles, PIM mapping and smart fields are **not** produced by the API. A
deterministic template generator builds them from a product's merged tags,
applying reviewer corrections and the configurable content rules:

- in the console: [web/src/lib/enrich.ts](../web/src/lib/enrich.ts), with the
  readiness score in [web/src/lib/readiness.ts](../web/src/lib/readiness.ts)
- in the SDK: [sdk/src/content.ts](../sdk/src/content.ts) (`generateContent()`)

No model is involved and nothing is sent anywhere. Moving this server-side
(for example as a model-backed `/v1/content` endpoint) would let edits and
approvals be saved with a set.

## Persistence

All state is JSON on local disk, written synchronously with mode `0600`. Each
read reloads the whole file.

| File (default path, relative to the API's cwd) | Env override | Contents |
|---|---|---|
| `.data/users.json` | `USERS_PATH` | Users with scrypt salt and hash |
| `.data/api-keys.json` | `API_KEYS_PATH` | SDK keys: SHA-256 hash, 8-char hint, `last_used_at` |
| `.data/keys.json` | `KEYSTORE_PATH` | Provider BYOK keys, AES-256-GCM (`iv`, `tag`, `ciphertext`) |
| `.data/schemas.json` | `SCHEMA_PATH` | Per-user fields and custom prompt |
| `.data/hanger.db` | `DB_PATH` | SQLite (WAL): saved result sets, products, image metadata, corrections |
| `.data/images/<sha256>` | `IMAGES_DIR` | Image bytes for saved sets, stored once per unique content |

The JSON files have no locking, so concurrent writers can lose updates. This storage is
fine for a single-process prototype and should be replaced before multi-instance
deployment. See [known-issues.md](known-issues.md).

## Cost characteristics

- One model call per image, with `max_tokens` / `max_output_tokens` of 8000.
- Anthropic: the system block, which holds the whole vocabulary, is marked
  `cache_control: { type: "ephemeral" }`, so repeat calls with the same field
  set read it from the prompt cache. The other providers rely on their own
  implicit caching.
- `POST /v1/verify` spends one call on a 1×1 PNG to check a key.
- Batch jobs report the summed `input_tokens` and `output_tokens`. The sync
  endpoint does not report usage.
