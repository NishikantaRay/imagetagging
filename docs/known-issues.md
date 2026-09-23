# Known issues and gaps

Each entry links to the code involved. Last reviewed 2026-09-23.

## Open bugs

| # | Issue | Where | Effect |
|---|---|---|---|
| 1 | A retried `tag()` in the SDK can double-bill | [sdk/src/client.ts](../sdk/src/client.ts) | A 5xx after partial work is retried in full |
| 2 | Pushing signed-out field edits at sign-in ignores validation errors | `onDone` in [web/src/components/DemoPanel.tsx](../web/src/components/DemoPanel.tsx) | If the local fields are invalid, the account silently keeps its old schema |
| 3 | Accepted media types are not checked | [api/src/server.ts](../api/src/server.ts) | The uploaded MIME type goes straight to the vendor, so an unsupported format fails per image instead of with a 400 |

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

## Drift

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
| §2.6 Manifests, cloud storage input, resumability, output formats, spend ceilings | Upload-only, in-memory jobs, JSON output |
| §2.7 Review queue, persisted corrections | Corrections are held in the console per run and exported, not stored |
| §2.8 Cascade and cheap heads, §2.9 embeddings | Not built. Every image goes to a VLM |
| §3.3 Webhooks, §3.5 integrations | Not built |
| §4 Multi-tenancy, rate limits, retention | Per-user scoping of keys, schemas and jobs only. See [security.md](security.md) |

## Testing

No project has automated tests. The deterministic `mock` provider is a good
base for API integration tests: the same image bytes always produce the same
response.
