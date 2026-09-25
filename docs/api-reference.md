# API reference

Base URL: `http://localhost:4000` by default (`PORT`). All bodies are JSON
unless marked multipart.

## Conventions

### Authentication

| Method | How | Used by |
|---|---|---|
| Session cookie | `ce_session` (httpOnly JWT, 7 days), set by register/login | Web console. Send with `credentials: 'include'` |
| API key | `Authorization: Bearer hng_live_…` | SDK and server-to-server |
| Anonymous | nothing | curl, local testing. Uses default fields. See the env-key rule below |

Both methods need `MASTER_KEY`. Without it, cookies and bearer tokens are
**ignored** and every request is anonymous.

**Env-key rule.** When `MASTER_KEY` is set, anonymous callers **cannot** use
the server's env provider keys. They get `401 unauthorized` unless they use
`provider=mock` or send their own `x-provider-key`. Without `MASTER_KEY` there
are no accounts (a local single-user setup), so env keys stay open to everyone.

Auth levels used below:

- **public**: no auth required. The user is still resolved if one is present.
- **user**: a session or API key is required (`401` otherwise).
- **session**: a cookie session is required. An API key gets `403 forbidden`,
  so a leaked SDK key cannot mint more keys.

### Error envelope

```json
{ "error": { "type": "invalid_request", "message": "Human-readable reason." } }
```

| `type` | HTTP | Meaning |
|---|---|---|
| `invalid_request` | 400 | Bad input, including an unknown `provider` and multer limit errors (file too large, too many files) |
| `unauthorized` | 401 | Not signed in, bad credentials, an invalid or revoked API key, or an anonymous call that would use an env key |
| `forbidden` | 403 | An API key was used on a session-only route |
| `not_found` | 404 | Unknown job id |
| `conflict` | 409 | Email already registered |
| `missing_credentials` | 503 | No key for the chosen provider. Also carries `provider` |
| `configuration_error` | 503 | `MASTER_KEY` not set for an account or key operation |
| `internal_error` | 500 | Unhandled exception |

`DELETE` routes return an empty `204` or `404` with no body.
`POST /v1/verify` uses its own `{ ok, error }` shape (see below).

### Choosing a provider for a request

The extraction routes (`/v1/tag`, `/v1/jobs`, `/v1/verify`) accept:

| Input | Where | Notes |
|---|---|---|
| `provider` | multipart field, JSON body, or `?provider=` | `anthropic` \| `openai` \| `gemini` \| `mock`. Default: the first provider with an env key, otherwise `mock`. Unknown → `400` |
| `model` | multipart field, JSON body, or `?model=` | Any model id the vendor accepts. Default: the provider's `defaultModel` |
| `x-provider-key` | header | A one-off vendor key. It overrides stored and env keys and is never persisted |

---

## Meta

### `GET /health` · public

Liveness, and which providers can run for **this caller**.

```json
{
  "status": "ok",
  "model": "claude-opus-5",
  "taxonomy_version": "apparel-v1.4.2",
  "default_provider": "anthropic",
  "key_storage": true,
  "user": { "id": "usr_…", "email": "a@b.co", "name": "a", "created_at": "…" },
  "providers": [
    {
      "id": "anthropic", "label": "Anthropic Claude",
      "keyUrl": "https://console.anthropic.com/settings/keys", "keyPrefix": "sk-ant-",
      "models": [{ "id": "claude-opus-5", "label": "Claude Opus 5" }],
      "defaultModel": "claude-opus-5",
      "ready": true,
      "source": "env"
    }
  ],
  "inference": true
}
```

- `ready`: usable **by this caller**: an env key the caller may use (see the
  env-key rule), or a stored BYOK key.
- `source`: `env`, `byok` or `null`. `env` wins when both exist.
- `key_storage`: whether `MASTER_KEY` is set.
- `inference`: at least one non-mock provider is ready.
- `model`: the default provider's default model.

### `GET /v1/taxonomy` · public

The built-in taxonomy, independent of any user's custom fields.

```json
{
  "taxonomy_version": "apparel-v1.4.2",
  "attributes": {
    "neckline": { "label": "Neckline", "cardinality": "single", "values": ["crew", "v_neck", "…"] },
    "detailing": { "label": "Detailing", "cardinality": "multi", "cap": 3, "values": ["pockets", "…"] }
  },
  "categories": {
    "shirt": ["color", "neckline", "…"],
    "trousers": ["color", "silhouette", "…"]
  }
}
```

---

## Accounts

### `POST /v1/auth/register` · public

```json
{ "email": "ana@example.com", "password": "at-least-8-chars", "name": "Ana" }
```

- The email is trimmed and lowercased, and must match `x@y.z`. The password
  needs at least 8 characters. `name` defaults to the email's local part.
- `201 { "user": User }` and sets the `ce_session` cookie.
- `400` invalid input · `409` email taken · `503` no `MASTER_KEY`.

### `POST /v1/auth/login` · public

```json
{ "email": "ana@example.com", "password": "…" }
```

`200 { "user": User }` plus the cookie · `401` with the same message whether
the email or the password is wrong.

### `POST /v1/auth/logout` · public

Clears the cookie. `204`. The JWT is not revoked server-side; it just stops being sent.

### `GET /v1/auth/me` · public

`{ "user": User | null }`

```ts
interface User { id: string; email: string; name: string; created_at: string }
```

---

## SDK API keys (`hng_live_…`)

The server stores only a SHA-256 hash of each key. The secret is returned once,
at creation.

### `GET /v1/api-keys` · session

```json
{ "keys": [{ "id": "ak_…", "name": "CI", "hint": "Xy12AbCd", "created_at": "…", "last_used_at": null }] }
```

`hint` is the first 8 characters after the `hng_live_` prefix.

### `POST /v1/api-keys` · session

```json
{ "name": "CI" }
```

`201`:

```json
{ "key": { "id": "ak_…", "name": "CI", "hint": "…", "created_at": "…", "last_used_at": null },
  "secret": "hng_live_…" }
```

### `DELETE /v1/api-keys/:id` · session

`204` once revoked · `404` if the key does not exist or belongs to someone else.

---

## Provider keys (BYOK)

These are the user's own Anthropic, OpenAI and Gemini keys, encrypted with
AES-256-GCM. The API never returns them. Every route needs `MASTER_KEY`.

### `GET /v1/keys` · user

```json
{ "keys": [{ "id": "key_…", "provider": "openai", "label": "openai key", "hint": "9f3a",
             "created_at": "…", "last_used_at": "…" }] }
```

`hint` is the last 4 characters of the key.

### `POST /v1/keys` · user

```json
{ "provider": "openai", "api_key": "sk-…", "label": "Team key" }
```

- Each user has **one key per provider**. Saving again replaces the old key.
- The key must start with the provider's `keyPrefix` (`sk-ant-`, `sk-`, `AIza`).
- `mock` is rejected, since it needs no key.
- `201 { "key": PublicKey }` · `400` for missing fields, an unknown provider or
  a prefix mismatch.

### `DELETE /v1/keys/:id` · user

`204` · `404`.

### `POST /v1/verify` · public

Runs one 1×1 PNG through the resolved provider to prove its credentials work.
It spends one small model call. It uses the same `provider`, `model` and
`x-provider-key` inputs as tagging.

| Outcome | Status | Body |
|---|---|---|
| Works | 200 | `{ "ok": true, "provider": "openai" }` |
| Rejected or unreachable | 200 | `{ "ok": false, "provider": "openai", "error": "OpenAI GPT rejected that key." }` |
| No key at all | 400 | `{ "ok": false, "error": "No key stored for OpenAI GPT." }` |
| Anonymous, env key only | 400 | `{ "ok": false, "error": "Sign in to check OpenAI GPT." }` |

A failure is classed as a key rejection when its message matches
`/401|403|authentication|invalid.*key|unauthor|permission/i`.

---

## Extraction schema (fields and prompt)

This is the field set and system instructions that **this user's** runs use.
See [taxonomy-and-fields.md](taxonomy-and-fields.md) for the rules.

### `GET /v1/schema` · user

```json
{
  "userId": "usr_…",
  "fields": [ FieldDef, … ],
  "prompt": null,
  "updated_at": "…",
  "default_prompt": "You are a catalog enrichment engine…",
  "categories": ["shirt", "dress", "trousers", "skirt", "jacket", "shoes", "bag"]
}
```

A user who has never saved gets the built-in defaults, with `updated_at` set to now.

### `PUT /v1/schema` · user

```json
{
  "fields": [
    { "id": "season", "label": "Season", "enabled": true, "cardinality": "multi", "cap": 2,
      "values": ["spring", "summer", "autumn", "winter"], "categories": [], "custom": true }
  ],
  "prompt": "Optional replacement instructions (≤ 8000 chars), or null for the default."
}
```

The request **replaces** the whole field list; send every field you want to
keep. A blank or whitespace-only prompt is stored as `null`. It returns the
saved `UserSchema` (without `default_prompt` or `categories`).
Validation errors → `400`. See the rules in
[taxonomy-and-fields.md](taxonomy-and-fields.md#validation-rules).

### `POST /v1/schema/reset` · user

Deletes the user's saved schema and returns the defaults plus `default_prompt`.

---

## Tagging

### `POST /v1/tag` · public · multipart

Synchronous: the request blocks until every image has been extracted.

| Part | Type | Required |
|---|---|---|
| `images` | file (repeat the field) | yes, 1–24 files, ≤ 8 MB each |
| `provider`, `model` | text | no |
| `set_id` | text | no. Append the results to this saved set (signed in only; `404` if it isn't yours) |
| `set_name` | text | no. Name for a new set (1–120 chars). Ignored when `set_id` is given |
| `save` | text | no. `false` skips saving. `true` saves an API-key run into a new default-named set |

These can also go in the query string.

**Saving.** A run signed in with the **session cookie** (the console) is saved
by default: into `set_id` if given, otherwise into a new set named `set_name`,
or `Run YYYY-MM-DD HH:MM` if no name is given. A run authenticated with an
**API key** is saved only when it sends `set_id`, `set_name` or `save=true`, so
scripted calls don't pile up sets. `save=false` always skips saving. Anonymous
runs are never saved.
Sending `set_id` or `set_name` without signing in returns `401`. A sync run is
saved only after every product finishes, so a failed request leaves nothing
behind. See [Saved result sets](#saved-result-sets).

Accepted media types are JPEG, PNG, WebP and GIF, the formats every provider
supports. Any other part's MIME type fails the whole request with
`400 invalid_request` before any model is called.

```bash
curl -X POST 'http://localhost:4000/v1/tag?provider=anthropic' \
  -H 'Authorization: Bearer hng_live_…' \
  -F images=@AW24-1042_front.jpg \
  -F images=@AW24-1042_back.jpg
```

`200`:

```json
{
  "request_id": "req_5c1d2e3f4a5b",
  "taxonomy_version": "apparel-v1.4.2",
  "provider": "anthropic",
  "model": "claude-opus-5",
  "generated_at": "2026-09-23T10:00:00.000Z",
  "latency_ms": 5412,
  "set": { "id": "set_9d8c7b6a5f4e", "name": "AW24 dresses" },
  "products": [
    {
      "product_id": "prod_7f3a91c2d4e5",
      "name": "AW24-1042",
      "images": [
        { "image_id": "img_a1b2c3d4e5f6", "filename": "AW24-1042_front.jpg", "usable": true, "quality_flags": [] },
        { "image_id": "img_0f9e8d7c6b5a", "filename": "AW24-1042_back.jpg",  "usable": true, "quality_flags": [] }
      ],
      "garments": [
        {
          "category": "shirt",
          "label": "Shirt",
          "detectedIn": ["img_a1b2c3d4e5f6", "img_0f9e8d7c6b5a"],
          "regionConfidence": 0.93,
          "boxes": {
            "img_a1b2c3d4e5f6": { "x": 0.21, "y": 0.10, "w": 0.55, "h": 0.42 },
            "img_0f9e8d7c6b5a": { "x": 0.20, "y": 0.12, "w": 0.56, "h": 0.40 }
          },
          "attributes": [
            {
              "attribute": "neckline", "value": "v_neck", "display": "V-Neck",
              "confidence": 0.93, "status": "auto_accept", "source": "vlm",
              "evidenceImageId": "img_a1b2c3d4e5f6", "mergedFrom": 2, "conflict": null
            },
            {
              "attribute": "detailing", "values": ["pockets", "embroidery"], "display": "Pockets, Embroidery",
              "confidence": 0.71, "status": "needs_review", "source": "vlm",
              "evidenceImageId": "img_0f9e8d7c6b5a", "mergedFrom": 2, "conflict": null
            }
          ]
        }
      ],
      "summary": {
        "attributes": 2, "auto_accept": 1, "needs_review": 1, "abstain": 0,
        "coverage_pct": 50, "images_submitted": 2, "images_gated": 0, "images_failed": 0
      }
    }
  ]
}
```

Field notes:

- Ids are random and unique across requests: `req_…`, `prod_…`, `img_…`
  (12 hex characters each). This lets one saved set collect many runs.
- `set` is the set the results were saved to, or `null`.
- Single-valued attributes have `value`. Multi-valued ones have `values`, a
  **`string[]` of ids**, with `display` joined by `", "`.
- `conflict`: `{ "with": "Scoop", "margin": 0.08 }` when two values nearly
  tied. The confidence is then capped at 0.84.
- `images[].error` appears when that image's provider call threw. The HTTP
  status stays `200`, so **check it**. A bad provider key shows up here, not
  as a 4xx.
- `images[].usable: false` together with `quality_flags` (`size_chart`,
  `packaging`, `swatch_only`, `multi_product`, `low_resolution`) means the
  model gated the image. It adds nothing to the merge.

Errors: `400` for no files, a multer limit or an unknown provider · `401` for
an anonymous call that would use an env key · `503 missing_credentials` ·
`500` for an unhandled error.

### `POST /v1/jobs` · public · multipart

Same input as `/v1/tag`. Returns right away:

```json
202 { "job_id": "job_1a2b3c4d5e6f", "status": "queued", "total_images": 3,
      "set": { "id": "set_9d8c7b6a5f4e", "name": "Run 2026-09-23 11:09" } }
```

The same saving rules as `/v1/tag` apply, except that the set is created up
front and each product is saved **as soon as it finishes**. Finished work
therefore survives a restart, even though the job record itself (status,
progress) is in memory. Jobs run with concurrency 2 per product. Each job belongs to its creator (a
user id, or anonymous).

### `GET /v1/jobs/:id` · public

```json
{
  "job_id": "job_…",
  "status": "running",
  "created_at": "…", "updated_at": "…",
  "progress": { "processed": 2, "total": 3, "failed": 0, "pct": 67 },
  "usage": { "input_tokens": 5120, "output_tokens": 830 },
  "products": [ /* ProductResult, appended as each product finishes */ ]
}
```

`status` is one of `queued`, `running`, `completed` or `failed`. `error`
appears only when the status is `failed`. `404` when the job is unknown, has
expired (1 hour after creation), or belongs to another caller.

Polling example:

```bash
JOB=$(curl -s -X POST localhost:4000/v1/jobs -F images=@a_front.jpg | jq -r .job_id)
until [ "$(curl -s localhost:4000/v1/jobs/$JOB | jq -r .status)" != running ]; do sleep 2; done
curl -s localhost:4000/v1/jobs/$JOB | jq .products
```

### `GET /v1/jobs` · public

The caller's 25 most recent jobs. Anonymous callers see anonymous jobs only
when `MASTER_KEY` is unset; otherwise they get an empty list.

```json
{ "jobs": [{ "job_id": "…", "status": "completed", "created_at": "…", "processed_images": 3, "total_images": 3 }] }
```

---

## Saved result sets

A set is a named, persistent collection of tagged products. It stores their
source images and the reviewer corrections. Sets live in SQLite
(`DB_PATH`) and the images in `IMAGES_DIR`. Every route is **user**-level and
owner-scoped: another user's set returns `404`.

### `GET /v1/sets` · user

Most recently updated first.

```json
{ "sets": [{
  "id": "set_9d8c7b6a5f4e", "name": "AW24 dresses",
  "created_at": "…", "updated_at": "…",
  "product_count": 12, "image_count": 31,
  "summary": { "attributes": 214, "auto_accept": 131, "needs_review": 70, "abstain": 13, "coverage_pct": 61 }
}] }
```

### `POST /v1/sets` · user

`{ "name": "AW24 dresses" }` → `201 { id, name, created_at, updated_at }`.
Creates an empty set you can then fill with `set_id`.

### `GET /v1/sets/:id` · user

```json
{
  "id": "set_…", "name": "AW24 dresses", "created_at": "…", "updated_at": "…",
  "products": [ /* ProductResult, plus request_id, provider, model, taxonomy_version, created_at */ ],
  "corrections": [
    { "product_id": "prod_…", "category": "dress", "attribute": "neckline",
      "value": "v_neck", "display": "V-Neck", "updated_at": "…" },
    { "product_id": "prod_…", "category": "dress", "attribute": "pattern",
      "value": null, "display": null, "updated_at": "…" }
  ]
}
```

Products come back in the order they were saved. Each keeps the provider,
model and taxonomy version that produced it, so a set can mix runs.
A correction with `value: null` is a **rejection**: the value was wrong and
should be cleared downstream.

### `PATCH /v1/sets/:id` · user

`{ "name": "…" }` → the updated set.

### `DELETE /v1/sets/:id` · user

`204`. Removes the set, its products and corrections, and every image file no
other set still uses.

### `DELETE /v1/sets/:id/products/:productId` · user

`204`. Removes one product with its images and corrections.

### `GET /v1/sets/:id/images/:imageId` · user

The original image bytes with their `content-type`, sent with
`cache-control: private, max-age=86400, immutable`.

### `PUT /v1/sets/:id/corrections` · user

Records or replaces one reviewer decision:

```json
{ "product_id": "prod_…", "category": "dress", "attribute": "neckline",
  "value": "scoop", "display": "Scoop" }
```

`value: null` records a rejection. The request returns the stored correction,
`400` for missing fields, and `404` if the product isn't in the set. Values are
not checked against the taxonomy, so a reviewer can record a value the field
doesn't offer.

### `DELETE /v1/sets/:id/corrections?product_id=…&category=…&attribute=…` · user

Undoes a correction. `204`, or `404` if there was none.

## Limits

| Limit | Value | Where |
|---|---|---|
| Image size | 8 MB | `MAX_IMAGE_BYTES`, server.ts |
| Images per request | 24 | `MAX_IMAGES_PER_REQUEST`, server.ts |
| JSON body | 1 MB | `express.json({ limit })` |
| Garments per image | 6 | output schema `maxItems` |
| Fields per schema | 40 | schemaStore.ts |
| Values per field | 2–60 | schemaStore.ts |
| Custom prompt | 8000 chars | server.ts |
| Job retention | 1 hour, in memory | jobs.ts |
| Session lifetime | 7 days | auth.ts |

There is no rate limiting yet.
