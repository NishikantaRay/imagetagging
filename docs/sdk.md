# SDK reference — `@hanger/sdk`

Source: [sdk/src/](../sdk/src/). This page is the full reference. For a short
tour, see [sdk/README.md](../sdk/README.md).

- ESM only (`"type": "module"`), with no runtime dependencies.
- Needs global `fetch`, `FormData` and `Blob`: Node 18+, Deno, Bun or modern
  browsers. Passing your own `signal` also needs `AbortSignal.any`, which
  means Node **20.3+**.
- Build with `npm run build` in `sdk/`, which emits `dist/`.

## Getting a key

1. Set `MASTER_KEY` on the API and sign in to the console.
2. **Keys → SDK keys → Create**. Copy the `hng_live_…` secret; it is shown once.
3. Provider keys (Anthropic, OpenAI, Gemini) must be stored on the same
   account, or be present in the server env. Otherwise `tag()` throws
   `MissingCredentialsError`.

## `new Hanger(options?)`

| Option | Type | Default |
|---|---|---|
| `apiKey` | `string` | `process.env.HANGER_API_KEY`. Optional: without it, calls are anonymous |
| `baseUrl` | `string` | `process.env.HANGER_BASE_URL`, then `http://localhost:4000`. Trailing slashes are stripped |
| `timeout` | `number` (ms) | `120_000` per attempt |
| `maxRetries` | `number` | `2` |
| `fetch` | `typeof fetch` | `globalThis.fetch`. Throws `TypeError` if neither is available |

> The constructor reads `process.env`, so in a browser bundle pass `apiKey`
> and `baseUrl` explicitly, or make sure `process` is defined. Don't ship a
> secret key to browsers.

## Methods

### `tag(images, options?) → Promise<TagResponse>`

Sends every image in one `POST /v1/tag`. Throws `TypeError` if `images` is empty.

```ts
interface ImageInput {
  filename: string;                       // drives product grouping (see below)
  data: Uint8Array | ArrayBuffer | Blob;  // Node Buffer works (it is a Uint8Array)
  contentType?: string;                   // default: guessed from the extension
}

interface TagOptions {
  provider?: 'anthropic' | 'openai' | 'gemini' | 'mock';
  model?: string;
  signal?: AbortSignal;
}
```

Content types guessed from the extension: `jpg`/`jpeg` → `image/jpeg`, `png`,
`webp`, `gif`. Anything else is sent as `application/octet-stream`, which the
vendors will probably reject. Set `contentType` in that case.

**Grouping.** The server groups by filename stem
([architecture.md §3](architecture.md#3-group-files-into-products)).
`SKU_front.jpg` and `SKU_back.jpg` come back as one product. Give each file
a real SKU-style name, or every image becomes its own product.

**Limits.** 24 images and 8 MB each per call. For larger catalogs, split the
work into chunks yourself:

```ts
for (let i = 0; i < all.length; i += 24) {
  const res = await hanger.tag(all.slice(i, i + 24));
  await sink(res);
}
```

Keep all the images of one SKU in the same chunk, or they will not merge.

### `health(signal?) → Promise<Health>`

`GET /health`. Use it to see which providers are `ready` for the key's account.

### `getSchema(signal?) → Promise<Schema>`

`GET /v1/schema`. Returns the account's active fields and prompt. Needs an API key.

## Response types

These mirror the server; see [api-reference.md](api-reference.md#post-v1tag--public--multipart).

```
TagResponse
 └─ products: Product[]
     ├─ images: ImageRecord[]      { image_id, filename, usable, quality_flags, error? }
     ├─ garments: Garment[]
     │   ├─ category, label, detectedIn, regionConfidence, boxes
     │   └─ attributes: Attribute[]
     │       { attribute, value?, values?, display, confidence, status,
     │         source, evidenceImageId, mergedFrom, conflict }
     └─ summary: ProductSummary
```

Multi-valued attributes carry `values: string[]` (taxonomy ids) and
`display`, the display names joined by `", "`.

## Helpers

```ts
import { toRows, needsReview, collectAttributes } from '@hanger/sdk';
```

| Helper | Returns |
|---|---|
| `toRows(res)` | `AttributeRow[]`, one flat row per attribute: `{ product, garment, attribute, value, confidence, status, evidenceImage }`. `product` is the product **name** (the stem). `value` is the display text, joined by `", "` for multi-valued attributes |
| `needsReview(res)` | `toRows(res)` minus `auto_accept`, i.e. `needs_review` **and** `abstain` |
| `collectAttributes(res)` | `{ product, garment, attribute }[]` with the full objects kept |

Typical PIM write-through:

```ts
const rows = toRows(res);
await pim.upsert(rows.filter((r) => r.status === 'auto_accept'));
await review.enqueue(rows.filter((r) => r.status === 'needs_review'));
// 'abstain' rows: drop them, a missing value is safer than a wrong one
```

Also check per-image failures, which do **not** throw:

```ts
for (const p of res.products)
  for (const img of p.images)
    if (img.error) log.warn(`${img.filename}: ${img.error}`);
```

## Errors

```
HangerError (status, type, requestId?)
 ├─ AuthenticationError      401
 ├─ InvalidRequestError      400
 ├─ MissingCredentialsError  503, type missing_credentials, .provider
 └─ ConnectionError          status 0, network failure or timeout after all retries
```

Any other non-2xx response becomes a plain `HangerError` with the server's
`error.type` (for example `forbidden` or `internal_error`).

`AuthenticationError` also covers anonymous calls (no `apiKey`) that would use
the server's env provider key when the server has accounts enabled.

## Retries and timeouts

- A retry happens on HTTP **429** and **5xx**, and on network errors or timeouts.
- Backoff is `500ms × 2^attempt`: 0.5 s, then 1 s.
- 4xx responses other than 429 are thrown at once.
- `timeout` applies to **each attempt**. With the defaults, the worst case is
  about 3 × 120 s plus backoff.
- If **your** `signal` aborts, the SDK rethrows the abort error without retrying.

> `tag()` is not idempotent server-side. A retried 5xx can bill the model
> calls a second time.

## Examples

**Node, from a folder:**

```ts
import { Hanger } from '@hanger/sdk';
import { readdir, readFile } from 'node:fs/promises';

const hanger = new Hanger();
const names = (await readdir('./shots')).filter((n) => /\.(jpe?g|png|webp)$/i.test(n));
const images = await Promise.all(
  names.map(async (filename) => ({ filename, data: await readFile(`./shots/${filename}`) })),
);
const res = await hanger.tag(images, { provider: 'anthropic', model: 'claude-sonnet-5' });
```

**Deterministic tests with the mock:**

```ts
const res = await hanger.tag(images, { provider: 'mock' });
// Same bytes in → same attributes out, at zero cost.
```
