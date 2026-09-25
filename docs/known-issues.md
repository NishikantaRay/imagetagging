# Known issues and gaps

Each entry links to the code involved. Last reviewed 2026-09-25.

## Open bugs

None known. The product JSON of a saved set still arrives in one response,
which is fine up to thousands of products.

## Fixed on 2026-09-25

- **Opening a large set downloaded every image first.** Saved images are now
  shown straight from their API URLs (`loadRemote()` in `useUploads.ts`), so
  the browser fetches each one only when it's displayed and caches it. Nothing
  is held in page memory. Saved images can't be re-tagged.
- Switching mode with a saved set open used to drop back to intake with the
  set's images loaded, and **Tag** then added every product to the set again.
  Switching mode now closes the set.

- **Anthropic runs failed.** The JSON Schema sent to Claude used `minimum`,
  `maximum` and `maxItems`, which structured outputs reject. They are now
  stripped for Claude (`claudeSchema()` in `schema.ts`). `normalize()` already
  clamps the same bounds. `max_tokens` was raised to 16000, and a refusal or a
  truncated response now gives a clear per-image error.
- **`.env` was never loaded**, although the quick start says to create one.
  The API now loads `api/.env` at startup. `.env.example` had placeholder keys
  (`sk-ant-...`) that would have switched every provider on with a fake key;
  they are now empty.
- The SDK's `tag()` no longer retries after a 5xx or a timeout, so a
  partially finished run can't be billed twice. It still retries on 429.
- Signing in with invalid signed-out field edits now shows the validation
  error and keeps the edits, instead of silently keeping the old schema. The
  field editor applies the server's rules to signed-out saves too.
- Uploads other than JPEG, PNG, WebP or GIF get a `400` before any model is
  called. The console filters them out, and files over 8 MB, at upload time.
- API-key (SDK) runs are saved only when they ask (`set_id`, `set_name` or
  `save=true`). Console runs still save by default.
- Real AI mode no longer shows made-up demo tags after a failed API call, or
  when no provider is ready. It shows the error instead.
- **Reset to defaults** in the field editor did nothing while signed out.
- Renaming a saved set: Enter could send the rename twice, and Escape could
  still save it.
- Two uploads with the same filename no longer get mixed up when mapping
  results back to the images.
- Running jobs are no longer removed after an hour. Expiry counts from the
  last update, and skips jobs that are queued or running.
- `GEMINI_API_KEY=` (empty) now falls through to `GOOGLE_API_KEY`.
- BYOK keys are trimmed before the prefix check, and a non-text `api_key`
  returns 400 instead of 500.
- API keys and stored provider keys update `last_used_at` at most once a
  minute, instead of rewriting the JSON file on every request.
- SDK 0.2.1: works in browsers, and has a valid `exports` map and a complete
  `Health` type. See [sdk/CHANGELOG.md](../sdk/CHANGELOG.md).

## Fixed on 2026-09-23

- SDK `Attribute.values` is now `string[]`, matching the server, and
  `toRows()` uses `display`. It had been emitting `"undefined; undefined"`.
  **Breaking:** the exported `AttributeValue` type was removed.
- An unknown `provider` returns `400 invalid_request` (it was a 500).
- `/health.model` reports the default provider's default model. The unused
  `MODEL_ID` constant was removed.
- With `MASTER_KEY` set, anonymous callers can't use the server's env keys.
- Jobs are scoped to their creator.
- Signed-out field edits are saved to the account at sign-in.
- Dead code removed from `extractor.ts`.
- `sdk/node_modules/` is no longer tracked, and `node_modules/` and `.attic/`
  are in the root `.gitignore`.

## Sample-only features

The console's content studio (titles, descriptions, SEO, FAQs, alt text,
shot details, translations, channel variants, PIM mapping, smart fields),
the Catalog health dashboard and Integrations all run on **sample data**
generated in the browser. None of it is produced by the API or a model, it
isn't saved to sets, and the connectors don't connect to anything. Per-product
content edits and approvals last only for the browser session. The content
rules (Configure) are kept in `localStorage`. The SDK's `generateContent()`
produces the same sample text locally. See
[web-console.md](web-console.md#content-studio-sample-data).

## Storage split

Saved result sets are in SQLite. Users, SDK keys, BYOK keys and field schemas
are still in the JSON files, and batch job status is in memory. Moving the
JSON stores into the same database is the obvious next step: it removes the
file-locking risk and allows more than one API process.

## Drift

- The sample-content generator exists twice: `web/src/lib/enrich.ts` (console)
  and `sdk/src/content.ts` (SDK). They differ only in the adapter for their
  input shape. Change both together, or the console and the SDK will write
  different text for the same product.
- The taxonomy is duplicated in `api/src/taxonomy.ts`, `web/src/lib/taxonomy.ts`
  and `demo/app.js`. See the checklist in
  [taxonomy-and-fields.md](taxonomy-and-fields.md#changing-the-built-in-taxonomy).
- `JobStatus` includes `canceled`, but there is no cancel endpoint.
- `sdk/dist/` is committed. Decide whether it is published from git or built in CI.

## Spec features not yet built

Against [FEATURES.md](../FEATURES.md):

| Spec | Status |
|---|---|
| §2.2 Synonym ingestion, per-tenant output mapping | Not built. Per-user custom fields are the only customisation |
| §2.2 Lab colour binning on the server | Server colour comes from the VLM. Real Lab binning exists only in the console's Demo engine |
| §2.3 Image role detection | Not on the server. Simulated in Demo mode |
| §2.4 Quality gating | The model sets `usable` and flags. No watermark, near-duplicate or crop detection on the server |
| §2.5 Calibrated confidence, per-customer thresholds | Raw model confidence, fixed server thresholds |
| §2.6 Manifests, cloud storage input, resumability, output formats, spend ceilings | Upload-only. Job status is in memory, but finished products are saved to a set. JSON output |
| §2.7 Review queue | Corrections are persisted per saved set. There is no cross-set, confidence-ordered queue |
| §2.8 Cascade and cheap heads, §2.9 embeddings | Not built. Every image goes to a VLM |
| §3.3 Webhooks, §3.5 integrations | Not built |
| §4 Multi-tenancy, rate limits, retention | Per-user scoping of keys, schemas and jobs only. See [security.md](security.md) |

## Testing

No project has automated tests. The deterministic `mock` provider is a good
base for API integration tests: the same image bytes always produce the same
response.
