# @hanger/sdk

Typed client for the Hanger attribute-tagging API. Turns product photos into
taxonomy-aligned catalog attributes.

```bash
npm install @hanger/sdk
```

Requires Node 18+ (or any runtime with `fetch` and `FormData`).

Full reference, including helpers, retries, limits and known issues:
[docs/sdk.md](../docs/sdk.md).

## Quick start

```ts
import { Hanger } from '@hanger/sdk';
import { readFileSync } from 'node:fs';

const hanger = new Hanger({ apiKey: process.env.HANGER_API_KEY });

const result = await hanger.tag([
  { filename: 'AW24-1042_front.jpg', data: readFileSync('front.jpg') },
  { filename: 'AW24-1042_back.jpg',  data: readFileSync('back.jpg') },
]);

for (const product of result.products) {
  for (const garment of product.garments) {
    console.log(garment.label);
    for (const attr of garment.attributes) {
      console.log(` ${attr.attribute}: ${attr.display} (${attr.confidence})`);
    }
  }
}
```

Create a key under **Keys → SDK keys** in the console. It is shown once.

## Products are grouped by filename

Images whose names share a stem merge into one product, so several angles of
the same item produce a single attribute set rather than three competing ones:

```
AW24-1042_front.jpg ─┐
AW24-1042_back.jpg  ─┼─► one product
AW24-1042_detail.jpg ┘
AW24-2288_front.jpg  ──► another product
```

## Confidence is the point

Every value carries a calibrated confidence and a status. Write the settled
ones straight through; send the rest to a human.

```ts
import { needsReview, toRows } from '@hanger/sdk';

const settled = toRows(result).filter((r) => r.status === 'auto_accept');
const queue   = needsReview(result);

await pim.write(settled);
await reviewQueue.push(queue);
```

`toRows()` flattens the response to one row per attribute — the shape most
warehouse and PIM imports want.

## Saved sets

With an API key, every `tag()` is saved to a set on your account, so results
don't live only in your script:

```ts
const set = await hanger.createSet('AW24 dresses');
await hanger.tag(batch1, { setId: set.id });
await hanger.tag(batch2, { setId: set.id });

const saved = await hanger.getSet(set.id);   // products + reviewer corrections
await hanger.tag(images);                    // not saved (API-key runs save only when asked)
await hanger.tag(images, { save: true });    // saved to a new, default-named set
```

## Batch jobs

```ts
const job = await hanger.submitJob(images, { setName: 'AW24 nightly' });
const done = await hanger.waitForJob(job.job_id, {
  onProgress: (j) => console.log(`${j.progress.pct}%`),
});
```

## Review corrections

```ts
await hanger.saveCorrection(set.id, {
  productId, category: 'dress', attribute: 'neckline', value: 'scoop', display: 'Scoop',
});
// value: null records a rejection
```

## Sample content

`generateContent()` turns a tagged product into titles, copy, SEO fields,
FAQs, alt text, translations, channel titles and PIM mappings. It runs
locally from templates, with no network call and no model, so treat the
output as a draft. The rules (title word order, languages, channel limits,
PIM field names) are configurable:

```ts
import { generateContent } from '@hanger/sdk';

const { products, corrections } = await hanger.getSet(setId);
const content = generateContent(products[0], {
  corrections,
  settings: { brand: 'Acme', tone: 'premium', languages: ['de'] },
});
content.title;          // "Acme White Colorblock Slim Mini Lace Dress"
content.seo.metaTitle;  // "White Colorblock Slim Mini Lace Dress | Acme"
```

Every method and setting is in [docs/sdk.md](../docs/sdk.md).

## Choosing a model

```ts
await hanger.tag(images, { provider: 'anthropic' });
await hanger.tag(images, { provider: 'openai', model: 'gpt-4o' });
await hanger.tag(images, { provider: 'mock' });   // deterministic, no cost
```

Which providers are usable depends on the keys configured for your account:

```ts
const health = await hanger.health();
health.providers.filter((p) => p.ready);
```

## Your own fields

The field set is configured per account and applies automatically. Read what
is active:

```ts
const schema = await hanger.getSchema();
schema.fields.filter((f) => f.enabled).map((f) => f.label);
```

## Errors

Errors are typed, so you can branch without matching message text.

```ts
import { AuthenticationError, MissingCredentialsError } from '@hanger/sdk';

try {
  await hanger.tag(images);
} catch (err) {
  if (err instanceof AuthenticationError) {
    // key is wrong or revoked
  } else if (err instanceof MissingCredentialsError) {
    // no provider key configured for the account
  } else {
    throw err;
  }
}
```

| Class | When |
|---|---|
| `AuthenticationError` | API key missing, invalid, or revoked (401) |
| `InvalidRequestError` | Bad input, rejected before any work (400) |
| `MissingCredentialsError` | No provider key configured for the account |
| `ConnectionError` | The service could not be reached |
| `HangerError` | Base class; carries `status` and `type` |

A single unreadable image does **not** fail the request — it comes back with an
`error` on that image record while the rest of the product still returns.

## Options

```ts
new Hanger({
  apiKey:     process.env.HANGER_API_KEY, // or HANGER_API_KEY
  baseUrl:    'https://api.example.com',  // or HANGER_BASE_URL
  timeout:    120_000,                    // per request, ms
  maxRetries: 2,                          // 429 and 5xx; tag() retries 429 only
});
```

Requests can be cancelled with an `AbortSignal`:

```ts
const controller = new AbortController();
setTimeout(() => controller.abort(), 5000);
await hanger.tag(images, { signal: controller.signal });
```
