# SDK reference — `@hanger/sdk`

Source: [sdk/src/](../sdk/src/). This page is the full reference. For a short
tour, see [sdk/README.md](../sdk/README.md). Version **0.2.1**; changes are
listed in [sdk/CHANGELOG.md](../sdk/CHANGELOG.md).

## All methods at a glance

| Area | Methods |
|---|---|
| Tagging | `tag()` |
| Batch jobs | `submitJob()`, `getJob()`, `listJobs()`, `waitForJob()` |
| Saved sets | `listSets()`, `getSet()`, `createSet()`, `renameSet()`, `deleteSet()`, `deleteProduct()`, `getSetImage()` |
| Review | `saveCorrection()`, `clearCorrection()` |
| Fields | `getSchema()`, `updateSchema()`, `resetSchema()`, `taxonomy()` |
| Service | `health()` |
| Local helpers (no network) | `toRows()`, `needsReview()`, `collectAttributes()`, `generateContent()`, `defaultContentSettings()` |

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
  setId?: string;    // append to this saved set
  setName?: string;  // name for a new set (ignored with setId)
  save?: boolean;    // true = save to a new set; false = never save
  signal?: AbortSignal;
}
```

With an `apiKey`, results are saved only when you ask: pass `setId` to keep
adding to one set, `setName` to start a named one, or `save: true` for a new
set with a default name. `res.set` identifies it, and is `null` otherwise.
(Before 0.2.1 the server saved every signed-in call by default.)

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

### Saved sets

| Method | Returns |
|---|---|
| `listSets()` | `ResultSetSummary[]`: name, counts, auto-accept summary; newest first |
| `getSet(id)` | `ResultSetDetail`: every saved product (with its provider, model and taxonomy version) and the reviewer corrections |
| `createSet(name)` | `ResultSet`: an empty set to fill with `tag(…, { setId })` |
| `renameSet(id, name)` | `ResultSet` |
| `deleteSet(id)` | `void`. Also removes the set's stored images |
| `deleteProduct(setId, productId)` | `void`. Removes one product with its images and corrections |
| `getSetImage(setId, imageId)` | `{ data: ArrayBuffer, contentType }`: the original photo |

A backfill spread over many calls, collected in one set:

```ts
const set = await hanger.createSet('AW24 backfill');
for (const chunk of chunksBySku(images, 24)) {
  await hanger.tag(chunk, { setId: set.id });
}
const saved = await hanger.getSet(set.id);
const rejected = saved.corrections.filter((c) => c.value === null);
```

Save a saved photo to disk:

```ts
import { writeFile } from 'node:fs/promises';
const { data } = await hanger.getSetImage(set.id, product.images[0].image_id);
await writeFile(product.images[0].filename, Buffer.from(data));
```

### Batch jobs

For long runs that shouldn't hold a request open. With an API key, every
product is saved to the job's set **as soon as it finishes**, so the work
survives even if the job record expires (1 hour).

| Method | Returns |
|---|---|
| `submitJob(images, options?)` | `{ job_id, status, total_images, set }`. Same options as `tag()`. **Not retried**, so a network blip can't start two jobs |
| `getJob(id)` | `Job`: `status`, `progress { processed, total, failed, pct }`, token `usage`, and the `products` finished so far |
| `listJobs()` | Your 25 most recent jobs |
| `waitForJob(id, { intervalMs = 2000, timeoutMs = 30 min, onProgress, signal })` | The final `Job` once it is `completed` or `failed`; check `status`. Throws `ConnectionError` on timeout |

```ts
const job = await hanger.submitJob(images, { setName: 'AW24 nightly' });
const done = await hanger.waitForJob(job.job_id, {
  onProgress: (j) => console.log(`${j.progress.pct}%`),
});
if (done.status === 'failed') throw new Error(done.error);
```

### Review corrections

Record what a person decided, on a saved set. `value: null` means **rejected**:
the value was wrong and should be cleared downstream.

```ts
await hanger.saveCorrection(set.id, {
  productId: p.product_id, category: 'dress', attribute: 'neckline',
  value: 'scoop', display: 'Scoop',
});
await hanger.clearCorrection(set.id, { productId: p.product_id, category: 'dress', attribute: 'neckline' });
```

`clearCorrection()` resolves quietly if there was nothing to clear.

### `health(signal?) → Promise<Health>`

`GET /health`. Use it to see which providers are `ready` for the key's account.

### Fields and taxonomy

| Method | Returns |
|---|---|
| `getSchema()` | The account's fields and prompt, plus `default_prompt` and the garment `categories` |
| `updateSchema(fields, prompt?)` | `{ fields, prompt, updated_at }`. **Replaces** the whole field list; send every field you want to keep. `prompt: null` (the default) restores the default instructions |
| `resetSchema()` | Back to the built-in fields and prompt |
| `taxonomy()` | The built-in taxonomy: attributes, values, and which apply to each category. Works without a key |

```ts
const { fields } = await hanger.getSchema();
await hanger.updateSchema([
  ...fields,
  { id: 'season', label: 'Season', enabled: true, cardinality: 'multi', cap: 2,
    values: ['spring', 'summer', 'autumn', 'winter'], categories: [], custom: true },
]);
```

The field rules (id format, 2–60 values, and so on) are in
[taxonomy-and-fields.md](taxonomy-and-fields.md#validation-rules).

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

### Sample content: `generateContent(product, options?)`

The same generator as the console's content tabs, running locally in your
process with **no network call and no model**. It turns a tagged product into:
- title, description and key features
- SEO fields: meta title and description, slug, keywords
- site-search tags and FAQs with JSON-LD
- alt text and shot details per image
- translations and per-channel titles
- PIM mapping rows and smart fields

The output is **sample text built from templates**. It is deterministic,
follows corrections, and skips abstained tags. Treat it as a first draft, not
model output.

```ts
import { generateContent, defaultContentSettings } from '@hanger/sdk';

const saved = await hanger.getSet(setId);
for (const product of saved.products) {
  const c = generateContent(product, {
    corrections: saved.corrections,               // reviewer fixes flow into the text
    settings: {
      brand: 'Acme', tone: 'premium',
      titleOrder: ['brand', 'color', 'pattern', 'length', 'noun'],
      languages: ['de', 'fr'],
      channels: { ...defaultContentSettings().channels, amazon: { enabled: false, titleLimit: 200 } },
      pimFields: { ...defaultContentSettings().pimFields, color: 'Farbe' },
    },
  });
  console.log(c.title, c.seo.slug, c.channels.map((ch) => ch.title));
}
```

| Setting | Default | Effect |
|---|---|---|
| `brand`, `tone` | `'Hanger Studio'`, `'neutral'` | Brand in titles; `neutral`, `premium` or `playful` copy |
| `titleOrder` | brand, color, pattern, fit, length, material, noun | Title words in order. Tokens: `brand color pattern fit length material sleeve neckline noun` |
| `metaSuffix` | `' \| {brand}'` | Meta title ending |
| `cta` | `'Free returns.'` | Meta description closing line |
| `slugIncludesSku` | `true` | Append the SKU to the slug |
| `languages` | `['fr','de','es','it']` | Translations to produce (small built-in word list) |
| `channels` | all on; Shopify 70, Amazon 200, Zalando 80, Google 150 | Which channel titles to produce, and each one's length limit |
| `pimFields` | e.g. `color → colour_family` | PIM field name per attribute |

These are the same rules as the console's **Configure** panel. To reuse a
console configuration, copy it from the browser's `localStorage` key
`ce-content-rules`.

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

- Reads and other safe calls retry on HTTP **429** and **5xx**, and on network
  errors or timeouts.
- `tag()` retries **only on 429**. The server rejects a rate-limited request
  before doing any work; after a 5xx or a timeout it may already have run (and
  billed) some images, so the error is thrown instead.
- Backoff is `500ms × 2^attempt`: 0.5 s, then 1 s.
- 4xx responses other than 429 are thrown at once.
- `timeout` applies to **each attempt**. With the defaults, the worst case is
  about 3 × 120 s plus backoff.
- If **your** `signal` aborts, the SDK rethrows the abort error without retrying.

> `submitJob()` is never retried, because a retry could start a second job.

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
const res = await hanger.tag(images, { provider: 'mock', save: false });
// Same bytes in → same attributes out, at zero cost.
```
