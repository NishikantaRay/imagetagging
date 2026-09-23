# Known issues and gaps

Found while writing these docs (2026-09-23). Each entry links to the code
involved.

## Bugs

| # | Issue | Where | Effect |
|---|---|---|---|
| 1 | SDK types multi-valued `values` as `{ value, display }[]`, but the server sends `string[]` | [sdk/src/types.ts](../sdk/src/types.ts) `Attribute.values`; [sdk/src/helpers.ts](../sdk/src/helpers.ts) `toRows` | `toRows()` gives `"undefined; undefined"` for multi-valued attributes such as `detailing`. Fix either side; the web client already treats them as strings |
| 2 | An unknown `provider` returns `500 internal_error` instead of `400` | `resolve()` → `getProvider()` throws, in [api/src/server.ts](../api/src/server.ts) | A misleading status for a client error |
| 3 | `/health.model` is the constant `MODEL_ID` (`claude-opus-5`) whatever the default provider is | [api/src/taxonomy.ts](../api/src/taxonomy.ts) | It says Claude even when the default provider is OpenAI or mock |
| 4 | `mergeLocalInto()` is never called | [web/src/lib/localSchema.ts](../web/src/lib/localSchema.ts) | Field edits made while signed out never reach the server after sign-in |
| 5 | The console's multi-value adapter hardcodes `cap: 3` | `toAggregated()` in [web/src/lib/apiClient.ts](../web/src/lib/apiClient.ts) | Custom multi fields with another cap are shown with the wrong cap |
| 6 | A retried `tag()` in the SDK can double-bill | [sdk/src/client.ts](../sdk/src/client.ts) | A 5xx after partial work is retried in full |

## Dead code and drift

- [api/src/extractor.ts](../api/src/extractor.ts) imports `Anthropic` and
  defines `SYSTEM` and `MEDIA_TYPES`, none of which are used. The live prompt
  is `DEFAULT_PROMPT` in `providers/prompt.ts`. Accepted media types are not
  checked; the uploaded MIME type is passed straight to the vendor.
- The taxonomy is duplicated in `api/src/taxonomy.ts`, `web/src/lib/taxonomy.ts`
  and `demo/app.js`. See the checklist in
  [taxonomy-and-fields.md](taxonomy-and-fields.md#changing-the-built-in-taxonomy).
- `JobStatus` includes `canceled`, but there is no cancel endpoint.
- `sdk/dist/` and `sdk/node_modules/` are committed. `node_modules` should be
  ignored; decide whether `dist/` is published from git or built in CI.
- [web/README.md](../web/README.md) was create-next-app boilerplate (it has
  now been replaced).

## Spec features not yet built

Against [FEATURES.md](../FEATURES.md):

| Spec | Status |
|---|---|
| §2.2 Synonym ingestion, per-tenant output mapping | Not built. Per-user custom fields are the only customisation |
| §2.2 Lab colour binning on the server | Server colour comes from the VLM. Real Lab binning exists only in the console's Demo engine |
| §2.3 Image role detection | Not on the server. Simulated in Demo mode |
| §2.4 Quality gating | The model sets `usable` and flags. No watermark, near-duplicate or crop detection on the server |
| §2.5 Calibrated confidence, per-customer thresholds | Raw model confidence, fixed server thresholds |
| §2.6 Manifests, cloud storage input, resumability, output formats, spend ceilings | Upload-only, in-memory jobs, JSON output |
| §2.7 Review queue, persisted corrections | Corrections are held in the console per run and exported, not stored |
| §2.8 Cascade and cheap heads, §2.9 embeddings | Not built. Every image goes to a VLM |
| §3.3 Webhooks, §3.5 integrations | Not built |
| §4 Multi-tenancy, rate limits, retention | Per-user scoping only. See [security.md](security.md) |

## Testing

No project has automated tests. The deterministic `mock` provider is a good
base for API integration tests: the same image bytes always produce the same
response.
