# Vision providers

All extraction goes through one interface
([api/src/providers/types.ts](../api/src/providers/types.ts)):

```ts
interface VisionProvider {
  readonly info: ProviderInfo;          // id, label, keyUrl, keyPrefix, models, defaultModel
  isConfigured(): boolean;              // true if an env key lets it run without BYOK
  extract(req: ExtractRequest): Promise<ImageExtraction>;
}
```

The registry in [providers/index.ts](../api/src/providers/index.ts) maps an id
to its adapter.

## Built-in providers

| Id | Env var(s) | Key prefix | Default model | Listed models | Structured output |
|---|---|---|---|---|---|
| `anthropic` | `ANTHROPIC_API_KEY` | `sk-ant-` | `claude-opus-5` | `claude-opus-5`, `claude-sonnet-5`, `claude-haiku-4-5` | `output_config.format` JSON Schema, minus `minimum`/`maximum`/`maxItems`, which Claude's structured outputs reject (`claudeSchema()` in `schema.ts`); system block cached |
| `openai` | `OPENAI_API_KEY` | `sk-` | `gpt-4o` | `gpt-4o`, `gpt-4o-mini`, `gpt-4.1` | `response_format: json_schema` with `strict: false` |
| `gemini` | `GEMINI_API_KEY` or `GOOGLE_API_KEY` | `AIza` | `gemini-2.5-flash` | `gemini-2.5-flash`, `gemini-2.5-pro` | `responseJsonSchema` + `responseMimeType: application/json` |
| `mock` | none | — | `deterministic-v1` | `deterministic-v1` | n/a |

The "listed models" are what the console offers in its menu. The API passes
any `model` string to the vendor unchanged, so an unlisted model id also works
if the vendor accepts it.

Every adapter caps output at 8000 tokens, sends the same system prompt and
user line, and runs the reply through `parseJson()` (which strips stray
```` ```json ```` fences) and then `normalize()`.

**Default provider.** At startup the API picks the first of `anthropic`,
`openai` or `gemini` that has an env key, and `mock` if none does. This is
fixed for the life of the process. A user's BYOK keys do not change it; they
choose a provider per request instead.

**Key resolution** for each request: `x-provider-key` header → the user's
stored key for that provider → the env var, which each vendor SDK reads itself.

## The mock provider

[providers/mock.ts](../api/src/providers/mock.ts) makes the whole stack work
offline and for free:

- It is seeded from the SHA-256 of the image bytes, so **the same image always
  gets the same tags**.
- Which garments appear (the "outfit") is seeded from the product id and name,
  so every image of a product agrees on the garment list. Without this, the
  merge would invent a dress next to a shirt from two shots of the same look.
- Outfits: shirt+trousers, dress, shirt+skirt, or jacket+shirt+trousers.
- It honours the user's field set, including custom fields and category scoping.
- Each applicable field is skipped about 12% of the time, and confidences fall
  between 0.70 and 0.99.
- It always reports `usable: true` and zero token usage.

Use it for UI work, demos, integration tests and SDK examples. Its values are
**not** a judgement of the image.

## Adding a provider

1. Create `api/src/providers/<name>.ts` implementing `VisionProvider`. Follow
   the existing adapters:

   ```ts
   import { normalize, type ImageExtraction } from '../extractor.js';
   import { buildSchema } from '../schema.js';
   import { USER_PROMPT, parseJson, systemPrompt } from './prompt.js';
   import type { ExtractRequest, ProviderInfo, VisionProvider } from './types.js';

   export class AcmeProvider implements VisionProvider {
     readonly info: ProviderInfo = {
       id: 'acme', label: 'Acme Vision',
       keyUrl: 'https://acme.example/keys', keyPrefix: 'acme_',
       models: [{ id: 'acme-v2', label: 'Acme v2' }],
       defaultModel: 'acme-v2',
     };

     isConfigured() { return Boolean(process.env.ACME_API_KEY); }

     async extract({ buffer, mediaType, model, apiKey, fields, prompt }: ExtractRequest): Promise<ImageExtraction> {
       const key = apiKey ?? process.env.ACME_API_KEY;
       // 1. send systemPrompt(fields, prompt) + image + USER_PROMPT
       // 2. constrain output with buildSchema(fields) if the vendor supports it
       const text = /* vendor call */ '';
       return {
         ...normalize(fields, parseJson(text)),
         usage: { inputTokens: 0, outputTokens: 0 },
       };
     }
   }
   ```

2. Add `'acme'` to the `ProviderId` union in `types.ts`.
3. Register it in `providers/index.ts`. To make it a default candidate, also
   add it to the `DEFAULT_PROVIDER` preference list.
4. Add the env var to [api/.env.example](../api/.env.example) and
   [configuration.md](configuration.md).
5. Add `'acme'` to `ProviderId` in [sdk/src/types.ts](../sdk/src/types.ts).

Rules for adapters:

- **Throw** on transport and auth failures. The pipeline turns a throw into a
  per-image `error` without failing the product. Include the status code or
  the word "authentication" in the message so `/v1/verify` can tell a bad key
  from an outage.
- **Always** return through `normalize()`. Never hand raw model output to the merge.
- Report real token usage when the vendor provides it, because batch jobs add it up.
